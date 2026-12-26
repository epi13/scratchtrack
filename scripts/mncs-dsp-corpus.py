#!/usr/bin/env python3
"""Generate scratchtrack/mncs/dsp-corpus.json with independent Python oracle.

Covers every exported function in `mncs/dsp.mncs` (`scratchtrack.dsp.v1`):
12-TET MIDI-to-frequency, single-stage and 3-stage serial compression,
channel mix parameters, playback window clamping, synth voice parameters,
and drum voice parameter math.
"""
import json
import struct
from pathlib import Path

MODULE = "scratchtrack.dsp.v1"


def I64(v: int) -> dict:
    return {"integer": {"value": v, "type": {"bits": 64, "signed": True}}}


def B(v: bool) -> dict:
    return {"boolean": {"value": bool(v)}}


def F64(v: float) -> dict:
    bits = struct.unpack("<Q", struct.pack("<d", float(v)))[0]
    return {"float": {"bits": bits, "type": {"bits": 64}}}


def comp_stage(threshold: float, knee: float, ratio: float, attack: float, release: float) -> dict:
    return {"record": {
        "type_identity": (
            "mncs:0.2:record-type:scratchtrack.dsp.v1::CompressorStage::"
            "attack%3Af64%3Bknee%3Af64%3Bratio%3Af64%3Brelease%3Af64%3Bthreshold%3Af64%3B"
        ),
        "name": "CompressorStage",
        "fields": [
            ["attack", F64(attack)],
            ["knee", F64(knee)],
            ["ratio", F64(ratio)],
            ["release", F64(release)],
            ["threshold", F64(threshold)],
        ],
    }}


def channel_mix(tone_gain: float, dry_gain: float, wet_gain: float,
                delay_time: float, feedback_gain: float, output_gain: float) -> dict:
    return {"record": {
        "type_identity": (
            "mncs:0.2:record-type:scratchtrack.dsp.v1::ChannelMix::"
            "delay_time%3Af64%3Bdry_gain%3Af64%3Bfeedback_gain%3Af64%3B"
            "output_gain%3Af64%3Btone_gain%3Af64%3Bwet_gain%3Af64%3B"
        ),
        "name": "ChannelMix",
        "fields": [
            ["delay_time", F64(delay_time)],
            ["dry_gain", F64(dry_gain)],
            ["feedback_gain", F64(feedback_gain)],
            ["output_gain", F64(output_gain)],
            ["tone_gain", F64(tone_gain)],
            ["wet_gain", F64(wet_gain)],
        ],
    }}


def playback_win(offset: float, duration: float) -> dict:
    return {"record": {
        "type_identity": (
            "mncs:0.2:record-type:scratchtrack.dsp.v1::PlaybackWindow::"
            "duration%3Af64%3Boffset%3Af64%3B"
        ),
        "name": "PlaybackWindow",
        "fields": [
            ["duration", F64(duration)],
            ["offset", F64(offset)],
        ],
    }}


def synth_voice(gain_a: float, gain_b: float, lfo_gain: float, peak: float,
                sustain: float, attack_end: float, decay_end: float,
                release_start: float, release_end: float, stop_at: float) -> dict:
    return {"record": {
        "type_identity": (
            "mncs:0.2:record-type:scratchtrack.dsp.v1::SynthVoice::"
            "attack_end%3Af64%3Bdecay_end%3Af64%3Bgain_a%3Af64%3Bgain_b%3Af64%3B"
            "lfo_gain%3Af64%3Bpeak%3Af64%3Brelease_end%3Af64%3Brelease_start%3Af64%3B"
            "stop_at%3Af64%3Bsustain%3Af64%3B"
        ),
        "name": "SynthVoice",
        "fields": [
            ["attack_end", F64(attack_end)],
            ["decay_end", F64(decay_end)],
            ["gain_a", F64(gain_a)],
            ["gain_b", F64(gain_b)],
            ["lfo_gain", F64(lfo_gain)],
            ["peak", F64(peak)],
            ["release_end", F64(release_end)],
            ["release_start", F64(release_start)],
            ["stop_at", F64(stop_at)],
            ["sustain", F64(sustain)],
        ],
    }}


def case(cid: str, fn: str, args: list, expected: dict | None = None, budget: int = 8192) -> dict:
    out = {
        "id": cid,
        "request": {
            "schema_version": "0.1",
            "step_budget": budget,
            "target": {"module": MODULE, "function": fn},
            "arguments": args,
        },
    }
    if expected is not None:
        out["expected_status"] = "returned"
        out["expected"] = [expected]
    return out


CASES = [
    # MIDI to frequency (exact powers of 2 and semitone ratios)
    case("midi-a4", "midi_to_frequency", [I64(69)], F64(440.0)),
    case("midi-a3", "midi_to_frequency", [I64(57)], F64(220.0)),
    case("midi-a5", "midi_to_frequency", [I64(81)], F64(880.0)),
    case("midi-c4", "midi_to_frequency", [I64(60)], F64(440.0 * 0.5 * 1.189207115002721)),
    case("midi-c0", "midi_to_frequency", [I64(12)], F64(440.0 * (0.5 ** 5) * 1.189207115002721)),
    case("midi-g9", "midi_to_frequency", [I64(127)], F64(440.0 * (2.0 ** 4) * 1.7817974362806785)),
    # Compression stages
    case("comp-single-half", "compression_single_stage", [F64(0.5)],
         comp_stage(-24.0, 20.0, 5.5, 0.008, 0.18)),
    case("comp-single-clamp", "compression_single_stage", [F64(1.5)],
         comp_stage(-40.0, 20.0, 10.0, 0.008, 0.18)),
    case("comp-peak-04", "compression_peak_stage", [F64(0.4)],
         comp_stage(-10.0 - 0.4 * 18.0, 6.0, 2.5 + 0.4 * 2.5, 0.004, 0.09)),
    case("comp-glue-04", "compression_glue_stage", [F64(0.4)],
         comp_stage(-16.0 - 0.4 * 8.0, 18.0, 1.6 + 0.4 * 0.8, 0.03, 0.28)),
    case("comp-safety", "compression_safety_stage", [],
         comp_stage(-2.5, 2.0, 12.0, 0.001, 0.06)),
    case("comp-makeup-single", "compression_makeup_gain", [F64(0.5), B(False)], F64(1.0)),
    case("comp-makeup-multi", "compression_makeup_gain", [F64(0.4), B(True)], F64(1.0 + 0.4 * 0.42)),
    # Channel mix
    case("mix-default", "channel_mix_params", [F64(0.5), F64(0.5), F64(0.8), F64(0.75)],
         channel_mix(0.0, 0.875, 0.16, 0.075 + 0.5 * 0.07, 0.21, 0.8 * (0.55 + 0.75 * 0.8))),
    # Playback window
    case("win-full", "playback_window", [F64(4.0), F64(0.5), B(False), F64(0.0)],
         playback_win(0.5, 3.5)),
    case("win-clamped", "playback_window", [F64(4.0), F64(1.0), B(True), F64(1.5)],
         playback_win(1.0, 1.5)),
    case("win-short", "playback_window", [F64(4.0), F64(10.0), B(False), F64(0.0)],
         playback_win(3.99, 0.01)),
    # Synth voice
    case("synth-default", "synth_voice_params",
         [F64(0.35), F64(0.5), F64(0.015), F64(0.72), F64(0.28), F64(0.32)],
         synth_voice(
             1.0 - 0.35, 0.35, 0.5 * 520.0, 0.32, 0.72 * 0.32,
             0.015, 0.015 + 0.32 * 0.35, 0.015 + 0.32, 0.015 + 0.32 + 0.28,
             0.015 + 0.32 + 0.28 + 0.06,
         )),
    # Drum voice params
    case("drum-vel-accent", "drum_velocity", [I64(2), F64(0.68), F64(0.0)], F64(1.0)),
    case("drum-vel-quiet", "drum_velocity", [I64(1), F64(0.68), F64(0.0)], F64(0.68)),
    case("drum-vel-clamp-lo", "drum_velocity", [I64(1), F64(0.2), F64(-0.5)], F64(0.28)),
    case("drum-vel-clamp-hi", "drum_velocity", [I64(2), F64(0.68), F64(0.5)], F64(1.15)),
    case("kick-start", "kick_start_freq", [F64(150.0), F64(0.5)], F64(172.5)),
    case("kick-end", "kick_end_freq", [F64(38.0), F64(0.5)], F64(42.0)),
    case("snare-hp", "snare_filter_freq", [F64(1100.0), F64(0.5)], F64(1550.0)),
    case("hat-hp", "hat_filter_freq", [F64(5600.0), F64(0.5)], F64(6900.0)),
]

doc = {"schema_version": "0.2", "name": "scratchtrack-dsp-kernels", "cases": CASES}
out = Path(__file__).resolve().parents[1] / "mncs" / "dsp-corpus.json"
out.write_text(json.dumps(doc, indent=1) + "\n")
print(f"wrote {out} with {len(CASES)} cases")
