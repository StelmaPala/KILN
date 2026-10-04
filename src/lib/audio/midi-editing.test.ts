import assert from "node:assert/strict";
import test from "node:test";
import {
  CHORD_SHAPES,
  EDITOR_SCALES,
  SNAP_OPTIONS,
  createNoteId,
  ensureNoteIds,
  scalePitches,
  snapPitch,
  transformNotes,
} from "./midi-editing.ts";
import type { MidiClip, MidiClipNote } from "./midi-file.ts";
const note = (id: string, step: number, pitch = 60, durationSteps = 1): MidiClipNote => ({
  id,
  step,
  pitch,
  durationSteps,
  velocity: 0.8,
  track: "melody",
});
const clip = (...notes: MidiClipNote[]): MidiClip => ({ bpm: 120, bars: 2, swing: 0, notes });
const all = (c: MidiClip) => new Set(c.notes.map((n) => n.id!));

test("IDs are unique, stable, immutable, and repair duplicates", () => {
  const c = clip(note("a", 0), note("a", 1), { ...note("", 2), id: undefined });
  const before = structuredClone(c),
    result = ensureNoteIds(c);
  assert.equal(new Set(result.notes.map((n) => n.id)).size, 3);
  assert.equal(result.notes[0]!.id, "a");
  assert.deepEqual(ensureNoteIds(result), result);
  assert.deepEqual(c, before);
  assert.notEqual(createNoteId(), createNoteId());
});
test("scale and chord contracts include triplets and enharmonic roots", () => {
  assert.ok(SNAP_OPTIONS.some((s) => s.value === 0));
  assert.ok(SNAP_OPTIONS.some((s) => s.value === 16));
  assert.ok(SNAP_OPTIONS.some((s) => s.value === 2 / 3));
  assert.deepEqual(CHORD_SHAPES.Single, [0]);
  assert.ok(EDITOR_SCALES["Harmonic Minor"]);
  assert.deepEqual(scalePitches("Db", "Major"), scalePitches("C#", "major"));
  assert.equal(snapPitch(61, [0, 2]), 60);
  assert.equal(snapPitch(127, [0]), 120);
});
test("empty selection and unknown operations do nothing", () => {
  const c = clip(note("a", 0));
  assert.deepEqual(transformNotes(c, new Set(), "transpose", { amount: 4 }), c);
  assert.deepEqual(transformNotes(c, all(c), "unknown"), c);
});
test("identity operations preserve imported short, quiet, and out-of-range data exactly", () => {
  const c = clip({ ...note("a", 40, 60, 1 / 1000), velocity: 1 / 127 }, note("b", 0, 64, 40));
  const cases: [string, Parameters<typeof transformNotes>[3]][] = [
    ["transpose", { amount: 0 }],
    ["stretch", { factor: 1 }],
    ["velocity", { factor: 1 }],
    ["quantize", { grid: 0, length: true }],
    ["quantize", { strength: 0, length: true }],
    ["humanize", { timing: 0, velocity: 0, length: true, amount: 0 }],
    ["randomize", { timing: 0, velocity: 0, pitch: 0, octave: 0, length: true, amount: 0 }],
    ["strum", { timing: 0, velocity: 0 }],
  ];
  for (const [op, options] of cases)
    assert.strictEqual(transformNotes(c, all(c), op, options), c, op);
});
test("nonidentity edits do not clamp unrelated imported dimensions", () => {
  const c = clip({ ...note("a", 0.1, 60, 1 / 1000), velocity: 1 / 127 });
  const transpose = transformNotes(c, all(c), "transpose", { amount: 2 }).notes[0]!;
  assert.deepEqual(transpose, { ...c.notes[0], pitch: 62 });
  const velocity = transformNotes(c, all(c), "velocity", { factor: 2 }).notes[0]!;
  assert.deepEqual(velocity, { ...c.notes[0], velocity: 2 / 127 });
});
test("velocity-only edits preserve notes outside a narrowed loop and zero durations", () => {
  const c = clip(note("a", 80, 60, 0), note("b", 100, 64, 4));
  for (const op of ["velocity", "humanize", "randomize", "strum"]) {
    const result = transformNotes(c, all(c), op, { factor: 0.5, timing: 0, velocity: 0.2 });
    assert.deepEqual(
      result.notes.map((n) => [n.step, n.durationSteps, n.pitch]),
      [
        [80, 0, 60],
        [100, 4, 64],
      ],
      op,
    );
  }
  const zero = clip(note("a", 2, 60, 0));
  const stretched = transformNotes(zero, all(zero), "stretch", { factor: 2 });
  assert.equal(stretched.notes[0]!.step, 2);
  assert.equal(stretched.notes[0]!.durationSteps, 0);
});
test("transpose preserves intervals at MIDI boundaries; invert reflects pitch range", () => {
  const c = clip(note("a", 0, 120), note("b", 1, 125), note("c", 2, 30));
  const ids = new Set(["a", "b"]),
    before = structuredClone(c);
  assert.deepEqual(
    transformNotes(c, ids, "transpose", { amount: 12 }).notes.map((n) => n.pitch),
    [122, 127, 30],
  );
  assert.deepEqual(
    transformNotes(c, ids, "invert").notes.map((n) => n.pitch),
    [125, 120, 30],
  );
  assert.deepEqual(c, before);
});
test("reverse and flip reflect note ends in the selection span", () => {
  const c = clip(note("a", 3, 60, 2), note("b", 8, 64, 1));
  for (const operation of ["reverse", "flip"]) {
    const result = transformNotes(c, all(c), operation);
    assert.deepEqual(
      result.notes.map((n) => n.step),
      [7, 3],
    );
    assert.deepEqual(transformNotes(result, all(result), operation), c);
  }
});
test("stretch constrains the group and preserves shape and note count", () => {
  const c = clip(note("a", 16, 60, 2), note("b", 20, 64, 4));
  const r = transformNotes(c, all(c), "stretch", { factor: 10 });
  assert.deepEqual(
    r.notes.map((n) => [n.step, n.durationSteps]),
    [
      [16, 4],
      [24, 8],
    ],
  );
});
test("quantization strength, None, lengths, and fractional grids", () => {
  const c = clip(note("a", 0.3, 60, 1.3));
  assert.deepEqual(transformNotes(c, all(c), "quantize", { grid: 0 }), c);
  const n = transformNotes(c, all(c), "quantize", { grid: 1, strength: 0.5, length: true })
    .notes[0]!;
  assert.equal(n.step, 0.15);
  assert.equal(n.durationSteps, 1.15);
  assert.equal(transformNotes(c, all(c), "quantize", { grid: 2 / 3 }).notes[0]!.step, 0);
});
test("legato preserves chords and separates tracks", () => {
  const c = clip(note("a", 0), note("b", 0, 64), note("c", 5), { ...note("d", 2), track: "bass" });
  assert.deepEqual(
    transformNotes(c, all(c), "legato").notes.map((n) => n.durationSteps),
    [5, 5, 27, 30],
  );
});
test("seeded variation is reproducible, bounded and keeps unselected notes intact", () => {
  const c = {
    ...clip(note("a", 0, 0), note("b", 31, 127), note("c", 12)),
    key: "C",
    scale: "Major",
  };
  for (const operation of ["humanize", "randomize"]) {
    const opts = {
      timing: 20,
      velocity: 2,
      pitch: 3,
      octave: 1,
      length: true,
      amount: 5,
      seed: 23,
    };
    const ids = new Set(["a", "b"]),
      result = transformNotes(c, ids, operation, opts);
    assert.deepEqual(result, transformNotes(c, ids, operation, opts));
    assert.deepEqual(result.notes[2], c.notes[2]);
    for (const n of result.notes) {
      assert.ok(n.pitch >= 0 && n.pitch <= 127 && n.velocity >= 0.01 && n.velocity <= 1);
      assert.ok(n.step >= 0 && n.durationSteps >= 1 / 64 && n.step + n.durationSteps <= 32);
    }
  }
});
test("velocity scales and clamps; strum orders each chord in either direction", () => {
  const c = clip(note("a", 0, 67), note("b", 0, 60), note("c", 0, 64));
  assert.ok(
    transformNotes(c, all(c), "velocity", { factor: 2 }).notes.every((n) => n.velocity === 1),
  );
  assert.deepEqual(
    transformNotes(c, all(c), "strum", { timing: 2 }).notes.map((n) => n.step),
    [2, 0, 1],
  );
  assert.deepEqual(
    transformNotes(c, all(c), "strum", { timing: 2, direction: "down" }).notes.map((n) => n.step),
    [0, 2, 1],
  );
});
