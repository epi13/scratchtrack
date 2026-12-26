# MNCS browser/WASM application boundary

Phase 1 of the MNCS pressure campaign. This document defines the canonical
way ScratchTrack compiles MNCS to WASM and executes it inside the browser
application. The boundary is small, explicit, typed, and measurable.

## Proven shape (2026-12)

Ten MNCS production modules (`meter`, `arrange`, `migrate`, `geometry`,
`wav`, `pack`, `text`, `crc`, `dsp`, `scales`) plus one shared library
module (`le`, imported by `wav` and `pack`) compile through the MNCS
toolchain (`mncs-language` `da7f8b9`, Profile 0.13) to real WebAssembly
MVP binaries under `public/mncs/`:

- one exported WASM function per MNCS function (canonical mangled
  names `mncs_<module>__<fn>`, bound via `bindModuleExports`),
- scalars pass directly (`i64`/`u64` <-> BigInt, `f64` <-> JS number,
  `bool`/`byte`/`u16`/`u32` <-> i32),
- byte views cross through Host ABI v1 (`spec/host-abi.md`:
  `mncs_host_buffer` + packed `offset | len << 32` descriptors; returned
  views honour the bit-63 cell-backed vs packed selector in section 6);
  records return as pointers to 8-byte-slot canonical cells in
  name-sorted field order,
- **zero host imports** for 9 of 10 modules; `geometry.wasm` imports only
  `mncs.sin` and `mncs.cos` (`Math.sin`/`Math.cos`) for Profile 0.12
  trig intrinsics.

Replay: `scripts/mncs-evidence.sh` (source-study + both backends +
agreement + live V8 WASM calls for all 11 source modules / 10 production
artifacts: 379/379 dual-backend corpus cases, 103/103 live V8 checks)
and `scripts/verify-mncs.sh` (the CI gate: pin sync + toolchain pin +
evidence + WASM byte-freshness + typecheck + vitest + vite build).
All green, plus 6/6 Chromium Playwright E2E specs over `dist/`.

## Boundary rules

1. **MNCS owns domain semantics and data processing.** Musical time,
   arrangement state, DSP parameter math, geometry, and serialization logic
   live in `mncs/*.mncs` wherever the language can express them today.
2. **The host owns browser objects.** DOM nodes, `AudioContext` graph
   nodes, `MediaStream`, IndexedDB handles, Google API clients, and service
   workers stay on the TypeScript side. MNCS never names a browser type.
3. **Crossings are coarse and typed.** MNCS produces compact values or
   event batches (integers, codes, ticks); the host performs the browser
   calls. No per-sample host crossings, no JSON on hot paths, no chatty
   per-frame WASM calls from render loops.
4. **Codes cross the boundary, labels stay out.** MNCS has no string type
   yet, so enumerations cross as integer codes with the mapping pinned in
   exactly one place: `src/mncsMeter.ts` (`SUBDIVISION_CODES`,
   `subdivisionToCode`, `codeToSubdivision`). When MNCS gains finite/string
   vocabulary, the codes collapse into it.
5. **Sentinels, not exceptions.** Fallible MNCS kernels return `-1` for
   invalid input (all backends execute scalar returns; payload sums are
   refused by scalar backends). The TS projection maps `-1` to `null`.
   Rich `Result` payloads arrive when the backend envelope supports them.

## Current host-boundary inventory (thin adapters, kept deliberately)

| Area | TS owner | MNCS pressure target |
| --- | --- | --- |
| `AudioContext` graph, kit voicing calls | `src/audio.ts` | parameter math (envelopes, gains, pan, compression config) |
| `MediaDevices` / capture worklet | `src/capture.ts`, `public/capture-processor.js` | take-boundary arithmetic, level analysis |
| IndexedDB blob storage | `src/store.ts` | blob metadata, cache policy |
| Google Identity/Picker/Drive | `src/drive.ts` | manifest/state representation, link parsing |
| DOM/React shell, Canvas geometry mapping | `src/App.tsx`, `src/components/` | geometry generation, hit testing, event interpretation |
| WAV encode/decode bytes | `src/media.ts` | header math, PCM scaling (needs byte buffers + floats) |
| Project JSON parse/stringify | `src/project.ts` migration edges | schema validation, migration, normalization |

## What is NOT a boundary

- `music.ts` tick/subdivision/step math: delegated to the MNCS projection
  (`src/mncsMeter.ts`). The old float-division-plus-epsilon formulation is
  gone.
- Transport tick math in `App.tsx fireTick`: bar length, clip
  activation/length, bar/pattern/motif wraps, drum step index, and motif
  sizing all delegate to the MNCS arrangement projection
  (`src/mncsArrange.ts`). The beats→ticks `Math.round` stays at the edge.
- Session policy: loop-take and Scratch-count guards delegate to
  `mncsLoopTakeAllowed` / `mncsScratchAllowed`; tempo normalization in
  `project.ts` delegates to `mncsNormalizeBpm`.
- Migration math in `project.ts` / `music.ts`: legacy meter mapping, drum
  remap (one MNCS rule replacing two float copies), key normalization,
  motif-bar clamping, and the Auto Scratch version rule delegate to the
  MNCS migration projection (`src/mncsMigrate.ts`). Exact ties now round
  up deterministically (evidenced normalization, see D-003).
- Visual/interaction geometry: beat-step classification, swing phase,
  grid spacing, cell cycling, step advance, drag/tap thresholds, motif
  MIDI policy, row picking, grid-line counts, waveform bucket
  partitioning, **drum-orbit trig coordinates (`orbit_x`/`orbit_y`)**,
  and **waveform SVG line layout (`waveform_line_x`/`waveform_line_height`)**
  all delegate to `src/mncsGeometry.ts` (`geometry.wasm`). Float sample
  peak loops stay host-side at the `AudioBuffer` boundary.
- Audio DSP parameter math in `audio.ts`: **12-TET `midiToFrequency`**,
  **single-stage and 3-stage compression stage parameters + makeup gain**,
  **channel mix & playback window clamping**, **synth voice envelope/gain
  parameters**, and **drum velocity/filter/pitch math** all delegate to
  `src/mncsDsp.ts` (`dsp.wasm`). Web Audio node creation and
  `softClipCurve` (`Math.tanh`, blocked on transcendental intrinsics)
  stay host-side.
- Media container math in `media.ts`: leading-magic classification, WAV
  header field reads at MNCS-owned offsets (via shared `mncs/le.mncs`),
  decodability gates, and encode size laws delegate to `src/mncsWav.ts`.
- Pack layout math in `pack.ts`: record sizes, signature checks, central
  entry parsing (via shared `mncs/le.mncs`), and directory walk steps
  delegate to `src/mncsPack.ts`. Checksums delegate to `src/mncsCrc.ts`
  (native bitwise 256-entry table over 1024-byte windows in `crc.wasm`).
- Position parsing AND formatting in `music.ts`: `parsePosition` and
  **`formatPosition`** run compiled `parse_position`/`position_ticks`/
  `format_position` WASM-first (`text.wasm`, using Host ABI v1 section 6
  sequence-return views). `noteName` delegates to `meter.wasm`
  (`pitch_class`/`octave_of`).
- Music theory, fractional-beat arrangement edits, and starter pattern
  generation (`mncs/scales.mncs`, `scales.wasm`, zero imports):
  - All 25 built-in scales (`scale_mask`), custom interval parser
    (`parse_custom_scale_mask`), interval lookup (`scale_degree_count`,
    `scale_interval_at`), and pad MIDI derivation (`pad_midi_from_mask`)
    power `music.ts` `scaleIntervals` and `padMidi`.
  - Fractional-beat precision kernels (`bar_beats`, `clamp_beat`,
    `quantize_beat`, `sanitize_clip_start_beat`, `sanitize_clip_length_beat`,
    `move_clip_beat`, `resize_clip_beat`, `snip_clip_valid_beat`,
    `snip_clip_left_beat`/`snip_clip_right_beat` returning `BeatClip` `f64`
    records, `loop_in_beat`, `loop_out_beat`) power `music.ts`, `project.ts`
    (`sanitizeClip`), and `App.tsx` (`moveClip`, `resizeClip`,
    `splitSelectedClip`, `setLoopPoint`), preserving 1/32-beat and 0.01-beat
    free precision without forcing edits onto the 24-tick grid (P-007).
  - Deterministic starter drum groove (`starter_pattern_cell`) powers
    `project.ts` `starterPattern`.
- Production execution: `src/mncsWasm.ts` loads all 10 artifacts
  (`meter`, `arrange`, `migrate`, `geometry`, `wav`, `pack`, `text`,
  `crc`, `dsp`, `scales`) at boot (never throws; per-module readiness +
  SHA-256 manifest digest verification; projections are the fallback,
  never a second authority).
- Any new TypeScript "helper" that hides work MNCS should express. When
  MNCS cannot express something, file it in `docs/mncs-pressure.md` and
  push the capability upstream — do not build a ScratchTrack-local
  workaround layer.

## Still beats-space (deferred with reason, see P-007)

- Clip move/resize/snip and loop-range editing in `App.tsx` / `project.ts`
  stay in beats: arrangement snap grids (e.g. 1/32 beat = 0.75 ticks) are
  finer than the transport tick grid, so those edits are not
  whole-tick-exact. Their tick kernels are specified, proven, and tested
  (`mncsSnipValid`, `mncsSnipHalves`, `mncsMoveStart`, `mncsResizeLength`,
  `mncsLoopStartTick`, `mncsLoopEndTick`) and waiting for tick-exact snap.
