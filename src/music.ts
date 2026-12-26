import type { Subdivision, TimeSignature } from './types';
import {
  STEP_TICKS,
  mncsBarTicks,
  mncsOctaveOf,
  mncsPitchClass,
  mncsStepTicks,
  mncsStepsPerBar,
  subdivisionToCode,
} from './mncsMeter';
import { mncsRemapCell, mncsRemapIndex } from './mncsMigrate';
import {
  mncsBarBeats,
  mncsClampBeat,
  mncsPadMidiFromMask,
  mncsQuantizeBeat,
  mncsScaleIntervalsFromMask,
  mncsScaleMaskForName,
} from './mncsScales';
import { mncsFormatPosition, mncsParsePositionText, mncsPositionTicks } from './mncsText';

/** Re-exported from the MNCS projection so grid code shares one table. */
export { STEP_TICKS } from './mncsMeter';

/** Timeline resolution: every musical position used by the transport lands on a whole tick. */
export const TICKS_PER_BEAT = 24;
export const TOTAL_BEATS = 64;

export const VALID_DENOMINATORS: Array<TimeSignature['denominator']> = [2, 4, 8, 16];

export const SUBDIVISIONS: Array<{ value: Subdivision; label: string }> = [
  { value: '1/4', label: '1/4' },
  { value: '1/8', label: '1/8' },
  { value: '1/8t', label: '1/8 triplet' },
  { value: '1/16', label: '1/16' },
  { value: '1/16t', label: '1/16 triplet' },
  { value: '1/32', label: '1/32' },
];

/** One step of each subdivision expressed in quarter-note beats. */
const STEP_BEATS: Record<Subdivision, number> = {
  '1/4': 1,
  '1/8': 0.5,
  '1/8t': 1 / 3,
  '1/16': 0.25,
  '1/16t': 1 / 6,
  '1/32': 0.125,
};

/** Ticks per step now live in the MNCS projection (`mncsMeter.ts`); see above. */

export function normalizeTimeSignature(value: Partial<TimeSignature> | undefined): TimeSignature {
  const numerator = Math.round(Number(value?.numerator));
  const denominator = Math.round(Number(value?.denominator)) as TimeSignature['denominator'];
  return {
    numerator: Number.isFinite(numerator) && numerator >= 1 && numerator <= 32 ? numerator : 4,
    denominator: (VALID_DENOMINATORS as number[]).includes(denominator) ? denominator : 4,
  };
}

/** Bar length in quarter-note beats: 4/4 → 4, 5/4 → 5, 7/8 → 3.5, 11/8 → 5.5, 13/16 → 3.25. */
export function barBeats(timeSignature: TimeSignature): number {
  const { numerator, denominator } = normalizeTimeSignature(timeSignature);
  // Bar length owned by the MNCS scales/beats model (`bar_beats`).
  return mncsBarBeats(numerator, denominator);
}

export function barTicks(timeSignature: TimeSignature): number {
  const { numerator, denominator } = normalizeTimeSignature(timeSignature);
  // Single delegation: `mncsBarTicks` runs compiled `bar_ticks` WASM-first
  // with the conformance-pinned projection as fallback (both agree by
  // corpus). The float tail below is unreachable for normalized meters
  // and exists only to keep this total for hand-built inputs.
  return mncsBarTicks(numerator, denominator) ?? Math.round(barBeats(timeSignature) * TICKS_PER_BEAT);
}

/** Steps in one bar for a subdivision, or null when the combination cannot align to ticks. */
export function stepsPerBar(timeSignature: TimeSignature, subdivision: Subdivision): number | null {
  // Exact divisibility replaces the old float-division-plus-epsilon check;
  // semantics are unchanged (proven by music.test.ts + mncsMeter.test.ts).
  const { numerator, denominator } = normalizeTimeSignature(timeSignature);
  return mncsStepsPerBar(numerator, denominator, subdivision);
}

export function stepBeats(subdivision: Subdivision): number {
  return STEP_BEATS[subdivision];
}

export function stepTicks(subdivision: Subdivision): number {
  // WASM-first through the projection; the table is the fallback.
  return mncsStepTicks(subdivisionToCode(subdivision)) ?? STEP_TICKS[subdivision];
}

export function normalizeSubdivision(value: unknown): Subdivision {
  return typeof value === 'string' && value in STEP_BEATS ? (value as Subdivision) : '1/16';
}

/**
 * Re-map hits from one step grid onto another, keeping their position in the bar.
 * Stronger hits win when two hits collapse onto the same new step.
 */
export function remapPattern(
  rows: number[][],
  fromSteps: number,
  toSteps: number,
): number[][] {
  const nextRows = rows.map(() => Array.from({ length: toSteps }, () => 0));
  rows.forEach((row, rowIndex) => {
    const target = nextRows[rowIndex] ?? [];
    row.forEach((cell, step) => {
      if (!cell) return;
      // Remap rule owned by the MNCS migration model (`remap_index` /
      // `remap_cell`); exact on array indices (see mncsMigrate.ts).
      const index = mncsRemapIndex(step, fromSteps, toSteps);
      target[index] = mncsRemapCell(target[index] ?? 0, cell) as never;
    });
  });
  return nextRows as never;
}

/* ------------------------------------------------------------------ */
/* Positions                                                           */
/* ------------------------------------------------------------------ */

export function formatPosition(beat: number, meter: TimeSignature): string {
  // Position formatting owned by the MNCS text model (`format_position`,
  // WASM-first via P-013 sequence-return views with conformance fallback).
  return mncsFormatPosition(beat, barBeats(meter));
}

/** Parses "7", "7.3" or "7.3.2" (bar.beat.sixteenth-of-beat). Returns quarter-note beats. */
export function parsePosition(input: string, meter: TimeSignature): number | null {
  const text = input.trim();
  if (!text) return null;
  // Strict position grammar owned by the MNCS text model (`parse_position`
  // + `position_ticks`); legacy Number() leniency is intentionally not
  // reproduced — see mncsText.ts and D-007.
  // Single delegation per kernel: each `mncs*` projection runs its
  // compiled MNCS function WASM-first with the conformance-pinned pure
  // body as fallback (all paths agree by corpus).
  const parts = mncsParsePositionText(text);
  if (!parts) return null;
  const { numerator, denominator } = normalizeTimeSignature(meter);
  const barTicksValue =
    mncsBarTicks(numerator, denominator) ?? Math.round(barBeats(meter) * TICKS_PER_BEAT);
  const ticks = mncsPositionTicks(parts.bar, parts.beat, parts.sixth, barTicksValue);
  if (ticks < 0) return null;
  return ticks / TICKS_PER_BEAT;
}

export function clampBeat(value: number, max = TOTAL_BEATS): number {
  // Fractional-beat clamp owned by the MNCS scales/beats model (`clamp_beat`).
  return mncsClampBeat(value, max);
}

export function quantizeBeat(value: number, step: number | null): number {
  // Fractional-beat quantization owned by the MNCS scales/beats model
  // (`quantize_beat`), preserving 1/32-beat and 0.01-beat free precision (P-007).
  return mncsQuantizeBeat(value, step);
}

/* ------------------------------------------------------------------ */
/* Scales and keyboard layouts                                         */
/* ------------------------------------------------------------------ */

export interface ScaleDefinition {
  name: string;
  intervals: number[];
}

export const SCALES: ScaleDefinition[] = [
  { name: 'Major (Ionian)', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Natural Minor (Aeolian)', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Harmonic Minor', intervals: [0, 2, 3, 5, 7, 8, 11] },
  { name: 'Melodic Minor', intervals: [0, 2, 3, 5, 7, 9, 11] },
  { name: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Phrygian', intervals: [0, 1, 3, 5, 7, 8, 10] },
  { name: 'Lydian', intervals: [0, 2, 4, 6, 7, 9, 11] },
  { name: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10] },
  { name: 'Locrian', intervals: [0, 1, 3, 5, 6, 8, 10] },
  { name: 'Major Pentatonic', intervals: [0, 2, 4, 7, 9] },
  { name: 'Minor Pentatonic', intervals: [0, 3, 5, 7, 10] },
  { name: 'Blues', intervals: [0, 3, 5, 6, 7, 10] },
  { name: 'Chromatic', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { name: 'Whole Tone', intervals: [0, 2, 4, 6, 8, 10] },
  { name: 'Diminished W–H', intervals: [0, 2, 3, 5, 6, 8, 9, 11] },
  { name: 'Diminished H–W', intervals: [0, 1, 3, 4, 6, 7, 9, 10] },
  { name: 'Phrygian Dominant', intervals: [0, 1, 4, 5, 7, 8, 10] },
  { name: 'Double Harmonic', intervals: [0, 1, 4, 5, 7, 8, 11] },
  { name: 'Hungarian Minor', intervals: [0, 2, 3, 6, 7, 8, 11] },
  { name: 'Persian', intervals: [0, 1, 4, 5, 6, 8, 11] },
  { name: 'Hirajoshi', intervals: [0, 2, 3, 7, 8] },
  { name: 'Insen', intervals: [0, 1, 5, 7, 10] },
  { name: 'Iwato', intervals: [0, 1, 5, 6, 10] },
  { name: 'Yo', intervals: [0, 2, 5, 7, 9] },
  { name: 'Egyptian', intervals: [0, 2, 3, 6, 7, 8] },
];

export const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function noteName(midi: number): string {
  // Pitch class and octave owned by the MNCS meter model (`pitch_class`, `octave_of`).
  const pc = mncsPitchClass(midi);
  const oct = mncsOctaveOf(midi);
  return `${NOTE_NAMES[((pc % 12) + 12) % 12]}${oct}`;
}

export function scaleIntervals(scaleName: string, custom?: string): number[] {
  // Built-in 25-scale table and custom interval parser owned by the MNCS
  // scales model (`scale_mask`, `parse_custom_scale_mask`, `scale_interval_at`).
  return mncsScaleIntervalsFromMask(mncsScaleMaskForName(scaleName, custom));
}

/**
 * MIDI note for keyboard pad `index`, honouring per-pad overrides.
 * Derived pads walk the chosen scale upward from root C at `keyOctave`.
 */
export function padMidi(options: {
  index: number;
  scaleRoot: number;
  scaleName: string;
  keyOctave: number;
  keyLayout?: Array<number | null>;
  customIntervals?: string;
}): number {
  const override = options.keyLayout?.[options.index];
  if (typeof override === 'number') return override;
  // Scale mask lookup + pad MIDI derivation + 0..127 clamp owned by the MNCS
  // scales model (`pad_midi_from_mask`).
  const mask = mncsScaleMaskForName(options.scaleName, options.customIntervals);
  return mncsPadMidiFromMask(mask, options.index, options.scaleRoot, options.keyOctave);
}
