# ScratchTrack → Generation 10 Compiler Handoff

Real-world application acceptance workload and compatibility baseline for
Generation 10 (`mncs-compiler` `.build/gen10/stage3.elf`) and subsequent
MNCS compilers.

## 1. Integrated `mncs-language` revisions

Merged and pushed to `epi13/mncs-language` `main` at
`da7f8b9cba895d440d4954edd5925671409d547c`:

- `3470525` — Fixed eight WebAssembly 1.0 binary opcodes in
  `crates/mncs-codegen/src/wasm.rs` (`I32ShrS` `0x78`→`0x75`, `F64Neg`
  `0x8c`→`0x9a`, `F64ConvertI32S/U` `0xb0`/`0xb1`→`0xb7`/`0xb8`,
  `F64ConvertI64S/U` `0xb2`/`0xb3`→`0xb9`/`0xba`, `I64TruncF64S/U`
  `0xae`/`0xaf`→`0xb0`/`0xb1`).
- `73332ac` — Fixed `f64.load`/`f64.store` emission for `ValType::F64`
  record, payload, and sequence slots in `crates/mncs-codegen/src/lower.rs`.
- `da7f8b9` — Added permanent external V8 WebAssembly validation and
  execution conformance test
  `crates/mncs-cli/tests/wasm_v8_conformance.rs` (22 live V8 assertions
  covering signed `i32` shift, `f64.neg`, signed/unsigned int↔f64
  conversions, `f64` records, mixed records, nested `f64` records, and
  `f64` finite payloads).

## 2. Architecture relationship to Generation 10

`mncs-compiler` (Gen 10, `src/compiler/vm_emit.mncs` + `tools/mncs_c11_backend.py`)
currently targets canonical VM bytecode (`mncs-vm`) and C11; it does not
have an independent WebAssembly emitter yet. WebAssembly emission lives
in `mncs-language` (`crates/mncs-codegen/src/wasm.rs` + `lower.rs`).
The fixes above landed directly on `mncs-language` `main` without
touching the active Gen 10 worktree (`mncs-language-gen10-inventory` /
`codex/gen10-native-inventory`).

## 3. Empirical Generation 10 compatibility matrix

Executed read-only against `mncs-compiler/.build/gen10/stage3.elf`
(rev `b85c544`) + `mncs-vm/target/release/mncs-vm` via
`python3 tools/gen9.py --compiler .build/gen10/stage3.elf --vm ../mncs-vm/target/release/mncs-vm`:

| Module | Profile | Target tested | Gen 10 status | Notes |
|---|---|---|---|---|
| `mncs/meter.mncs` | 0.6 | `scratchtrack.meter.v1::bar_ticks` | **PASS** | VM-admitted |
| `mncs/arrange.mncs` | 0.8 | `scratchtrack.arrange.v1::wrap_tick` | **PASS** | VM-admitted |
| `mncs/migrate.mncs` | 0.8 | `scratchtrack.migrate.v1::remap_index` | **PASS** | VM-admitted |
| `mncs/le.mncs` | 0.13 | `scratchtrack.le::le_u32` | **PASS** | Native bitwise + bounded view |
| `mncs/wav.mncs` | 0.13 | `scratchtrack.wav.v1::wav_sample_rate` | **PASS** | Imports `le.mncs`, exact→view subtyping |
| `mncs/pack.mncs` | 0.13 | `scratchtrack.pack.v1::central_entry` | **PASS** | Imports `le.mncs`, `Entry` record |
| `mncs/crc.mncs` | 0.13 | `scratchtrack.crc.v1::crc_of` | **PASS** | 256-entry `u32` table, 1024-byte view |
| `mncs/geometry.mncs` | 0.13 | `scratchtrack.geometry.v1::is_beat_step` / `orbit_x` | **FAIL (exit 42)** | Module contains `f64` + `sin`/`cos` |
| `mncs/text.mncs` | 0.13 | `scratchtrack.text.v1::parse_position` / `format_position` | **FAIL (exit 42)** | Module contains `f64` (`beat_to_position`) |
| `mncs/dsp.mncs` | 0.13 | `scratchtrack.dsp.v1::midi_to_frequency` | **FAIL (exit 42)** | Module uses `f64` scalars & records |
| `mncs/scales.mncs` | 0.13 | `scratchtrack.scales.v1::scale_mask` / `move_clip_beat` | **FAIL (exit 42)** | Module uses `f64` beat-space scalars & `BeatClip` records |

**Summary**: **7/11 ScratchTrack modules PASS Gen 10 native VM compilation & admission**.
All 4 failures (`geometry`, `text`, `dsp`, `scales`) are due to a single capability gap:
Gen 10 does not yet admit Profile 0.12 `f64` types/literals/intrinsics.

## 4. ScratchTrack acceptance workload commands

```bash
# 1. Full ScratchTrack MNCS CI gate (pin sync + 11 modules x 2 backends + 103 live V8 checks + freshness + tsc + vitest + vite build)
bash scripts/verify-mncs.sh

# 2. Real Chromium browser E2E over production dist/ (10 production WASM modules)
npx playwright test

# 3. Upstream V8 WebAssembly conformance regression in mncs-language
cargo test -p mncs-cli --test wasm_v8_conformance
```

## 5. Outstanding capability gaps for Gen 10 & `mncs-language`

1. **Gen 10 `f64` support (Profile 0.12)**: Required for `geometry.mncs`, `text.mncs`, `dsp.mncs`, and `scales.mncs` to reach 11/11 Gen 10 compatibility.
2. **P-001b — Transcendental float intrinsics** (`tanh`, `exp`, `sqrt`, `pow`): Needed to migrate `audio.ts` `softClipCurve` (`tanh`) and direct RMS/envelope DSP.
3. **P-002 — Bounded owned text values**: Needed for note/scale labels and JSON key emission.
4. **P-003 — Range/provenance obligation discharge**: Currently `CMP301` obligations remain `UNKNOWN` on guarded divisions and finite-float checks.
