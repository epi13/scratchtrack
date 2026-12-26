#!/usr/bin/env python3
"""Generate scratchtrack/mncs/scales-corpus.json with independent Python oracle."""
import json
import struct
from pathlib import Path

MODULE = "scratchtrack.scales.v1"


def I64(v: int) -> dict:
    return {"integer": {"value": v, "type": {"bits": 64, "signed": True}}}


def U32(v: int) -> dict:
    return {"integer": {"value": v, "type": {"bits": 32, "signed": False}}}


def B(v: bool) -> dict:
    return {"boolean": {"value": bool(v)}}


def F64(v: float) -> dict:
    bits = struct.unpack("<Q", struct.pack("<d", float(v)))[0]
    return {"float": {"bits": bits, "type": {"bits": 64}}}


def view(text: str) -> dict:
    return {"sequence": {"values": [{"byte": {"value": b}} for b in text.encode("ascii")]}}


def case(cid: str, fn: str, args: list, expected: dict, budget: int = 8192) -> dict:
    return {
        "id": cid,
        "request": {
            "schema_version": "0.1",
            "step_budget": budget,
            "target": {"module": MODULE, "function": fn},
            "arguments": args,
        },
        "expected_status": "returned",
        "expected": [expected],
    }


CASES = [
    # Built-in scale masks
    case("mask-major", "scale_mask", [I64(0)], U32(2741)),
    case("mask-mixolydian", "scale_mask", [I64(7)], U32(1717)),
    case("mask-blues", "scale_mask", [I64(11)], U32(1257)),
    case("mask-chromatic", "scale_mask", [I64(12)], U32(4095)),
    case("mask-persian", "scale_mask", [I64(19)], U32(2419)),
    case("mask-hirajoshi", "scale_mask", [I64(20)], U32(397)),
    case("mask-fallback", "scale_mask", [I64(99)], U32(2741)),
    # Degree counts & interval lookup
    case("count-major", "scale_degree_count", [U32(2741)], I64(7)),
    case("count-pent", "scale_degree_count", [U32(661)], I64(5)),
    case("count-chrom", "scale_degree_count", [U32(4095)], I64(12)),
    case("deg-major-0", "scale_interval_at", [U32(2741), I64(0)], I64(0)),
    case("deg-major-4", "scale_interval_at", [U32(2741), I64(4)], I64(7)),
    case("deg-major-6", "scale_interval_at", [U32(2741), I64(6)], I64(11)),
    case("deg-mixo-3", "scale_interval_at", [U32(1717), I64(3)], I64(5)),
    # Custom scale parser
    case("custom-phryg-dom", "parse_custom_scale_mask", [view("0, 1, 4, 5, 7, 8, 10")], U32(1459)),
    case("custom-dedup-sort", "parse_custom_scale_mask", [view("7 0 4 7 0 99")], U32(145)),
    case("custom-junk", "parse_custom_scale_mask", [view("junk")], U32(2741)),
    case("custom-no-root", "parse_custom_scale_mask", [view("3,7")], U32(2741)),
    case("custom-single", "parse_custom_scale_mask", [view("0")], U32(2741)),
    # Pad MIDI derivation from mask
    case("pad-c3", "pad_midi_from_mask", [U32(2741), I64(0), I64(0), I64(3)], I64(48)),
    case("pad-c4", "pad_midi_from_mask", [U32(2741), I64(7), I64(0), I64(3)], I64(60)),
    case("pad-c5", "pad_midi_from_mask", [U32(2741), I64(14), I64(0), I64(3)], I64(72)),
    case("pad-d3", "pad_midi_from_mask", [U32(2741), I64(0), I64(2), I64(3)], I64(50)),
    case("pad-mixo-f", "pad_midi_from_mask", [U32(1717), I64(3), I64(0), I64(3)], I64(53)),
    case("pad-clamp-hi", "pad_midi_from_mask", [U32(2741), I64(50), I64(0), I64(6)], I64(127)),
    # Fractional beat precision (P-007 via f64)
    case("bar-4-4", "bar_beats", [I64(4), I64(4)], F64(4.0)),
    case("bar-7-8", "bar_beats", [I64(7), I64(8)], F64(3.5)),
    case("bar-13-16", "bar_beats", [I64(13), I64(16)], F64(3.25)),
    case("clamp-lo", "clamp_beat", [F64(-1.5), F64(64.0)], F64(0.0)),
    case("clamp-mid", "clamp_beat", [F64(12.25), F64(64.0)], F64(12.25)),
    case("clamp-hi", "clamp_beat", [F64(99.0), F64(64.0)], F64(64.0)),
    case("quant-quarter", "quantize_beat", [F64(3.31), B(True), F64(0.25)], F64(3.25)),
    case("quant-half", "quantize_beat", [F64(3.4), B(True), F64(0.5)], F64(3.5)),
    case("quant-32nd", "quantize_beat", [F64(1.19), B(True), F64(0.125)], F64(1.25)),
    case("quant-free", "quantize_beat", [F64(3.456), B(False), F64(0.0)], F64(3.46)),
    case("clip-start-neg", "sanitize_clip_start_beat", [F64(-0.5)], F64(0.0)),
    case("clip-start-frac", "sanitize_clip_start_beat", [F64(1.125)], F64(1.125)),
    case("clip-len-zero", "sanitize_clip_length_beat", [F64(0.0)], F64(1.0)),
    case("clip-len-frac", "sanitize_clip_length_beat", [F64(0.375)], F64(0.375)),
]

doc = {"schema_version": "0.2", "name": "scratchtrack-scales-kernels", "cases": CASES}
out = Path(__file__).resolve().parents[1] / "mncs" / "scales-corpus.json"
out.write_text(json.dumps(doc, indent=1) + "\n")
print(f"wrote {out} with {len(CASES)} cases")
