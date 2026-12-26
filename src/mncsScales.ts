/**
 * Typed TypeScript projection over `mncs/scales.mncs` (`scratchtrack.scales.v1`).
 *
 * Production calls run compiled WASM (`public/mncs/scales.wasm`) first via
 * `wasmFirst`, falling back to the conformance-pinned pure projection only when
 * the WASM module is not ready. Both paths are pinned against
 * `mncs/scales-corpus.json`.
 */
import {
  wasmFirst,
  wasmScalesBarBeats,
  wasmScalesClampBeat,
  wasmScalesDegreeCount,
  wasmScalesIntervalAt,
  wasmScalesPadMidiFromMask,
  wasmScalesParseCustomMask,
  wasmScalesQuantizeBeat,
  wasmScalesSanitizeClipLengthBeat,
  wasmScalesSanitizeClipStartBeat,
  wasmScalesScaleMask,
} from './mncsWasm';

const MAJOR_MASK = 2741;

const BUILTIN_SCALE_MASKS: readonly number[] = [
  2741, // 0: Major (Ionian)
  1453, // 1: Natural Minor (Aeolian)
  2477, // 2: Harmonic Minor
  2733, // 3: Melodic Minor
  1709, // 4: Dorian
  1451, // 5: Phrygian
  2773, // 6: Lydian
  1717, // 7: Mixolydian
  1387, // 8: Locrian
  661,  // 9: Major Pentatonic
  1193, // 10: Minor Pentatonic
  1257, // 11: Blues
  4095, // 12: Chromatic
  1365, // 13: Whole Tone
  2925, // 14: Diminished W–H
  1755, // 15: Diminished H–W
  1459, // 16: Phrygian Dominant
  2483, // 17: Double Harmonic
  2509, // 18: Hungarian Minor
  2419, // 19: Persian
  397,  // 20: Hirajoshi
  1187, // 21: Insen
  1123, // 22: Iwato
  677,  // 23: Yo
  461,  // 24: Egyptian
];

export const SCALE_NAME_TO_CODE: Readonly<Record<string, number>> = {
  'Major (Ionian)': 0,
  'Natural Minor (Aeolian)': 1,
  'Harmonic Minor': 2,
  'Melodic Minor': 3,
  'Dorian': 4,
  'Phrygian': 5,
  'Lydian': 6,
  'Mixolydian': 7,
  'Locrian': 8,
  'Major Pentatonic': 9,
  'Minor Pentatonic': 10,
  'Blues': 11,
  'Chromatic': 12,
  'Whole Tone': 13,
  'Diminished W–H': 14,
  'Diminished H–W': 15,
  'Phrygian Dominant': 16,
  'Double Harmonic': 17,
  'Hungarian Minor': 18,
  'Persian': 19,
  'Hirajoshi': 20,
  'Insen': 21,
  'Iwato': 22,
  'Yo': 23,
  'Egyptian': 24,
};

const utf8Encoder = new TextEncoder();

export function mncsScaleMask(code: number): number {
  return wasmFirst('scale_mask', wasmScalesScaleMask(code), () => {
    return code >= 0 && code < BUILTIN_SCALE_MASKS.length
      ? BUILTIN_SCALE_MASKS[code]!
      : MAJOR_MASK;
  });
}

export function mncsScaleDegreeCount(mask: number): number {
  return wasmFirst('scale_degree_count', wasmScalesDegreeCount(mask), () => {
    const m = mask & 4095;
    let count = 0;
    for (let bit = 0; bit < 12; bit += 1) {
      if (((m >>> bit) & 1) === 1) count += 1;
    }
    return count;
  });
}

export function mncsParseCustomScaleMask(text: string): number {
  const bytes = utf8Encoder.encode(text);
  return wasmFirst('parse_custom_scale_mask', wasmScalesParseCustomMask(bytes), () => {
    let mask = 0;
    let cur = 0;
    let inNum = false;
    const commit = () => {
      if (inNum && cur <= 11) mask |= 1 << cur;
      cur = 0;
      inNum = false;
    };
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i]!;
      if (b >= 48 && b <= 57) {
        cur = cur > 100 ? 100 : cur * 10 + (b - 48);
        inNum = true;
      } else {
        commit();
      }
    }
    commit();
    const hasRoot = (mask & 1) === 1;
    let count = 0;
    for (let bit = 0; bit < 12; bit += 1) {
      if (((mask >>> bit) & 1) === 1) count += 1;
    }
    return hasRoot && count >= 2 ? mask : MAJOR_MASK;
  });
}

export function mncsScaleIntervalAt(mask: number, degree: number): number {
  return wasmFirst('scale_interval_at', wasmScalesIntervalAt(mask, degree), () => {
    if (degree < 0) return 0;
    const m = mask & 4095;
    let seen = 0;
    for (let bit = 0; bit < 12; bit += 1) {
      if (((m >>> bit) & 1) === 1) {
        if (seen === degree) return bit;
        seen += 1;
      }
    }
    return 0;
  });
}

export function mncsScaleMaskForName(scaleName: string, custom?: string): number {
  if (scaleName === 'Custom') {
    return mncsParseCustomScaleMask(custom ?? '');
  }
  const code = SCALE_NAME_TO_CODE[scaleName];
  return mncsScaleMask(code === undefined ? 0 : code);
}

export function mncsScaleIntervalsFromMask(mask: number): number[] {
  const count = mncsScaleDegreeCount(mask);
  const out: number[] = [];
  for (let d = 0; d < count; d += 1) {
    out.push(mncsScaleIntervalAt(mask, d));
  }
  return out;
}

export function mncsPadMidiFromMask(
  mask: number,
  index: number,
  scaleRoot: number,
  keyOctave: number,
): number {
  return wasmFirst(
    'pad_midi_from_mask',
    wasmScalesPadMidiFromMask(mask, index, scaleRoot, keyOctave),
    () => {
      const safeMask = mncsScaleDegreeCount(mask) >= 1 ? mask : MAJOR_MASK;
      const len = mncsScaleDegreeCount(safeMask);
      const rootPc = scaleRoot % 12;
      const rootMidi = 12 * (keyOctave + 1) + rootPc;
      const degree = index % len;
      const octaveShift = Math.trunc(index / len);
      const interval = mncsScaleIntervalAt(safeMask, degree);
      const raw = rootMidi + interval + 12 * octaveShift;
      return raw < 0 ? 0 : raw > 127 ? 127 : raw;
    },
  );
}

function roundF64Fallback(x: number): number {
  return Math.floor(x + 0.5);
}

export function mncsBarBeats(numerator: number, denominator: number): number {
  return wasmFirst('bar_beats', wasmScalesBarBeats(numerator, denominator), () => {
    const num = numerator >= 1 && numerator <= 32 ? numerator : 4;
    const den = denominator === 2 || denominator === 4 || denominator === 8 || denominator === 16 ? denominator : 4;
    return (num * 4) / den;
  });
}

export function mncsClampBeat(value: number, maxBeat: number): number {
  if (!Number.isFinite(value)) return 0;
  return wasmFirst('clamp_beat', wasmScalesClampBeat(value, maxBeat), () => {
    if (value < 0) return 0;
    if (value > maxBeat) return maxBeat;
    return value;
  });
}

export function mncsQuantizeBeat(value: number, step: number | null): number {
  const hasStep = step !== null && step > 0;
  const s = hasStep ? step : 0;
  return wasmFirst('quantize_beat', wasmScalesQuantizeBeat(value, hasStep, s), () => {
    if (!hasStep) return roundF64Fallback(value * 100) / 100;
    return roundF64Fallback(value / s) * s;
  });
}

export function mncsSanitizeClipStartBeat(start: number): number {
  if (!Number.isFinite(start)) return 0;
  return wasmFirst('sanitize_clip_start_beat', wasmScalesSanitizeClipStartBeat(start), () => {
    return start < 0 ? 0 : start;
  });
}

export function mncsSanitizeClipLengthBeat(length: number): number {
  if (!Number.isFinite(length)) return 1;
  return wasmFirst('sanitize_clip_length_beat', wasmScalesSanitizeClipLengthBeat(length), () => {
    return length <= 0 ? 1 : length;
  });
}
