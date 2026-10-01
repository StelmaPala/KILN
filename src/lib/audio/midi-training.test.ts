import assert from "node:assert/strict";
import test from "node:test";
import { parseMidiPatterns } from "./midi-training.ts";

function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  while ((value >>= 7) > 0) bytes.unshift((value & 0x7f) | 0x80);
  return bytes;
}

function createMidi(events: number[], division = 480): ArrayBuffer {
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, division >> 8, division & 0xff];
  const track = [...events, 0, 0xff, 0x2f, 0];
  const trackHeader = [
    0x4d,
    0x54,
    0x72,
    0x6b,
    (track.length >>> 24) & 0xff,
    (track.length >>> 16) & 0xff,
    (track.length >>> 8) & 0xff,
    track.length & 0xff,
  ];
  return new Uint8Array([...header, ...trackHeader, ...track]).buffer;
}

function melodyEvents(): number[] {
  const events: number[] = [];
  const notes = [60, 64, 67, 69, 72];
  for (const [index, pitch] of notes.entries()) {
    events.push(...variableLength(index === 0 ? 0 : 0), 0x90, pitch, 100);
    events.push(...variableLength(120), 0x80, pitch, 0);
  }
  return events;
}

test("extracts quantized melody phrases and relative pitches from a standard MIDI file", () => {
  const [pattern] = parseMidiPatterns(createMidi(melodyEvents()));

  assert.ok(pattern);
  assert.equal(pattern.steps, 16);
  assert.equal(pattern.events.length, 5);
  assert.deepEqual(
    pattern.events.map((event) => event.step),
    [0, 1, 2, 3, 4],
  );
  assert.deepEqual(
    pattern.events.map((event) => event.semitones),
    [-7, -3, 0, 2, 5],
  );
  assert.ok(pattern.events.every((event) => event.duration >= 1 && event.velocity > 0));
});

test("rejects files that are not Standard MIDI", () => {
  assert.throws(() => parseMidiPatterns(new Uint8Array([1, 2, 3, 4]).buffer), /Standard MIDI/);
});

test("rejects unsupported SMPTE timing", () => {
  assert.throws(() => parseMidiPatterns(createMidi(melodyEvents(), 0xe728)), /PPQ/);
});

test("rejects MIDI without enough melodic notes", () => {
  const events = [0, 0x90, 60, 100, 120, 0x80, 60, 0];
  assert.throws(
    () => parseMidiPatterns(createMidi(events)),
    /wystarczającej liczby nut melodycznych/,
  );
});
