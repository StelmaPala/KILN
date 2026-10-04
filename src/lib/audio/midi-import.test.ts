import assert from "node:assert/strict";
import test from "node:test";
import { parseMidiClip } from "./midi-import.ts";
import { serializeMidiClip, type MidiClip } from "./midi-file.ts";
const end = [0, 255, 47, 0];
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const file = (tracks: number[][], format = 1, division = 480) => {
  const bytes = new Uint8Array(14 + tracks.reduce((size, t) => size + 8 + t.length, 0));
  bytes.set([
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    format,
    tracks.length >>> 8,
    tracks.length & 255,
    division >>> 8,
    division & 255,
  ]);
  let offset = 14;
  for (const track of tracks) {
    bytes.set([77, 84, 114, 107, ...u32(track.length)], offset);
    bytes.set(track, offset + 8);
    offset += 8 + track.length;
  }
  return bytes.buffer;
};
const n = (pitch: number) => [0, 144, pitch, 100, 120, 128, pitch, 0, ...end];
test("format 0 running status preserves overlapping notes, fractions, channels and velocity", () => {
  const result = parseMidiClip(
    file(
      [[0, 144, 60, 80, 30, 60, 90, 30, 60, 0, 30, 60, 0, 0, 153, 36, 50, 30, 137, 36, 0, ...end]],
      0,
    ),
  );
  assert.deepEqual(
    result.notes.map((n) => [n.pitch, n.step, n.durationSteps, n.velocity]),
    [
      [60, 0, 0.5, 80 / 127],
      [60, 0.25, 0.5, 90 / 127],
      [36, 0.75, 0.25, 50 / 127],
    ],
  );
});
test("first chronological tempo, all tracks and bars over sixteen", () => {
  const result = parseMidiClip(
    file([
      [120, 255, 81, 3, 7, 161, 32, ...end],
      [0, 255, 81, 3, 15, 66, 64, ...end],
      n(60),
      n(40),
      n(64),
      n(67),
    ]),
  );
  assert.equal(result.bpm, 60);
  assert.deepEqual(
    result.notes.map((n) => n.track),
    ["bass", "melody", "chords", "chords"],
  );
  const c: MidiClip = {
    bpm: 120,
    bars: 25,
    swing: 0,
    notes: [{ step: 380, durationSteps: 4, pitch: 60, velocity: 1, track: "melody" }],
  };
  assert.equal(parseMidiClip(serializeMidiClip(c).slice().buffer).bars, 25);
});
test("export roundtrip preserves note data to MIDI resolution and skips muted", () => {
  const c: MidiClip = {
    bpm: 120,
    bars: 2,
    swing: 0,
    notes: [
      { step: 0.25, durationSteps: 1.5, pitch: 60, velocity: 80 / 127, track: "melody" },
      { step: 1, durationSteps: 2, pitch: 35, velocity: 70 / 127, track: "bass" },
      { step: 2, durationSteps: 3, pitch: 67, velocity: 60 / 127, track: "chords" },
      { step: 4, durationSteps: 1, pitch: 90, velocity: 1, track: "melody", muted: true },
    ],
  };
  const r = parseMidiClip(serializeMidiClip(c).slice().buffer);
  assert.equal(r.bpm, c.bpm);
  assert.equal(r.bars, c.bars);
  assert.deepEqual(
    r.notes.map(({ id: _id, ...n }) => n),
    c.notes.filter((n) => !n.muted),
  );
});
test("named tracks retain identity through empty melody and trailing silent bars", () => {
  for (const track of ["bass", "chords"] as const) {
    const c: MidiClip = {
      bpm: 120,
      bars: 8,
      swing: 0,
      notes: [{ step: 0, durationSteps: 1, pitch: 40, velocity: 1, track }],
    };
    const result = parseMidiClip(serializeMidiClip(c).slice().buffer);
    assert.equal(result.notes[0]!.track, track);
    assert.equal(result.bars, 8);
  }
  assert.equal(
    parseMidiClip(serializeMidiClip({ bpm: 120, bars: 12, swing: 0, notes: [] }).slice().buffer)
      .bars,
    12,
  );
  const named = [0, 255, 3, 4, 66, 97, 115, 115, ...n(40)];
  assert.equal(parseMidiClip(file([named])).notes[0]!.track, "bass");
});
test("4096-bar boundary includes silent EOT; huge tick deltas reject with guidance", () => {
  const vlq = (value: number) => {
    const bytes = [value & 127];
    while ((value = Math.floor(value / 128)) > 0) bytes.unshift((value & 127) | 128);
    return bytes;
  };
  const ticks = 4096 * 4 * 480;
  assert.equal(parseMidiClip(file([[...vlq(ticks), 255, 47, 0]])).bars, 4096);
  assert.throws(
    () => parseMidiClip(file([[...vlq(ticks + 1), 255, 47, 0]])),
    /4096 bars; trim or split/,
  );
  assert.throws(
    () => parseMidiClip(file([[...vlq(0x0fffffff), 144, 60, 1, ...end]], 0, 1)),
    /4096 bars; trim or split/,
  );
  const zero = parseMidiClip(file([[0, 144, 60, 1, 0, 128, 60, 0, ...end]]));
  assert.equal(zero.notes[0]!.durationSteps, 0);
});
test("fractional swing is continuous and preserves note ordering", () => {
  const c: MidiClip = {
    bpm: 120,
    bars: 1,
    swing: 0.5,
    notes: [0.5, 1, 1.5].map((step) => ({
      step,
      durationSteps: 0.25,
      pitch: 60,
      velocity: 1,
      track: "melody",
    })),
  };
  const r = parseMidiClip(serializeMidiClip(c).slice().buffer);
  assert.deepEqual(
    r.notes.map((n) => n.step),
    [0.75, 1.5, 1.75],
  );
});
test("export onsets AND durations match audio triangular swing at both endpoints", () => {
  for (const swing of [0, 0.17, 0.5, 0.75]) {
    const c: MidiClip = {
      bpm: 120,
      bars: 2,
      swing,
      notes: [
        [0.25, 0.25],
        [0.75, 0.5],
        [1.25, 0.5],
        [1.75, 0.5],
        [2 / 3, 4 / 3],
        [15.75, 1.5],
        [0, 0.0001],
      ].map(([step, durationSteps], i) => ({
        step: step!,
        durationSteps: durationSteps!,
        pitch: 60 + i,
        velocity: 1,
        track: "melody",
      })),
    };
    const r = parseMidiClip(serializeMidiClip(c).slice().buffer);
    const audioWarp = (step: number) => {
      const pair = ((step % 2) + 2) % 2;
      return step + swing * (pair <= 1 ? pair : 2 - pair);
    };
    for (const source of c.notes) {
      const imported = r.notes.find((n) => n.pitch === source.pitch)!;
      const startTick = Math.round(audioWarp(source.step) * 120);
      const endTick = Math.max(
        startTick + 1,
        Math.round(audioWarp(source.step + source.durationSteps) * 120),
      );
      assert.equal(imported.step, startTick / 120);
      assert.equal(imported.durationSteps, (endTick - startTick) / 120);
    }
  }
});
test("resource limits reject compact event floods, note floods, and excess empty tracks", () => {
  const events: number[] = [];
  for (let i = 0; i < 250_000; i++) events.push(0, 192, 0);
  events.push(...end);
  assert.throws(() => parseMidiClip(file([events])), /event limit/);
  const notes: number[] = [];
  for (let i = 0; i < 50_001; i++) notes.push(0, 144, 60, 1);
  notes.push(...end);
  assert.throws(() => parseMidiClip(file([notes])), /note limit/);
  assert.throws(() => parseMidiClip(file(Array.from({ length: 1025 }, () => end))), /track limit/);
  assert.throws(() => parseMidiClip(new ArrayBuffer(0)), /truncated/);
  assert.throws(() => parseMidiClip(file([])), /track count/);
  assert.throws(() => parseMidiClip(file([[]])), /end-of-track/);
  assert.deepEqual(parseMidiClip(file([end])), { bpm: 120, bars: 1, swing: 0, notes: [] });
});
test("large overlapping same-pitch queues preserve every note in FIFO order", () => {
  const track: number[] = [];
  for (let i = 0; i < 20_000; i++) track.push(1, 144, 60, 1 + (i % 127));
  for (let i = 0; i < 20_000; i++) track.push(1, 128, 60, 0);
  track.push(...end);
  const result = parseMidiClip(file([track]));
  assert.equal(result.notes.length, 20_000);
  for (let i = 0; i < result.notes.length; i++) {
    assert.equal(result.notes[i]!.step, (i + 1) / 120);
    assert.equal(result.notes[i]!.durationSteps, 20_000 / 120);
    assert.equal(result.notes[i]!.velocity, (1 + (i % 127)) / 127);
  }
});
test("rejects invalid formats, SMPTE, oversized, malformed and truncated files", () => {
  assert.throws(() => parseMidiClip(file([n(60)], 2)), /formats/);
  assert.throws(() => parseMidiClip(file([n(60)], 0, 0xe728)), /SMPTE/);
  assert.throws(() => parseMidiClip(new ArrayBuffer(10 * 1024 * 1024 + 1)), /10 MB/);
  const valid = new Uint8Array(file([n(60)]));
  for (let length = 0; length < valid.length; length++)
    assert.throws(() => parseMidiClip(valid.slice(0, length).buffer));
  for (const track of [
    [0, 60, 80, ...end],
    [0, 144, 128, 80, ...end],
    [0, 144, 60, 80, ...end],
    [0, 255, 81, 3, 0, 0, 0, ...end],
    [128, 128, 128, 128, 0],
    [0, 240, 10, 1],
    [0, 192],
    [0, 255, 47, 1, 0],
    [0, 255, 47, 0, 0],
  ])
    assert.throws(() => parseMidiClip(file([track])));
});
test("meta/sysex and one-byte channel events are skipped with strict running-status reset", () => {
  assert.equal(
    parseMidiClip(file([[0, 192, 3, 0, 4, 0, 208, 20, 0, 240, 2, 1, 247, ...n(60)]])).notes.length,
    1,
  );
  assert.throws(
    () => parseMidiClip(file([[0, 144, 60, 80, 0, 255, 1, 0, 0, 60, 0, ...end]])),
    /running status/,
  );
  assert.deepEqual(parseMidiClip(file([end])).notes, []);
});
