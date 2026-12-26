#!/usr/bin/env python3
"""Generate scratchtrack/mncs/le-corpus.json for shared scratchtrack.le readers."""
import json
from pathlib import Path

MODULE = "scratchtrack.le"


def I(v, bits=64, signed=False):
    return {"integer": {"value": v, "type": {"bits": bits, "signed": signed}}}


def U16(v):
    return I(v, 16, False)


def U32(v):
    return I(v, 32, False)


def seq(values):
    return {"sequence": {"values": [{"byte": {"value": v}} for v in values]}}


def case(cid, fn, args, expected):
    return {
        "id": cid,
        "request": {
            "schema_version": "0.1",
            "step_budget": 1024,
            "target": {"module": MODULE, "function": fn},
            "arguments": args,
        },
        "expected_status": "returned",
        "expected": [expected],
    }


BUF = [0x50, 0x4B, 0x03, 0x04, 0x44, 0xAC, 0x00, 0x00, 0xFF, 0xFF, 0x78, 0x56, 0x34, 0x12]

CASES = [
    case("u16-start", "le_u16", [seq(BUF), I(0)], U16(0x4B50)),
    case("u16-rate-lo", "le_u16", [seq(BUF), I(4)], U16(44100)),
    case("u16-max", "le_u16", [seq(BUF), I(8)], U16(0xFFFF)),
    case("u32-sig", "le_u32", [seq(BUF), I(0)], U32(0x04034B50)),
    case("u32-rate", "le_u32", [seq(BUF), I(4)], U32(44100)),
    case("u32-endian", "le_u32", [seq(BUF), I(10)], U32(0x12345678)),
]

doc = {"schema_version": "0.1", "name": "scratchtrack-le-kernels", "cases": CASES}
out = Path(__file__).resolve().parents[1] / "mncs" / "le-corpus.json"
out.write_text(json.dumps(doc, indent=1) + "\n")
print(f"wrote {out} with {len(CASES)} cases")
