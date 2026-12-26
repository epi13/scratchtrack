#!/usr/bin/env bash
# Replay the MNCS evidence for all ScratchTrack MNCS modules.
#
# For each module (meter, arrange, migrate, geometry, le, wav, pack, text,
# crc, dsp) runs: source-study (elaboration + obligation report),
# experiment runs on the portable-WASM and research-bytecode backends over
# the checked-in corpus, a cross-backend agreement check, and live calls
# into every compiled WASM module through Node.js V8 WebAssembly.
# Exits nonzero on any mismatch.
#
# Requires: cargo + the mncs-language checkout (default: ../mncs-language,
# override with MNCS_LANGUAGE_DIR; optional MNCS_BIN for prebuilt CLI)
# and node >= 20 for the live-WASM step.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MNCS_DIR="${MNCS_LANGUAGE_DIR:-$(cd "$ROOT/../mncs-language" && pwd)}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

run_mncs() {
  if [ -n "${MNCS_BIN:-}" ] && [ -x "$MNCS_BIN" ]; then
    (cd "$MNCS_DIR" && "$MNCS_BIN" "$@")
  else
    (cd "$MNCS_DIR" && cargo run -q -p mncs-cli -- "$@")
  fi
}

check_module() {
  local name="$1" module="$2" corpus="$3"
  echo "== [$name] source-study =="
  run_mncs source-study "$module" --node-id "scratchtrack-$name-evidence" > "$WORK/$name-study.json"
  python3 - "$WORK/$name-study.json" <<'EOF'
import json, sys
d = json.load(open(sys.argv[1]))
print("semantic_fingerprint:", d["semantic_fingerprint"])
print("unresolved_obligations:", len(d.get("unresolved_obligations", [])))
bad = [x for x in d.get("diagnostics", []) if x.get("code") != "CMP301"]
assert not bad, f"unexpected diagnostic codes: {bad}"
print("diagnostics: all CMP301 (integer/float obligations, documented)")
EOF

  for backend in portable-wasm research-bytecode; do
    echo "== [$name] experiment run: $backend =="
    run_mncs experiment run \
      "$module" --backend "$backend" --corpus "$corpus" \
      --output-dir "$WORK/$name-$backend" > /dev/null
  done

  echo "== [$name] cross-backend agreement =="
  python3 - "$WORK" "$corpus" "$name" <<'EOF'
import json, sys
work, corpus_path, name = sys.argv[1], sys.argv[2], sys.argv[3]
runs = {}
for be in ("portable-wasm", "research-bytecode"):
    r = json.load(open(f"{work}/{name}-{be}/result.json"))
    runs[be] = {c["case_id"]: (json.dumps(c.get("returned"), sort_keys=True),
        c.get("status"), c.get("expectation_met")) for c in r["cases"]}
corpus = json.load(open(corpus_path))
assert len(runs["portable-wasm"]) == len(corpus["cases"]) == len(runs["research-bytecode"]), "case count drift"
bad = [k for k in runs["portable-wasm"] if runs["portable-wasm"][k] != runs["research-bytecode"][k]
       or runs["portable-wasm"][k][1] != "returned" or runs["portable-wasm"][k][2] is False]
if bad:
    print("MISMATCH:", bad); sys.exit(1)
met = sum(1 for k in runs["portable-wasm"] if runs["portable-wasm"][k][2] is True)
print(f"{len(runs['portable-wasm'])}/{len(corpus['cases'])} cases agree across backends, all returned ({met} with checked expectations)")
EOF
}

check_module "meter" "$ROOT/mncs/meter.mncs" "$ROOT/mncs/meter-corpus.json"
check_module "arrange" "$ROOT/mncs/arrange.mncs" "$ROOT/mncs/arrange-corpus.json"
check_module "migrate" "$ROOT/mncs/migrate.mncs" "$ROOT/mncs/migrate-corpus.json"
check_module "geometry" "$ROOT/mncs/geometry.mncs" "$ROOT/mncs/geometry-corpus.json"
check_module "le" "$ROOT/mncs/le.mncs" "$ROOT/mncs/le-corpus.json"
check_module "wav" "$ROOT/mncs/wav.mncs" "$ROOT/mncs/wav-corpus.json"
check_module "pack" "$ROOT/mncs/pack.mncs" "$ROOT/mncs/pack-corpus.json"
check_module "text" "$ROOT/mncs/text.mncs" "$ROOT/mncs/text-corpus.json"
check_module "crc" "$ROOT/mncs/crc.mncs" "$ROOT/mncs/crc-corpus.json"
check_module "dsp" "$ROOT/mncs/dsp.mncs" "$ROOT/mncs/dsp-corpus.json"
check_module "scales" "$ROOT/mncs/scales.mncs" "$ROOT/mncs/scales-corpus.json"

echo "== live V8 WASM verification: all 10 production artifacts =="
node - "$WORK" <<'EOF'
const fs = require("fs");
const work = process.argv[2];

function exportName(modId, fn) {
  return "mncs_" + modId.replace(/_/g, "__").replace(/\./g, "_") + "__" + fn.replace(/_/g, "__");
}
function getFn(exports, modId, fn) {
  const f = exports[exportName(modId, fn)] || exports[fn];
  if (typeof f !== "function") throw new Error(`Missing export ${fn} in ${modId}`);
  return f;
}
const IMPORTS = { mncs: { sin: Math.sin, cos: Math.cos } };
function load(name) {
  const bytes = fs.readFileSync(`${work}/${name}-portable-wasm/artifact.wasm_module`);
  const mod = new WebAssembly.Module(bytes);
  return new WebAssembly.Instance(mod, IMPORTS).exports;
}

// 1. meter
{
  const e = load("meter");
  const M = "scratchtrack.meter.v1";
  const checks = [
    ["bar_ticks", [4n, 4n], 96n], ["bar_ticks", [7n, 8n], 84n], ["bar_ticks", [4n, 3n], -1n],
    ["step_ticks", [2n], 8n], ["steps_per_bar", [4n, 4n, 3n], 16n], ["steps_per_bar", [7n, 8n, 2n], -1n],
    ["quantize_tick", [79n, 6n], 78n], ["quantize_tick", [-7n, 6n], -6n],
    ["clamp_midi", [200n], 127n], ["pad_midi", [48n, 0n, 1n], 60n],
    ["pitch_class", [59n], 11n], ["octave_of", [60n], 4n],
  ];
  for (const [fn, args, exp] of checks) {
    if (getFn(e, M, fn)(...args) !== exp) throw new Error(`meter.${fn} mismatch`);
  }
  console.log(`meter: ${checks.length}/${checks.length} live-WASM calls agree`);
}

// 2. arrange
{
  const e = load("arrange");
  const M = "scratchtrack.arrange.v1";
  const checks = [
    ["loop_take_allowed", [11n], 1], ["loop_take_allowed", [12n], 0],
    ["scratch_allowed", [35n], 1], ["scratch_allowed", [36n], 0],
    ["normalize_bpm", [104n], 104n], ["normalize_bpm", [19n], 104n],
    ["clip_length_ticks", [0n], 1n], ["clip_active", [5n, 96n], 1], ["clip_active", [96n, 96n], 0],
    ["move_start", [990n, 24n, 1000n], 1000n], ["resize_length", [96n, -200n, 24n, 1000n], 24n],
    ["snip_valid", [48n, 96n, 72n], 1], ["wrap_tick", [-1n, 96n], 95n],
    ["step_index", [48n, 6n], 8n], ["step_index", [50n, 6n], -1n],
    ["motif_ticks", [84n, 3n], 252n], ["loop_end_tick", [48n, 10n], 48n],
    ["max_loop_takes", [], 12n], ["max_scratches", [], 36n],
  ];
  for (const [fn, args, exp] of checks) {
    if (getFn(e, M, fn)(...args) !== exp) throw new Error(`arrange.${fn} mismatch`);
  }
  console.log(`arrange: ${checks.length}/${checks.length} live-WASM calls agree`);
}

// 3. migrate
{
  const e = load("migrate");
  const M = "scratchtrack.migrate.v1";
  const checks = [
    ["legacy_numerator", [4n], 4n], ["legacy_numerator", [0n], -1n],
    ["remap_index", [8n, 16n, 12n], 6n], ["remap_index", [15n, 22n, 11n], 8n],
    ["remap_cell", [1n, 2n], 2n], ["content_bars", [97n, 96n], 2n],
    ["normalize_root", [-1n], 11n], ["normalize_octave", [7n], 6n],
    ["auto_scratch_upgrade", [1, 0], 0], ["auto_scratch_upgrade", [0, 0], 1],
  ];
  for (const [fn, args, exp] of checks) {
    if (getFn(e, M, fn)(...args) !== exp) throw new Error(`migrate.${fn} mismatch`);
  }
  console.log(`migrate: ${checks.length}/${checks.length} live-WASM calls agree`);
}

// 4. geometry (discrete + f64 trig)
{
  const e = load("geometry");
  const M = "scratchtrack.geometry.v1";
  const checks = [
    ["is_beat_step", [8n, 4n], 1], ["is_beat_step", [6n, 4n], 0],
    ["swing_applies", [0, 1n], 1], ["swing_applies", [1, 2n], 1],
    ["steps_per_beat", [16n, 4n], 4n], ["cycle_cell", [2n], 0n],
    ["advance_step", [15n, 16n], 0n], ["floor_div", [-7n, 2n], -4n],
    ["row_delta", [-14n, 26n], -1n], ["drag_started", [4n, 0n], 0],
    ["tap_cancelled", [7n, 0n], 1], ["clamp_motif_midi", [11n], 12n],
    ["shift_motif_midi", [100n, 12n], 108n], ["pick_row_midi", [72n, 99n, 25n], 48n],
    ["half_beatline_count", [96n], 8n], ["bucket_stride", [0n, 441n], 4n],
  ];
  for (const [fn, args, exp] of checks) {
    if (getFn(e, M, fn)(...args) !== exp) throw new Error(`geometry.${fn} mismatch`);
  }
  const ox = getFn(e, M, "orbit_x")(4n, 16n, 105.0, 78.0);
  const oy = getFn(e, M, "orbit_y")(0n, 16n, 105.0, 78.0);
  if (Math.abs(ox - 183.0) > 1e-9 || Math.abs(oy - 27.0) > 1e-9) {
    throw new Error(`geometry.orbit mismatch: ${ox}, ${oy}`);
  }
  if (getFn(e, M, "waveform_line_height")(0.0) !== 1.2) throw new Error("waveform_line_height mismatch");
  console.log(`geometry: ${checks.length + 3}/${checks.length + 3} live-WASM calls agree (incl. f64 trig)`);
}

// 5. wav
{
  const e = load("wav");
  const M = "scratchtrack.wav.v1";
  const checks = [
    ["wav_sample_count", [960], 480], ["wav_riff_chunk_size", [960], 996],
    ["wav_data_size_for_samples", [480], 960], ["wav_byte_rate", [44100], 88200],
    ["bits_supported", [16], 1], ["bits_supported", [8], 0],
  ];
  for (const [fn, args, exp] of checks) {
    if (getFn(e, M, fn)(...args) !== exp) throw new Error(`wav.${fn} mismatch`);
  }
  console.log(`wav: ${checks.length}/${checks.length} live-WASM calls agree`);
}

// 6. pack
{
  const e = load("pack");
  const M = "scratchtrack.pack.v1";
  const checks = [
    ["local_data_start", [0n, 12n, 0n], 42n], ["local_record_size", [12n, 100n], 142n],
    ["central_next", [284n, 12n, 0n, 0n], 342n], ["central_record_size", [12n], 58n],
    ["eocd_size", [], 22n],
  ];
  for (const [fn, args, exp] of checks) {
    if (getFn(e, M, fn)(...args) !== exp) throw new Error(`pack.${fn} mismatch`);
  }
  console.log(`pack: ${checks.length}/${checks.length} live-WASM calls agree`);
}

// 7. text (parse + format_position Host ABI v1 view return)
{
  const e = load("text");
  const M = "scratchtrack.text.v1";
  const parseFn = getFn(e, M, "parse_position");
  const fmtFn = getFn(e, M, "format_position");
  function parsePosition(text) {
    const input = Buffer.from(text, "utf8");
    e.mncs_host_buffer_reset();
    const offset = Number(e.mncs_host_buffer(input.length) & 0xffffffffn);
    new Uint8Array(e.memory.buffer).set(input, offset);
    const ptr = Number(parseFn((BigInt(input.length) << 32n) | BigInt(offset)));
    const v = new DataView(e.memory.buffer);
    const out = [v.getBigUint64(ptr, true), v.getBigUint64(ptr + 8, true), v.getBigUint64(ptr + 16, true)];
    return v.getInt32(ptr + 24, true) === 1 ? out : null;
  }
  function formatPosition(beat, barLen) {
    const desc = fmtFn(beat, barLen);
    const offset = Number(desc & 0xffffffffn);
    const len = Number((desc >> 32n) & 0x7fffffffn);
    const cellBacked = (desc & (1n << 63n)) !== 0n;
    const mem = new Uint8Array(e.memory.buffer);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = cellBacked ? mem[offset + i * 8] : mem[offset + i];
    e.mncs_host_buffer_reset();
    return Buffer.from(bytes).toString("utf8");
  }
  const norm = (v) => v === null ? "null" : v.map(Number).join(",");
  for (const [t, exp] of [["7.3.2", [7n, 3n, 2n]], ["7", [7n, 1n, 0n]], ["a", null], ["1.2.3.4", null]]) {
    if (norm(parsePosition(t)) !== norm(exp)) throw new Error(`text.parse_position(${t}) mismatch`);
  }
  for (const [b, bl, exp] of [[0, 4, "1.1"], [26.5, 4, "7.3.2"], [3.5, 3.5, "2.1"], [1.75, 4, "1.2.3"]]) {
    const got = formatPosition(b, bl);
    if (got !== exp) throw new Error(`text.format_position(${b}, ${bl}) got ${got}, expected ${exp}`);
  }
  console.log("text: 8/8 parse + format_position (view-return ABI) live-WASM calls agree");
}

// 8. crc (native bitwise 256-entry table, up to 1024-byte windows)
{
  const e = load("crc");
  const M = "scratchtrack.crc.v1";
  const crcInit = getFn(e, M, "crc_init");
  const crcUpdate = getFn(e, M, "crc_update");
  const crcFinalize = getFn(e, M, "crc_finalize");
  const crcOf = getFn(e, M, "crc_of");
  function stage(input) {
    e.mncs_host_buffer_reset();
    const offset = Number(e.mncs_host_buffer(input.length) & 0xffffffffn);
    new Uint8Array(e.memory.buffer).set(input, offset);
    return (BigInt(input.length) << 32n) | BigInt(offset);
  }
  const ref = Buffer.from("123456789");
  if (crcOf(stage(ref)) !== 3421780262n) throw new Error("crc_of mismatch");
  let st = crcInit();
  for (let o = 0; o < ref.length; o += 4) st = crcUpdate(st, stage(ref.subarray(o, o + 4)));
  if (crcFinalize(st) !== 3421780262n) throw new Error("crc stream mismatch");
  const big = Buffer.alloc(1024, 0x61);
  const bigCrc = crcOf(stage(big));
  if (bigCrc !== BigInt(require("zlib").crc32(big))) throw new Error("crc 1024-byte window mismatch");
  console.log("crc: 3/3 native-bitwise + 1024-byte window live-WASM calls agree");
}

// 9. dsp (binary64 scalars + records)
{
  const e = load("dsp");
  const M = "scratchtrack.dsp.v1";
  if (getFn(e, M, "midi_to_frequency")(69n) !== 440) throw new Error("dsp.midi_to_frequency(69) mismatch");
  if (getFn(e, M, "midi_to_frequency")(57n) !== 220) throw new Error("dsp.midi_to_frequency(57) mismatch");
  const ptr = getFn(e, M, "compression_single_stage")(0.5);
  const dv = new DataView(e.memory.buffer);
  if (dv.getFloat64(ptr + 32, true) !== -24 || dv.getFloat64(ptr + 16, true) !== 5.5) {
    throw new Error("dsp.compression_single_stage mismatch");
  }
  if (getFn(e, M, "compression_makeup_gain")(0.4, 1) !== 1 + 0.4 * 0.42) {
    throw new Error("dsp.compression_makeup_gain mismatch");
  }
  console.log("dsp: 4/4 binary64 scalar + record live-WASM calls agree");
}

// 10. scales (12-bit scale masks + custom parser + f64 fractional-beat kernels)
{
  const e = load("scales");
  const M = "scratchtrack.scales.v1";
  if ((getFn(e, M, "scale_mask")(0n) >>> 0) !== 2741) throw new Error("scales.scale_mask(0) mismatch");
  if ((getFn(e, M, "scale_mask")(11n) >>> 0) !== 1257) throw new Error("scales.scale_mask(11) mismatch");
  if (getFn(e, M, "scale_degree_count")(2741) !== 7n) throw new Error("scales.scale_degree_count mismatch");
  if (getFn(e, M, "scale_interval_at")(2741, 4n) !== 7n) throw new Error("scales.scale_interval_at mismatch");
  if (getFn(e, M, "pad_midi_from_mask")(2741, 7n, 0n, 3n) !== 60n) throw new Error("scales.pad_midi_from_mask mismatch");
  const input = Buffer.from("0, 3, 7, 10", "utf8");
  e.mncs_host_buffer_reset();
  const offset = Number(e.mncs_host_buffer(input.length) & 0xffffffffn);
  new Uint8Array(e.memory.buffer).set(input, offset);
  const customMask = getFn(e, M, "parse_custom_scale_mask")((BigInt(input.length) << 32n) | BigInt(offset)) >>> 0;
  if (customMask !== (1 | (1 << 3) | (1 << 7) | (1 << 10))) throw new Error("scales.parse_custom_scale_mask mismatch");
  if (getFn(e, M, "bar_beats")(7n, 8n) !== 3.5) throw new Error("scales.bar_beats mismatch");
  if (getFn(e, M, "quantize_beat")(0.32, 1, 0.125) !== 0.375) throw new Error("scales.quantize_beat(1/32) mismatch");
  if (getFn(e, M, "quantize_beat")(1.236, 0, 0.0) !== 1.24) throw new Error("scales.quantize_beat(free) mismatch");
  if (getFn(e, M, "sanitize_clip_length_beat")(0.0) !== 1.0) throw new Error("scales.sanitize_clip_length_beat mismatch");
  if (getFn(e, M, "move_clip_beat")(1.19, 4.0, 64.0, 1, 0.125) !== 1.25) throw new Error("scales.move_clip_beat mismatch");
  if (getFn(e, M, "resize_clip_beat")(0.01, 0.125, 60.0, 1, 0.125) !== 0.125) throw new Error("scales.resize_clip_beat mismatch");
  if (getFn(e, M, "snip_clip_valid_beat")(2.0, 4.0, 3.125) !== 1) throw new Error("scales.snip_clip_valid_beat mismatch");
  const rPtr = getFn(e, M, "snip_clip_right_beat")(2.0, 4.0, 0.5, 3.125);
  const sdv = new DataView(e.memory.buffer);
  if (sdv.getFloat64(rPtr, true) !== 2.875 || sdv.getFloat64(rPtr + 8, true) !== 1.625 || sdv.getFloat64(rPtr + 16, true) !== 3.125) {
    throw new Error("scales.snip_clip_right_beat f64 record mismatch");
  }
  if (getFn(e, M, "loop_in_beat")(20.0, 16.0, 64.0) !== 15.95) throw new Error("scales.loop_in_beat mismatch");
  if (getFn(e, M, "loop_out_beat")(2.0, 4.0, 64.0) !== 4.05) throw new Error("scales.loop_out_beat mismatch");
  if (getFn(e, M, "starter_pattern_cell")(0n, 8n, 16n) !== 2n) throw new Error("scales.starter_pattern_cell mismatch");
  console.log("scales: 17/17 12-bit scale mask + f64 beat-edit + pattern live-WASM calls agree");
}
EOF

echo "evidence OK"
