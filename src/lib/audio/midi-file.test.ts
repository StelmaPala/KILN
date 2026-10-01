import assert from "node:assert/strict";
import test from "node:test";
import { parseMidiPatterns } from "./midi-training.ts";
import { serializeMidiClip, type MidiClip } from "./midi-file.ts";

const clip: MidiClip = {
  bpm: 120,
  bars: 4,
  swing: 0,
  notes: [
    { step: 0, durationSteps: 4, pitch: 60, velocity: 0.9, track: "melody" },
    { step: 4, durationSteps: 4, pitch: 64, velocity: 0.8, track: "melody" },
    { step: 8, durationSteps: 4, pitch: 67, velocity: 0.8, track: "melody" },
    { step: 12, durationSteps: 4, pitch: 72, velocity: 0.9, track: "melody" },
    { step: 0, durationSteps: 8, pitch: 36, velocity: 0.7, track: "bass" },
    { step: 16, durationSteps: 8, pitch: 41, velocity: 0.7, track: "bass" },
    { step: 32, durationSteps: 8, pitch: 43, velocity: 0.7, track: "bass" },
    { step: 48, durationSteps: 8, pitch: 36, velocity: 0.7, track: "bass" },
    { step: 0, durationSteps: 8, pitch: 60, velocity: 0.5, track: "chords" },
    { step: 16, durationSteps: 8, pitch: 62, velocity: 0.5, track: "chords" },
    { step: 32, durationSteps: 8, pitch: 64, velocity: 0.5, track: "chords" },
    { step: 48, durationSteps: 8, pitch: 65, velocity: 0.5, track: "chords" },
  ],
};

test("serializes a valid format-1 MIDI file with tempo and separate note tracks", () => {
  const bytes = serializeMidiClip(clip);

  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "MThd");
  assert.equal(bytes[8], 0);
  assert.equal(bytes[9], 1);
  assert.equal(bytes[10], 0);
  assert.equal(bytes[11], 4);
  assert.equal(String.fromCharCode(...bytes.slice(14, 18)), "MTrk");

  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const patterns = parseMidiPatterns(buffer);
  const importedNotes = patterns.flatMap((pattern) => pattern.events);
  assert.equal(importedNotes.length, clip.notes.length);
  assert.ok(importedNotes.some((note) => note.semitones < 0));
  assert.ok(importedNotes.every((note) => note.duration >= 1));
});

test("serializes empty melody, bass, or chord tracks as valid MIDI tracks", () => {
  const emptyClip: MidiClip = { bpm: 90, bars: 4, swing: 0.12, notes: [] };
  const bytes = serializeMidiClip(emptyClip);
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), "MThd");
  assert.equal(bytes[11], 4);
});
