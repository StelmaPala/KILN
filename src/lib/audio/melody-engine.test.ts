import assert from "node:assert/strict";
import test from "node:test";
import {
  generateMidiNewMelody,
  generateMidiNewRhythm,
  generateMidiVariation,
  generateProceduralMelody,
  type MelodyEngineOptions,
} from "./melody-engine.ts";

const baseOptions: MelodyEngineOptions = {
  rootMidi: 52,
  rootPc: 4,
  mode: "Minor",
  bars: 8,
  style: "melodic",
  seed: 483729,
  density: 55,
  movement: 34,
  register: "MID",
  contour: "arch",
  timingHumanize: 0.03,
  velocityHumanize: 0.04,
};

test("editor actions respect selected key/scale and preserve dense imported pitch sequences", () => {
  const notes = Array.from({ length: 40 }, (_, i) => ({
    id: `n${i}`,
    track: "melody" as const,
    pitch: 60 + (i % 12),
    step: i * 0.35,
    durationSteps: 0.2,
    velocity: 0.7,
  }));
  const clip = {
    bpm: 120,
    bars: 1,
    swing: 0,
    notes,
    seed: 12,
    key: "D",
    scale: "Minor Pentatonic",
  };
  const rhythm = generateMidiNewRhythm(clip);
  assert.equal(rhythm.notes.length, notes.length);
  assert.deepEqual(
    rhythm.notes.map((n) => n.pitch),
    notes.map((n) => n.pitch),
  );
  const melody = generateMidiNewMelody(clip);
  assert.ok(melody.notes.every((n) => [2, 5, 7, 9, 0].includes(n.pitch % 12)));
  assert.deepEqual(
    melody.notes.map((n) => [n.step, n.durationSteps]),
    notes.map((n) => [n.step, n.durationSteps]),
  );
});

function noteSignature(options: MelodyEngineOptions) {
  return generateProceduralMelody(options).notes.map((note) => ({
    step: note.step,
    pitch: note.pitch,
    durationSteps: note.durationSteps,
    velocity: note.velocity,
  }));
}

test("the same seed produces byte-for-byte identical phrase data", () => {
  assert.deepEqual(noteSignature(baseOptions), noteSignature(baseOptions));
  assert.notDeepEqual(
    noteSignature(baseOptions),
    noteSignature({ ...baseOptions, seed: baseOptions.seed + 1 }),
  );
});

test("candidate quality stays harmonic and mostly scale-bound across keys and styles", () => {
  const scales = {
    Major: [0, 2, 4, 5, 7, 9, 11],
    Minor: [0, 2, 3, 5, 7, 8, 10],
  } as const;
  let totalNotes = 0;
  let chromaticNotes = 0;
  let largeJumps = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const mode = seed % 2 === 0 ? "Major" : "Minor";
    const rootPc = (seed * 3) % 12;
    const result = generateProceduralMelody({
      ...baseOptions,
      seed,
      rootPc,
      rootMidi: 48 + rootPc,
      mode,
      bars: 8,
      style: seed % 3 === 0 ? "dark" : seed % 3 === 1 ? "rnb" : "cinematic",
    });
    const allowed = new Set(scales[mode].map((interval) => (rootPc + interval) % 12));
    totalNotes += result.notes.length;
    chromaticNotes += result.notes.filter(
      (note) => !allowed.has(((note.pitch % 12) + 12) % 12),
    ).length;
    for (let index = 1; index < result.notes.length; index++) {
      if (Math.abs(result.notes[index]!.pitch - result.notes[index - 1]!.pitch) > 12)
        largeJumps += 1;
    }
    assert.ok(result.qualityScore >= 0.55);
  }
  assert.ok(chromaticNotes / totalNotes < 0.04);
  assert.ok(largeJumps / totalNotes < 0.03);
});

test("motif rhythm repeats before the variation bar", () => {
  const notes = generateProceduralMelody(baseOptions).notes;
  const barPattern = (bar: number) =>
    notes
      .filter((note) => Math.floor(note.step / 16) === bar)
      .map((note) => Math.round(note.step) % 16);
  assert.deepEqual(barPattern(0), barPattern(1));
  assert.ok(notes.some((note) => Math.floor(note.step / 16) === 3));
});

test("variation operations preserve their advertised dimension", () => {
  const generated = generateProceduralMelody(baseOptions);
  const clip = {
    bpm: 120,
    bars: baseOptions.bars,
    swing: 0.08,
    notes: generated.notes,
    seed: baseOptions.seed,
    generation: {
      seed: baseOptions.seed,
      style: baseOptions.style,
      key: "E",
      mode: baseOptions.mode,
      density: baseOptions.density,
      movement: baseOptions.movement,
      register: baseOptions.register,
      contour: baseOptions.contour,
    },
  };
  const pitchPattern = clip.notes.map((note) => note.pitch).join(",");
  const rhythmPattern = clip.notes.map((note) => `${note.step}:${note.durationSteps}`).join(",");
  const newRhythm = generateMidiNewRhythm(clip);
  const newMelody = generateMidiNewMelody(clip);
  assert.equal(newRhythm.notes.map((note) => note.pitch).join(","), pitchPattern);
  assert.equal(
    newMelody.notes.map((note) => `${note.step}:${note.durationSteps}`).join(","),
    rhythmPattern,
  );
  assert.equal(generateMidiVariation(clip).notes.length, clip.notes.length);
});
