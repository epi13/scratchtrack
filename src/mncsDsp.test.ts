import { describe, expect, it } from 'vitest';
import {
  mncsChannelMixParams,
  mncsCompressionGlueStage,
  mncsCompressionMakeupGain,
  mncsCompressionPeakStage,
  mncsCompressionSafetyStage,
  mncsCompressionSingleStage,
  mncsDrumVelocity,
  mncsHatFilterFreq,
  mncsKickEndFreq,
  mncsKickStartFreq,
  mncsMidiToFrequency,
  mncsPlaybackWindow,
  mncsSnareFilterFreq,
  mncsSynthVoiceParams,
} from './mncsDsp';

describe('mncsDsp projection conformance (scratchtrack.dsp.v1)', () => {
  it('computes 12-TET MIDI frequencies across octaves', () => {
    expect(mncsMidiToFrequency(69)).toBeCloseTo(440, 10);
    expect(mncsMidiToFrequency(57)).toBeCloseTo(220, 10);
    expect(mncsMidiToFrequency(81)).toBeCloseTo(880, 10);
    expect(mncsMidiToFrequency(60)).toBeCloseTo(261.6255653005986, 10);
    expect(mncsMidiToFrequency(12)).toBeCloseTo(16.351597831287414, 10);
    expect(mncsMidiToFrequency(127)).toBeCloseTo(12543.853951415975, 8);
  });

  it('computes single-stage and 3-stage serial compression parameters', () => {
    expect(mncsCompressionSingleStage(0.5)).toEqual({
      threshold: -24,
      knee: 20,
      ratio: 5.5,
      attack: 0.008,
      release: 0.18,
    });
    expect(mncsCompressionSingleStage(1.5).threshold).toBe(-40);
    expect(mncsCompressionPeakStage(0.4).threshold).toBeCloseTo(-17.2, 10);
    expect(mncsCompressionGlueStage(0.4).ratio).toBeCloseTo(1.92, 10);
    expect(mncsCompressionSafetyStage()).toEqual({
      threshold: -2.5,
      knee: 2,
      ratio: 12,
      attack: 0.001,
      release: 0.06,
    });
    expect(mncsCompressionMakeupGain(0.5, false)).toBe(1);
    expect(mncsCompressionMakeupGain(0.4, true)).toBeCloseTo(1.168, 10);
  });

  it('computes channel mix and playback window parameters', () => {
    const mix = mncsChannelMixParams(0.5, 0.5, 0.8, 0.75);
    expect(mix.toneGain).toBe(0);
    expect(mix.dryGain).toBe(0.875);
    expect(mix.wetGain).toBe(0.16);
    expect(mix.delayTime).toBeCloseTo(0.11, 10);
    expect(mix.feedbackGain).toBeCloseTo(0.21, 10);
    expect(mix.outputGain).toBeCloseTo(0.92, 10);

    expect(mncsPlaybackWindow(4.0, 0.5)).toEqual({ offset: 0.5, duration: 3.5 });
    expect(mncsPlaybackWindow(4.0, 1.0, 1.5)).toEqual({ offset: 1.0, duration: 1.5 });
    expect(mncsPlaybackWindow(4.0, 10.0)).toEqual({ offset: 3.99, duration: 0.01 });
  });

  it('computes synth voice and drum voice parameters', () => {
    const voice = mncsSynthVoiceParams(0.35, 0.5, 0.015, 0.72, 0.28, 0.32);
    expect(voice.gainA).toBeCloseTo(0.65, 10);
    expect(voice.gainB).toBeCloseTo(0.35, 10);
    expect(voice.lfoGain).toBeCloseTo(260, 10);
    expect(voice.sustain).toBeCloseTo(0.72 * 0.32, 10);
    expect(voice.stopAt).toBeCloseTo(0.675, 10);

    expect(mncsDrumVelocity(2, 0.68, 0)).toBe(1);
    expect(mncsDrumVelocity(1, 0.68, 0)).toBe(0.68);
    expect(mncsDrumVelocity(1, 0.2, -0.5)).toBe(0.28);
    expect(mncsDrumVelocity(2, 0.68, 0.5)).toBe(1.15);
    expect(mncsKickStartFreq(150, 0.5)).toBe(172.5);
    expect(mncsKickEndFreq(38, 0.5)).toBe(42);
    expect(mncsSnareFilterFreq(1100, 0.5)).toBe(1550);
    expect(mncsHatFilterFreq(5600, 0.5)).toBe(6900);
  });
});
