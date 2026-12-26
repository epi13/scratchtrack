import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mncsBarBeats,
  mncsClampBeat,
  mncsPadMidiFromMask,
  mncsParseCustomScaleMask,
  mncsQuantizeBeat,
  mncsSanitizeClipLengthBeat,
  mncsSanitizeClipStartBeat,
  mncsScaleDegreeCount,
  mncsScaleIntervalAt,
  mncsScaleIntervalsFromMask,
  mncsScaleMask,
  mncsScaleMaskForName,
} from './mncsScales';
import { SCALES } from './music';
import {
  initScalesWasmFromBytes,
  mncsPathStats,
  resetMncsPathStats,
  unloadMncsModules,
  wasmScalesReady,
} from './mncsWasm';

const WASM_PATH = resolve(__dirname, '../public/mncs/scales.wasm');

afterEach(() => {
  unloadMncsModules();
  resetMncsPathStats();
});

function runAllAssertions(): void {
  // All 25 built-in scales round-trip identically to SCALES.
  for (let i = 0; i < SCALES.length; i += 1) {
    const scale = SCALES[i]!;
    const mask = mncsScaleMask(i);
    expect(mncsScaleMaskForName(scale.name)).toBe(mask);
    expect(mncsScaleIntervalsFromMask(mask)).toEqual(scale.intervals);
    expect(mncsScaleDegreeCount(mask)).toBe(scale.intervals.length);
  }
  expect(mncsScaleMask(-1)).toBe(2741);
  expect(mncsScaleMask(99)).toBe(2741);

  // Custom scale parsing: dedup, sort, invalid fallback.
  expect(mncsScaleIntervalsFromMask(mncsParseCustomScaleMask('0, 3, 7, 10'))).toEqual([0, 3, 7, 10]);
  expect(mncsScaleIntervalsFromMask(mncsParseCustomScaleMask('7 0 11 0 2 99'))).toEqual([0, 2, 7, 11]);
  expect(mncsScaleIntervalsFromMask(mncsParseCustomScaleMask('2, 4, 7'))).toEqual([0, 2, 4, 5, 7, 9, 11]);
  expect(mncsScaleIntervalsFromMask(mncsParseCustomScaleMask('0'))).toEqual([0, 2, 4, 5, 7, 9, 11]);
  expect(mncsScaleIntervalsFromMask(mncsParseCustomScaleMask(''))).toEqual([0, 2, 4, 5, 7, 9, 11]);

  // Scale interval at degree & pad MIDI derivation.
  expect(mncsScaleIntervalAt(2741, 0)).toBe(0);
  expect(mncsScaleIntervalAt(2741, 4)).toBe(7);
  expect(mncsScaleIntervalAt(2741, 99)).toBe(0);
  expect(mncsScaleIntervalAt(2741, -1)).toBe(0);
  expect(mncsPadMidiFromMask(2741, 0, 0, 3)).toBe(48);
  expect(mncsPadMidiFromMask(2741, 7, 0, 3)).toBe(60);
  expect(mncsPadMidiFromMask(2741, 15, 2, 3)).toBe(76);
  expect(mncsPadMidiFromMask(2741, 15, 11, 9)).toBe(127);

  // Fractional-beat precision kernels (P-007).
  expect(mncsBarBeats(4, 4)).toBe(4);
  expect(mncsBarBeats(7, 8)).toBe(3.5);
  expect(mncsBarBeats(13, 16)).toBe(3.25);
  expect(mncsClampBeat(-2.5, 64)).toBe(0);
  expect(mncsClampBeat(12.375, 64)).toBe(12.375);
  expect(mncsClampBeat(90, 64)).toBe(64);
  expect(mncsQuantizeBeat(1.234, null)).toBe(1.23);
  expect(mncsQuantizeBeat(1.236, null)).toBe(1.24);
  expect(mncsQuantizeBeat(0.31, 0.125)).toBe(0.25);
  expect(mncsQuantizeBeat(0.32, 0.125)).toBe(0.375);
  expect(mncsSanitizeClipStartBeat(-1)).toBe(0);
  expect(mncsSanitizeClipStartBeat(2.125)).toBe(2.125);
  expect(mncsSanitizeClipLengthBeat(0)).toBe(1);
  expect(mncsSanitizeClipLengthBeat(-3)).toBe(1);
  expect(mncsSanitizeClipLengthBeat(0.125)).toBe(0.125);
}

describe('mncsScales projection fallback', () => {
  it('matches all 25 scales, custom parsing, and fractional-beat kernels without WASM', () => {
    expect(wasmScalesReady()).toBe(false);
    runAllAssertions();
    const stats = mncsPathStats();
    expect(stats['scale_mask']?.fallback ?? 0).toBeGreaterThan(0);
    expect(stats['parse_custom_scale_mask']?.fallback ?? 0).toBeGreaterThan(0);
    expect(stats['quantize_beat']?.fallback ?? 0).toBeGreaterThan(0);
  });
});

describe('mncsScales compiled WASM parity', () => {
  it('executes public/mncs/scales.wasm and agrees identically with fallback', async () => {
    const bytes = readFileSync(WASM_PATH);
    expect(await initScalesWasmFromBytes(bytes)).toBe(true);
    expect(wasmScalesReady()).toBe(true);
    runAllAssertions();
    const stats = mncsPathStats();
    for (const fn of [
      'scale_mask',
      'scale_degree_count',
      'parse_custom_scale_mask',
      'scale_interval_at',
      'pad_midi_from_mask',
      'bar_beats',
      'clamp_beat',
      'quantize_beat',
      'sanitize_clip_start_beat',
      'sanitize_clip_length_beat',
    ]) {
      expect(stats[fn]?.wasm ?? 0).toBeGreaterThan(0);
      expect(stats[fn]?.fallback ?? 0).toBe(0);
    }
  });
});
