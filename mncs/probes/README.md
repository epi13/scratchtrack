# MNCS pressure probes (ScratchTrack → mncs-language)

Two kinds of files live here. **Expected-failure reproducers** pin an
upstream language hole that blocks concrete ScratchTrack code; each one
names the ledger item it evidences. **Regression probes** guard holes the
language has since closed — they must keep passing, and their corpora
prove it.

All commands run from the `mncs-language` checkout. Probes that import
stdlib modules need the library root exported:

```sh
export MNCS_LIBRARY_PATH=<mncs-language>/library
cargo run -q -p mncs-cli -- source-study <probe> --node-id probe-<name>
```

A refused probe emits diagnostics and **no `semantic_fingerprint`**. The
day a reproducer starts emitting a fingerprint, its ledger item is fixed
and the real ScratchTrack module it unlocks can be written for real.

## Expected-failure reproducers

| Probe | Refusal stage (observed on `6b66be3`) | Ledger | ScratchTrack code unlocked |
|---|---|---|---|
| `dsp_float_ops.mncs` | `f64` + `sin`/`cos` landed in Profile 0.12 (see `mncs/dsp.mncs`, `mncs/geometry.mncs`); transcendental intrinsics `pow`/`exp`/`tanh`/`sqrt` remain refused (`MNE131` under Profile 0.13) | P-001b | `audio.ts` `softClipCurve` (`tanh`), direct `pow`/`exp`/`sqrt` DSP |

## Newly closed reproducers (now elaborating / passing on `6b66be3`)

| Probe | Historical refusal | Current status | ScratchTrack code unlocked |
|---|---|---|---|
| `crc32_u32_attempt.mncs` | `MNE115`/`MNE103` (u32 shift/XOR) | **CLOSED** (elaborates, fingerprint emitted) | `mncs/crc.mncs` native bitwise 256-entry table (3.95× faster V8 throughput) |
| `crc_u64_attempt.mncs` | `MNE115/117/119` (u64 XOR) | **CLOSED** (elaborates, 0 diagnostics) | same as above |
| `subtype_attempt.mncs` | `MNE133` (`[byte; 44]` ≠ `[byte; up_to 64]`) | **CLOSED** (elaborates) | shared `mncs/le.mncs` deduplicating 6 LE readers across `wav`/`pack` |
| `textprod_slice_attempt.mncs` | FAIL on portable-wasm (`[48,0]`/`[55,0]`) | **CLOSED** (2/2 `expectation_met: true`) | `mncs/text.mncs` `format_position` returning `[byte; up_to 9]` |
| `events_import_attempt.mncs` | `MNE105`/`MNE161` under Profile 0.6 | **CLOSED** under Profile 0.9+ (`use ... as alias; alias.Type`) | cross-module nominal vocabularies |

Refusal probes have no corpus: refusal happens before execution.
`bitwise_u64_attempt.mncs` is the exception that proves the routing:
it elaborates and executes (per-bit XOR in a counted loop with
record-carried shifting copies, after v1 showed the counted index is
not bound in the body) — it documents the workaround `mncs/crc.mncs`
is built on, not a hole.

## Regression probes (must keep passing)

| Probe | What it guards | Corpus | Ledger history |
|---|---|---|---|
| `doc_keys.mncs` + `doc_keys-corpus.json` | stdlib `json_projection.count_key` end-to-end on portable-WASM (23/23 returned) | `python3 scripts/mncs-probe-corpus.py` regenerates deterministically from `mncs/text-corpus.json` | key-scanning over bounded docs works — closed gap, probe kept as guard |
| `slice_dynamic_attempt.mncs` | dynamic `xs[start..end]` view derivation + computed indexing execute correctly on portable-WASM | `slice-corpus.json` (checked in; `head`→248, `mid`→147, both `expectation_met`) | dynamic views supported — closed gap, probe kept as guard |
| `dynidx_attempt.mncs` | dynamic index into exact sequences + trap-on-OOB | `dynidx-corpus.json` (checked in; k0/k3 `expectation_met`, oob pins `runtime_failure`) | stands under `mncs/crc.mncs` nibble table |
| `dsp_fixed_osc_attempt.mncs` | fixed-point wavetable osc (Q15 table, u64 phase, shift-index) executes 8/8 on WASM | `dsp_fixed_osc-corpus.json` (checked in; Python sine oracle incl. peak/trough/wrap) | bounds P-001: control flow expressible, only float values/functions missing |

Run a regression probe end to end with:

```sh
cargo run -q -p mncs-cli -- experiment run mncs/probes/doc_keys.mncs \
  --backend portable-wasm --corpus mncs/probes/doc_keys-corpus.json \
  --output-dir /tmp/probe-run
cargo run -q -p mncs-cli -- experiment run mncs/probes/slice_dynamic_attempt.mncs \
  --backend portable-wasm --corpus mncs/probes/slice-corpus.json \
  --output-dir /tmp/slice-run
```
