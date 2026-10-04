import { NOTE_NAMES, SCALE_INTERVALS, snapToScale } from "./dsp.ts";
import { LOOP_STYLES, type LoopStyle } from "./melody-plan.ts";
import type { MidiClip, MidiClipNote, MidiGenerationMetadata } from "./midi-file.ts";
import { scalePitches, snapPitch } from "./midi-editing.ts";

export const MELODY_CONTOURS = [
  "ascending",
  "descending",
  "arch",
  "valley",
  "wave",
  "flat",
  "rise-and-fall",
  "controlled-random",
] as const;
export type MelodyContour = (typeof MELODY_CONTOURS)[number];

export const MELODY_REGISTERS = ["LOW", "MID", "HIGH", "WIDE"] as const;
export type MelodyRegister = (typeof MELODY_REGISTERS)[number];

export type MelodyEngineOptions = {
  rootMidi: number;
  rootPc: number;
  mode: "Major" | "Minor";
  bars: number;
  style: LoopStyle;
  seed: number;
  density?: number;
  movement?: number;
  register?: MelodyRegister;
  contour?: MelodyContour;
  timingHumanize?: number;
  velocityHumanize?: number;
  candidateCount?: number;
};

export type HarmonyChord = {
  bar: number;
  degree: number;
  root: number;
  tones: number[];
};

export type RhythmEvent = {
  step: number;
  durationSteps: number;
  accent: number;
  orderInBar: number;
};

export type GeneratedMelody = {
  notes: MidiClipNote[];
  qualityScore: number;
  progression: HarmonyChord[];
  motif: number[];
  rhythm: RhythmEvent[];
};

export type MelodyVariationOptions = {
  seed?: number;
  pitchVariation?: number;
  rhythmVariation?: number;
  octaveVariation?: number;
  noteVariation?: number;
  densityVariation?: number;
  contourVariation?: number;
};

type PhraseSection = "A" | "APrime" | "B" | "ADouble" | "C";

type StylePreset = {
  density: number;
  movement: number;
  chordTone: number;
  repetition: number;
  syncopation: number;
  chromatic: number;
  register: MelodyRegister;
  contour: MelodyContour;
  swing: number;
  motifLength: number;
  gate: number;
  voice: MidiClipNote["voice"];
  rhythmTemplate: string;
  includeSeventh: boolean;
  phrase: "AABA" | "ABAC";
  progressionMajor: readonly number[];
  progressionMinor: readonly number[];
};

export const STYLE_PRESETS: Record<string, StylePreset> = {
  melodic: {
    density: 55,
    movement: 34,
    chordTone: 0.8,
    repetition: 0.82,
    syncopation: 20,
    chromatic: 0.015,
    register: "MID",
    contour: "arch",
    swing: 8,
    motifLength: 4,
    gate: 0.9,
    voice: "lead",
    rhythmTemplate: "melodic",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  dark: {
    density: 42,
    movement: 42,
    chordTone: 0.84,
    repetition: 0.78,
    syncopation: 34,
    chromatic: 0.035,
    register: "MID",
    contour: "descending",
    swing: 11,
    motifLength: 3,
    gate: 0.82,
    voice: "pluck",
    rhythmTemplate: "dark",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 2, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  sad: {
    density: 38,
    movement: 28,
    chordTone: 0.88,
    repetition: 0.75,
    syncopation: 15,
    chromatic: 0.02,
    register: "MID",
    contour: "valley",
    swing: 5,
    motifLength: 4,
    gate: 1.08,
    voice: "lead",
    rhythmTemplate: "sad",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 3, 4, 0],
    progressionMinor: [0, 5, 3, 6],
  },
  arp: {
    density: 74,
    movement: 62,
    chordTone: 0.97,
    repetition: 0.88,
    syncopation: 18,
    chromatic: 0,
    register: "HIGH",
    contour: "wave",
    swing: 4,
    motifLength: 4,
    gate: 0.72,
    voice: "pluck",
    rhythmTemplate: "arp",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  melody: {
    density: 57,
    movement: 36,
    chordTone: 0.79,
    repetition: 0.8,
    syncopation: 22,
    chromatic: 0.01,
    register: "MID",
    contour: "rise-and-fall",
    swing: 5,
    motifLength: 4,
    gate: 0.92,
    voice: "lead",
    rhythmTemplate: "melodic",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  bells: {
    density: 32,
    movement: 46,
    chordTone: 0.9,
    repetition: 0.76,
    syncopation: 18,
    chromatic: 0.012,
    register: "HIGH",
    contour: "arch",
    swing: 0,
    motifLength: 3,
    gate: 1.18,
    voice: "bells",
    rhythmTemplate: "bells",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  trap: {
    density: 39,
    movement: 48,
    chordTone: 0.84,
    repetition: 0.9,
    syncopation: 52,
    chromatic: 0.02,
    register: "MID",
    contour: "wave",
    swing: 14,
    motifLength: 3,
    gate: 0.74,
    voice: "pluck",
    rhythmTemplate: "trap",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 2, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  rnb: {
    density: 47,
    movement: 26,
    chordTone: 0.94,
    repetition: 0.72,
    syncopation: 30,
    chromatic: 0.04,
    register: "MID",
    contour: "arch",
    swing: 10,
    motifLength: 4,
    gate: 1.18,
    voice: "lead",
    rhythmTemplate: "rnb",
    includeSeventh: true,
    phrase: "ABAC",
    progressionMajor: [0, 3, 4, 0],
    progressionMinor: [0, 5, 3, 6],
  },
  ambient: {
    density: 26,
    movement: 22,
    chordTone: 0.91,
    repetition: 0.7,
    syncopation: 8,
    chromatic: 0.01,
    register: "WIDE",
    contour: "ascending",
    swing: 0,
    motifLength: 3,
    gate: 1.38,
    voice: "bells",
    rhythmTemplate: "ambient",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 3, 4, 5],
    progressionMinor: [0, 5, 3, 6],
  },
  cinematic: {
    density: 34,
    movement: 51,
    chordTone: 0.88,
    repetition: 0.66,
    syncopation: 12,
    chromatic: 0.028,
    register: "WIDE",
    contour: "rise-and-fall",
    swing: 0,
    motifLength: 5,
    gate: 1.02,
    voice: "lead",
    rhythmTemplate: "cinematic",
    includeSeventh: true,
    phrase: "ABAC",
    progressionMajor: [0, 3, 4, 0],
    progressionMinor: [0, 5, 2, 6],
  },
  game: {
    density: 68,
    movement: 58,
    chordTone: 0.83,
    repetition: 0.86,
    syncopation: 26,
    chromatic: 0.01,
    register: "HIGH",
    contour: "wave",
    swing: 0,
    motifLength: 4,
    gate: 0.78,
    voice: "bells",
    rhythmTemplate: "game",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  experimental: {
    density: 52,
    movement: 72,
    chordTone: 0.66,
    repetition: 0.54,
    syncopation: 68,
    chromatic: 0.075,
    register: "WIDE",
    contour: "controlled-random",
    swing: 17,
    motifLength: 5,
    gate: 0.84,
    voice: "pluck",
    rhythmTemplate: "experimental",
    includeSeventh: true,
    phrase: "ABAC",
    progressionMajor: [0, 2, 5, 3],
    progressionMinor: [0, 5, 3, 6],
  },
  pop: {
    density: 62,
    movement: 32,
    chordTone: 0.82,
    repetition: 0.9,
    syncopation: 16,
    chromatic: 0.008,
    register: "MID",
    contour: "arch",
    swing: 0,
    motifLength: 4,
    gate: 0.96,
    voice: "lead",
    rhythmTemplate: "pop",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  hiphop: {
    density: 42,
    movement: 38,
    chordTone: 0.84,
    repetition: 0.88,
    syncopation: 42,
    chromatic: 0.02,
    register: "LOW",
    contour: "flat",
    swing: 15,
    motifLength: 3,
    gate: 0.82,
    voice: "pluck",
    rhythmTemplate: "hiphop",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 2, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  reggaeton: {
    density: 54,
    movement: 43,
    chordTone: 0.81,
    repetition: 0.88,
    syncopation: 58,
    chromatic: 0.012,
    register: "MID",
    contour: "wave",
    swing: 0,
    motifLength: 4,
    gate: 0.78,
    voice: "pluck",
    rhythmTemplate: "reggaeton",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  drill: {
    density: 36,
    movement: 55,
    chordTone: 0.86,
    repetition: 0.91,
    syncopation: 64,
    chromatic: 0.028,
    register: "LOW",
    contour: "descending",
    swing: 16,
    motifLength: 3,
    gate: 0.7,
    voice: "pluck",
    rhythmTemplate: "drill",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 2, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  afrobeats: {
    density: 58,
    movement: 45,
    chordTone: 0.82,
    repetition: 0.87,
    syncopation: 56,
    chromatic: 0.008,
    register: "MID",
    contour: "wave",
    swing: 4,
    motifLength: 4,
    gate: 0.84,
    voice: "lead",
    rhythmTemplate: "afrobeats",
    includeSeventh: false,
    phrase: "ABAC",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  house: {
    density: 50,
    movement: 36,
    chordTone: 0.94,
    repetition: 0.95,
    syncopation: 12,
    chromatic: 0,
    register: "MID",
    contour: "flat",
    swing: 0,
    motifLength: 4,
    gate: 0.76,
    voice: "pluck",
    rhythmTemplate: "house",
    includeSeventh: false,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
  lofi: {
    density: 35,
    movement: 25,
    chordTone: 0.91,
    repetition: 0.8,
    syncopation: 26,
    chromatic: 0.025,
    register: "LOW",
    contour: "valley",
    swing: 18,
    motifLength: 4,
    gate: 1.08,
    voice: "pluck",
    rhythmTemplate: "lofi",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 3, 4, 0],
    progressionMinor: [0, 5, 3, 6],
  },
  synthwave: {
    density: 45,
    movement: 48,
    chordTone: 0.89,
    repetition: 0.9,
    syncopation: 18,
    chromatic: 0.01,
    register: "HIGH",
    contour: "ascending",
    swing: 0,
    motifLength: 4,
    gate: 1.12,
    voice: "bells",
    rhythmTemplate: "synthwave",
    includeSeventh: true,
    phrase: "AABA",
    progressionMajor: [0, 4, 5, 3],
    progressionMinor: [0, 5, 2, 6],
  },
};

const RHYTHM_TEMPLATES: Record<string, readonly number[]> = {
  melodic: [0, 2, 4, 6, 8, 10, 12, 14],
  dark: [0, 3, 6, 10, 14],
  sad: [0, 4, 7, 10, 12],
  arp: [0, 2, 4, 6, 8, 10, 12, 14],
  bells: [0, 4, 8, 12],
  trap: [0, 3, 6, 10, 14],
  rnb: [0, 3, 6, 8, 11, 14],
  ambient: [0, 6, 12],
  cinematic: [0, 4, 8, 12],
  game: [0, 2, 5, 7, 10, 12, 14],
  experimental: [0, 1, 5, 7, 10, 13, 15],
  pop: [0, 2, 4, 6, 8, 10, 12, 14],
  hiphop: [0, 4, 7, 10, 12, 15],
  reggaeton: [0, 2, 5, 8, 10, 13],
  drill: [0, 3, 6, 7, 10, 13, 15],
  afrobeats: [0, 2, 5, 7, 8, 10, 13, 15],
  house: [0, 4, 8, 12],
  lofi: [0, 3, 8, 11],
  synthwave: [0, 4, 6, 8, 12, 14],
};

const MOTIF_TEMPLATES: readonly number[][] = [
  [0, 1, 2, 1, 0],
  [0, 2, 4, 2, 1],
  [0, 0, 2, 1, 0],
  [0, 2, 1, 3, 2],
  [0, 3, 2, 1, 0],
  [0, -1, 1, 2, 0],
  [0, 2, 4, 5, 3],
];

type ResolvedStyle = StylePreset & {
  density: number;
  movement: number;
  chordTone: number;
  repetition: number;
  syncopation: number;
  chromatic: number;
  register: MelodyRegister;
  contour: MelodyContour;
  timingHumanize: number;
  velocityHumanize: number;
};

type RegisterRange = { min: number; max: number };

type CandidateVariant = {
  motifShift: number;
  bShift: number;
  reverseB: boolean;
  cadenceShift: number;
};

type ScoredPitch = { pitch: number; score: number };

type MelodyCandidate = {
  notes: MidiClipNote[];
  score: number;
  motif: number[];
  rhythm: RhythmEvent[];
};

/** Small deterministic PRNG. It never touches Math.random, so a seed fully
 * describes a generated MIDI result. */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = normalizeSeed(seed);
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let value = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  float(min = 0, max = 1): number {
    return min + this.next() * (max - min);
  }

  int(min: number, max: number): number {
    return Math.floor(this.float(min, max + 1));
  }

  chance(probability: number): boolean {
    return this.next() < clamp01(probability);
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(0, Math.max(0, items.length - 1))]!;
  }
}

export function normalizeSeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const normalized = Math.trunc(value) >>> 0;
  return normalized === 0 ? 1 : normalized;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2_147_483_646) + 1;
}

function mixSeed(seed: number, salt: number): number {
  let value = normalizeSeed(seed) ^ normalizeSeed(salt);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return normalizeSeed(value ^ (value >>> 16));
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveStyle(options: MelodyEngineOptions): ResolvedStyle {
  const preset = STYLE_PRESETS[options.style] ?? STYLE_PRESETS.melodic!;
  return {
    ...preset,
    density: clamp(options.density ?? preset.density, 0, 100),
    movement: clamp(options.movement ?? preset.movement, 0, 100),
    chordTone: clamp(preset.chordTone, 0, 1),
    repetition: clamp(preset.repetition, 0, 1),
    syncopation: clamp(preset.syncopation, 0, 100),
    chromatic: clamp(preset.chromatic, 0, 0.2),
    register: options.register ?? preset.register,
    contour: options.contour ?? preset.contour,
    timingHumanize: clamp(options.timingHumanize ?? 0.025, 0, 0.2),
    velocityHumanize: clamp(options.velocityHumanize ?? 0.035, 0, 0.2),
  };
}

function scaleDegreeMidi(
  rootMidi: number,
  intervals: readonly number[],
  degree: number,
  octave = 0,
): number {
  const fullDegree = degree + octave * intervals.length;
  const octaveOffset = Math.floor(fullDegree / intervals.length);
  const normalizedDegree = ((fullDegree % intervals.length) + intervals.length) % intervals.length;
  return rootMidi + octaveOffset * 12 + (intervals[normalizedDegree] ?? 0);
}

function registerRange(rootMidi: number, register: MelodyRegister): RegisterRange {
  const raw = {
    LOW: { min: rootMidi - 2, max: rootMidi + 24 },
    MID: { min: rootMidi + 7, max: rootMidi + 32 },
    HIGH: { min: rootMidi + 14, max: rootMidi + 41 },
    WIDE: { min: rootMidi - 2, max: rootMidi + 43 },
  }[register];
  return { min: clamp(raw.min, 36, 84), max: clamp(raw.max, 55, 100) };
}

function fitToRange(pitch: number, range: RegisterRange): number {
  let current = pitch;
  while (current < range.min) current += 12;
  while (current > range.max) current -= 12;
  if (current < range.min) return range.min;
  if (current > range.max) return range.max;
  return current;
}

function chooseProgression(
  style: ResolvedStyle,
  mode: "Major" | "Minor",
  bars: number,
  rng: SeededRandom,
): HarmonyChord[] {
  const template = mode === "Minor" ? style.progressionMinor : style.progressionMajor;
  const intervals = SCALE_INTERVALS[mode]!;
  const rootMidi = 48;
  const includeSeventh = style.includeSeventh;
  const variation = rng.chance(style.repetition < 0.7 ? 0.3 : 0.1);
  const degrees = variation
    ? template.map((degree, index) => degree + (index === 2 ? (mode === "Minor" ? 1 : -1) : 0))
    : [...template];

  return Array.from({ length: bars }, (_, bar) => {
    const degree = degrees[bar % degrees.length] ?? 0;
    const chordDegrees = includeSeventh
      ? [degree, degree + 2, degree + 4, degree + 6]
      : [degree, degree + 2, degree + 4];
    return {
      bar,
      degree,
      root: scaleDegreeMidi(rootMidi, intervals, degree, 1),
      tones: chordDegrees.map((toneDegree) => scaleDegreeMidi(rootMidi, intervals, toneDegree, 1)),
    };
  });
}

function harmonyForOptions(options: MelodyEngineOptions, style: ResolvedStyle): HarmonyChord[] {
  const progression = chooseProgression(
    style,
    options.mode,
    options.bars,
    new SeededRandom(mixSeed(options.seed, 0x1a2b3c)),
  );
  const intervals = SCALE_INTERVALS[options.mode]!;
  return progression.map((chord) => ({
    ...chord,
    root: scaleDegreeMidi(options.rootMidi, intervals, chord.degree, 1),
    tones: (style.includeSeventh ? [0, 2, 4, 6] : [0, 2, 4]).map((offset) =>
      scaleDegreeMidi(options.rootMidi, intervals, chord.degree + offset, 1),
    ),
  }));
}

function hydratedCell(
  positions: readonly number[],
  density: number,
  rng: SeededRandom,
): Array<{ offset: number; durationSteps: number }> {
  const sorted = [...new Set(positions.map((position) => clamp(Math.round(position), 0, 15)))].sort(
    (a, b) => a - b,
  );
  return sorted.map((offset, index) => {
    const next = sorted[index + 1] ?? 16;
    const gap = Math.max(1, next - offset);
    const longChance = (1 - density / 100) * 0.66 + 0.08;
    let duration =
      gap <= 1 ? 1 : rng.chance(longChance) ? rng.pick([2, 3, 4, 6]) : rng.pick([1, 1, 2]);
    duration = Math.min(duration, Math.max(1, gap - (next < 16 ? 0.12 : 0)));
    if (next === 16 && rng.chance((1 - density / 100) * 0.32)) {
      duration = Math.min(8, Math.max(duration, rng.pick([3, 4, 6])));
    }
    return { offset, durationSteps: Math.max(0.75, duration) };
  });
}

function buildBarCell(
  style: ResolvedStyle,
  rng: SeededRandom,
): Array<{ offset: number; durationSteps: number }> {
  const template = RHYTHM_TEMPLATES[style.rhythmTemplate] ?? RHYTHM_TEMPLATES.melodic!;
  const targetCount = clamp(Math.round(2 + style.density * 0.105), 2, 13);
  const positions = new Set<number>();
  for (const position of template) {
    const beat = position % 4 === 0;
    const syncopated = position % 2 === 1;
    const chance =
      0.42 +
      style.density / 170 +
      (beat ? 0.18 : 0) +
      (syncopated ? style.syncopation / 260 : 0) -
      (style.density < 35 && syncopated ? 0.12 : 0);
    if (rng.chance(chance)) positions.add(position);
  }
  if (rng.chance(0.72 + style.density / 500)) positions.add(0);

  const extras = Array.from({ length: 16 }, (_, index) => index).sort((a, b) => {
    const aScore = (a % 4 === 0 ? 4 : a % 2 === 0 ? 2 : 1) + rng.float(0, 1.5);
    const bScore = (b % 4 === 0 ? 4 : b % 2 === 0 ? 2 : 1) + rng.float(0, 1.5);
    return bScore - aScore;
  });
  for (const position of extras) {
    if (positions.size >= targetCount) break;
    if (rng.chance(position % 2 === 1 ? style.syncopation / 100 : 0.68)) positions.add(position);
  }
  while (positions.size > targetCount) {
    const removable = [...positions].filter((position) => position !== 0);
    if (removable.length === 0) break;
    positions.delete(rng.pick(removable));
  }
  if (positions.size < 2) positions.add(8);
  return hydratedCell([...positions], style.density, rng);
}

function mutateCell(
  base: readonly { offset: number; durationSteps: number }[],
  style: ResolvedStyle,
  rng: SeededRandom,
): Array<{ offset: number; durationSteps: number }> {
  const positions = new Set(base.map((event) => event.offset));
  const weak = [...positions].filter((position) => position % 4 !== 0);
  if (weak.length > 1 && rng.chance(0.2 + (100 - style.density) / 350)) {
    positions.delete(rng.pick(weak));
  }
  if (rng.chance(0.18 + style.syncopation / 180)) {
    const candidates = [1, 3, 5, 7, 9, 11, 13, 15].filter((position) => !positions.has(position));
    if (candidates.length > 0) positions.add(rng.pick(candidates));
  }
  if (rng.chance(0.14 + style.movement / 500) && positions.size > 1) {
    const moveable = [...positions].filter((position) => position > 0 && position < 15);
    if (moveable.length > 0) {
      const current = rng.pick(moveable);
      positions.delete(current);
      positions.add(clamp(current + rng.pick([-1, 1]), 0, 15));
    }
  }
  return hydratedCell([...positions], style.density, rng);
}

export function generateRhythmPattern(
  options: MelodyEngineOptions,
  seed = options.seed,
): RhythmEvent[] {
  const style = resolveStyle(options);
  const rng = new SeededRandom(mixSeed(seed, 0x7341));
  const base = buildBarCell(style, rng);
  const variation = mutateCell(base, style, rng);
  const events: RhythmEvent[] = [];

  for (let bar = 0; bar < options.bars; bar++) {
    const phraseBar = bar % 4;
    const phraseNumber = Math.floor(bar / 4);
    let cell: Array<{ offset: number; durationSteps: number }>;
    if (phraseBar === 0) cell = [...base];
    else if (phraseBar === 1) cell = base.map((event) => ({ ...event }));
    else if (phraseBar === 2) cell = [...variation];
    else {
      const source = phraseNumber > 0 && rng.chance(0.26) ? mutateCell(base, style, rng) : base;
      cell = source.filter((event) => event.offset <= 12 || rng.chance(0.14));
      if (!cell.some((event) => event.offset === 12 || event.offset === 14)) {
        cell.push({ offset: rng.chance(0.5) ? 12 : 14, durationSteps: style.density < 45 ? 4 : 2 });
      }
    }

    cell.sort((a, b) => a.offset - b.offset);
    cell.forEach((event, orderInBar) => {
      const step = bar * 16 + event.offset;
      if (step >= options.bars * 16) return;
      const strong = event.offset % 4 === 0;
      const phraseEnd = phraseBar === 3 && orderInBar === cell.length - 1;
      events.push({
        step,
        durationSteps: event.durationSteps,
        accent: (strong ? 0.25 : event.offset % 2 === 0 ? 0.08 : 0) + (phraseEnd ? 0.22 : 0),
        orderInBar,
      });
    });
  }
  return events;
}

function createMotif(style: ResolvedStyle, rng: SeededRandom): number[] {
  const template = [...rng.pick(MOTIF_TEMPLATES)];
  const length = clamp(Math.round(style.motifLength + rng.int(-1, 1)), 2, 5);
  const motif = template.slice(0, length);
  while (motif.length < length) motif.push(motif[motif.length - 1] ?? 0);
  if (rng.chance(style.movement / 260)) {
    const index = rng.int(1, motif.length - 1);
    motif[index] = clamp((motif[index] ?? 0) + rng.pick([-1, 1]), -3, 5);
  }
  if (motif.length > 2 && rng.chance(0.68)) motif[motif.length - 1] = rng.pick([0, -1, 1]);
  return motif;
}

function phraseSections(style: ResolvedStyle, bar: number): PhraseSection {
  const position = bar % 4;
  if (style.phrase === "ABAC") return (["A", "B", "A", "C"] as const)[position] ?? "A";
  return (["A", "APrime", "B", "ADouble"] as const)[position] ?? "A";
}

function makeCandidateVariant(
  style: ResolvedStyle,
  motifLength: number,
  rng: SeededRandom,
): CandidateVariant {
  return {
    motifShift: rng.chance(0.24) ? rng.int(0, Math.max(0, motifLength - 1)) : 0,
    bShift: rng.pick([-1, 0, 0, 1]),
    reverseB: rng.chance(style.repetition < 0.75 ? 0.32 : 0.16),
    cadenceShift: rng.pick([-1, 0, 0, 1]),
  };
}

function motifOffset(
  motif: readonly number[],
  event: RhythmEvent,
  section: PhraseSection,
  variant: CandidateVariant,
  isPhraseResolution: boolean,
): number {
  let index = (event.orderInBar + variant.motifShift) % motif.length;
  if (section === "B" && variant.reverseB) index = motif.length - 1 - index;
  let value = motif[index] ?? 0;
  if (section === "B") value += variant.bShift;
  if (section === "C") value += event.orderInBar % 2 === 0 ? 1 : -1;
  if (section === "ADouble" && isPhraseResolution) value += variant.cadenceShift;
  return value;
}

function contourTarget(contour: MelodyContour, position: number, rng: SeededRandom): number {
  const x = clamp01(position);
  switch (contour) {
    case "ascending":
      return x;
    case "descending":
      return 1 - x;
    case "arch":
      return 1 - Math.abs(x * 2 - 1);
    case "valley":
      return Math.abs(x * 2 - 1);
    case "wave":
      return 0.5 + Math.sin(x * Math.PI * 2) * 0.25;
    case "flat":
      return 0.5 + (x - 0.5) * 0.08;
    case "rise-and-fall":
      return x < 0.62 ? x / 0.62 : 1 - (x - 0.62) / 0.38;
    case "controlled-random":
      return clamp01(0.5 + Math.sin(x * Math.PI * 3 + rng.float(-0.25, 0.25)) * 0.28);
  }
}

function chordToneIndex(pitch: number, chord: HarmonyChord): number {
  const pitchClass = ((Math.round(pitch) % 12) + 12) % 12;
  return chord.tones.findIndex((tone) => ((tone % 12) + 12) % 12 === pitchClass);
}

function isScalePitch(pitch: number, rootPc: number, intervals: readonly number[]): boolean {
  const pitchClass = ((Math.round(pitch) % 12) + 12) % 12;
  return intervals.some((interval) => (rootPc + interval) % 12 === pitchClass);
}

function markovScore(
  previousPrevious: number | null,
  previous: number | null,
  pitch: number,
): number {
  if (previous == null || previousPrevious == null) return 0;
  const lastInterval = previous - previousPrevious;
  const nextInterval = pitch - previous;
  const lastDirection = Math.sign(lastInterval);
  const nextDirection = Math.sign(nextInterval);
  let score = Math.abs(nextInterval) <= 2 ? 0.25 : 0;
  if (lastDirection !== 0 && nextDirection === -lastDirection && Math.abs(lastInterval) >= 5)
    score += 1.05;
  if (
    lastDirection !== 0 &&
    nextDirection === lastDirection &&
    Math.abs(lastInterval) >= 5 &&
    Math.abs(nextInterval) >= 5
  )
    score -= 1.3;
  if (lastDirection === 0 && nextDirection === 0) score += 0.45;
  if (Math.abs(lastInterval) <= 2 && Math.abs(nextInterval) <= 2) score += 0.3;
  return score;
}

function scorePitch(
  pitch: number,
  previous: number | null,
  previousPrevious: number | null,
  target: number,
  chord: HarmonyChord,
  event: RhythmEvent,
  isStrong: boolean,
  isResolution: boolean,
  nextIsResolution: boolean,
  options: MelodyEngineOptions,
  style: ResolvedStyle,
  range: RegisterRange,
  intervals: readonly number[],
): number {
  const scale = isScalePitch(pitch, options.rootPc, intervals);
  const tone = chordToneIndex(pitch, chord);
  let score = 0;
  if (tone >= 0) {
    const roleWeight = tone === 0 ? 1.15 : tone === 1 ? 1.03 : tone === 2 ? 0.98 : 0.82;
    score += roleWeight * style.chordTone * (isStrong ? 4.1 : 2.25);
  } else if (scale) {
    score += isStrong ? 0.72 : 1.16;
    if (event.orderInBar > 0) score += 0.12;
  } else {
    score -= isStrong ? 4.4 : 2.35 - style.chromatic * 5;
  }

  score += Math.max(-1.9, 1.85 - Math.abs(pitch - target) * 0.22);
  const contourPosition = (event.step + 0.5) / Math.max(1, options.bars * 16);
  const desiredContour = contourTarget(
    style.contour,
    contourPosition,
    new SeededRandom(mixSeed(options.seed, event.step + 91)),
  );
  const actualContour = (pitch - range.min) / Math.max(1, range.max - range.min);
  score += 1.32 - Math.abs(actualContour - desiredContour) * 2.25;

  if (previous != null) {
    const distance = Math.abs(pitch - previous);
    if (distance === 0) score += style.repetition * (isStrong ? 0.22 : 1.28);
    else if (distance <= 2) score += 1.55 - style.movement * 0.007;
    else if (distance <= 4) score += 1.35;
    else if (distance <= 7) score += 0.62 + style.movement * 0.007;
    else if (distance <= 10) score -= 0.48 - style.movement * 0.003;
    else score -= 2.15 - style.movement * 0.009;
    if (distance > range.max - range.min - 3) score -= 2;
  }
  score += markovScore(previousPrevious, previous, pitch) * (0.72 + style.repetition * 0.35);
  if (pitch < range.min || pitch > range.max) score -= 4;

  if (isResolution) {
    if (tone === 0) score += 5.5;
    else if (tone === 2) score += 4.7;
    else if (tone === 1) score += 4.35;
    else if (tone >= 0) score += 2.2;
    score += 0.35;
  }
  if (nextIsResolution && previous != null) {
    const nextChordRoot = chord.tones[0] ?? chord.root;
    if (Math.abs(pitch - nextChordRoot) === 1) score += 1.45;
    if (pitch === previous) score -= 0.15;
  }
  if (event.accent > 0.2 && tone >= 0) score += 0.5;
  return score;
}

function weightedPitchChoice(
  items: readonly ScoredPitch[],
  rng: SeededRandom,
  temperature: number,
): number {
  if (items.length === 0) return 60;
  const sorted = [...items].sort((a, b) => b.score - a.score).slice(0, 12);
  const maxScore = sorted[0]?.score ?? 0;
  const weights = sorted.map((item) =>
    Math.exp((item.score - maxScore) / Math.max(0.08, temperature)),
  );
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = rng.float(0, total);
  for (let index = 0; index < sorted.length; index++) {
    cursor -= weights[index] ?? 0;
    if (cursor <= 0) return sorted[index]!.pitch;
  }
  return sorted[0]!.pitch;
}

function assignPitches(
  options: MelodyEngineOptions,
  style: ResolvedStyle,
  harmony: readonly HarmonyChord[],
  rhythm: readonly RhythmEvent[],
  motif: readonly number[],
  rng: SeededRandom,
): MidiClipNote[] {
  const intervals = SCALE_INTERVALS[options.mode]!;
  const range = registerRange(options.rootMidi, style.register);
  const scalePitches: number[] = [];
  for (let pitch = range.min - 12; pitch <= range.max + 12; pitch++) {
    if (isScalePitch(pitch, options.rootPc, intervals)) scalePitches.push(pitch);
  }
  const variant = makeCandidateVariant(style, motif.length, rng);
  const notes: MidiClipNote[] = [];
  let previous: number | null = null;
  let previousPrevious: number | null = null;
  let previousStep = -1;

  for (let index = 0; index < rhythm.length; index++) {
    const event = rhythm[index]!;
    const bar = Math.floor(event.step / 16);
    const chord = harmony[bar % harmony.length] ?? harmony[0]!;
    const section = phraseSections(style, bar);
    const isPhraseResolution = bar % 4 === 3 && event.orderInBar >= 2;
    const isFinal = index === rhythm.length - 1;
    const isResolution = isFinal || (bar === options.bars - 1 && isPhraseResolution);
    const nextEvent = rhythm[index + 1];
    const nextIsResolution = Boolean(
      nextEvent && Math.floor(nextEvent.step / 16) % 4 === 3 && nextEvent.orderInBar >= 2,
    );
    const degreeOffset = motifOffset(motif, event, section, variant, isResolution);
    const target = fitToRange(
      scaleDegreeMidi(
        options.rootMidi,
        intervals,
        chord.degree + degreeOffset,
        style.register === "LOW" ? 0 : 1,
      ),
      range,
    );
    const candidatePitches = new Set<number>(
      scalePitches.filter((pitch) => pitch >= range.min && pitch <= range.max),
    );
    if (!isStrongEvent(event) && style.chromatic > 0) {
      candidatePitches.add(target - 1);
      candidatePitches.add(target + 1);
    }
    if (previous != null) {
      candidatePitches.add(previous);
      candidatePitches.add(previous - 1);
      candidatePitches.add(previous + 1);
    }

    const scored = [...candidatePitches].map((pitch) => ({
      pitch,
      score: scorePitch(
        pitch,
        previous,
        previousPrevious,
        target,
        chord,
        event,
        isStrongEvent(event),
        isResolution,
        nextIsResolution,
        options,
        style,
        range,
        intervals,
      ),
    }));
    const pitch = weightedPitchChoice(scored, rng, 0.3 + style.movement * 0.004);
    const timingOffset = style.timingHumanize * rng.float(-1, 1);
    const step = clamp(
      Math.max(previousStep + 0.05, event.step + timingOffset),
      0,
      options.bars * 16 - 0.5,
    );
    const nextStep = nextEvent ? Math.max(step + 0.1, nextEvent.step) : options.bars * 16;
    const duration = Math.max(
      0.5,
      Math.min(event.durationSteps * style.gate, nextStep - step - 0.06),
    );
    const strong = isStrongEvent(event);
    let velocity = 0.53 + event.accent + (strong ? 0.1 : 0) + (event.orderInBar === 0 ? 0.06 : 0);
    if (isResolution) velocity += 0.04;
    velocity += rng.float(-style.velocityHumanize, style.velocityHumanize);
    notes.push({
      step,
      durationSteps: duration,
      pitch,
      velocity: clamp(velocity, 0.28, 1),
      track: "melody",
      voice: style.voice,
    });
    previousPrevious = previous;
    previous = pitch;
    previousStep = step;
  }
  return notes;
}

function isStrongEvent(event: RhythmEvent): boolean {
  return event.step % 4 === 0 || event.accent >= 0.2;
}

function similarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const max = Math.max(a.length, b.length);
  let matches = 0;
  for (let index = 0; index < max; index++) {
    if (a[index] === b[index]) matches += 1;
  }
  return matches / max;
}

function notePattern(notes: readonly MidiClipNote[], bar: number): number[] {
  return notes
    .filter((note) => Math.floor(note.step / 16) === bar)
    .map((note) => Math.round(note.step) % 16);
}

function relativePitchPattern(notes: readonly MidiClipNote[], bar: number): number[] {
  const values = notes
    .filter((note) => Math.floor(note.step / 16) === bar)
    .sort((a, b) => a.step - b.step)
    .map((note) => note.pitch);
  const first = values[0];
  return first == null ? [] : values.map((value) => value - first);
}

function scoreCandidate(
  notes: readonly MidiClipNote[],
  rhythm: readonly RhythmEvent[],
  options: MelodyEngineOptions,
  style: ResolvedStyle,
  harmony: readonly HarmonyChord[],
): number {
  const intervals = SCALE_INTERVALS[options.mode]!;
  const range = registerRange(options.rootMidi, style.register);
  if (notes.length === 0) return 0;
  let scaleScore = 0;
  let chordScore = 0;
  let jumpScore = 0;
  let jumps = 0;
  for (let index = 0; index < notes.length; index++) {
    const note = notes[index]!;
    const chord = harmony[Math.floor(note.step / 16) % harmony.length] ?? harmony[0]!;
    const strong = note.step % 4 < 0.2;
    if (isScalePitch(note.pitch, options.rootPc, intervals)) scaleScore += 1;
    if (chordToneIndex(note.pitch, chord) >= 0) chordScore += strong ? 1.3 : 0.7;
    const previous = notes[index - 1];
    if (previous) {
      jumps += 1;
      const distance = Math.abs(note.pitch - previous.pitch);
      jumpScore += distance <= 4 ? 1 : distance <= 7 ? 0.72 : distance <= 10 ? 0.28 : -0.6;
    }
  }
  const bars = Array.from({ length: options.bars }, (_, bar) => bar);
  const rhythmicRepeats = bars
    .slice(1)
    .map((bar) => similarity(notePattern(notes, 0), notePattern(notes, bar)));
  const melodicRepeats = bars
    .slice(1)
    .map((bar) => similarity(relativePitchPattern(notes, 0), relativePitchPattern(notes, bar)));
  const repeatScore =
    rhythmicRepeats.length > 0
      ? rhythmicRepeats.reduce((sum, value) => sum + value, 0) / rhythmicRepeats.length
      : 0.5;
  const variationScore =
    melodicRepeats.length > 0
      ? 1 - Math.abs((melodicRepeats[2] ?? melodicRepeats[0] ?? 0.5) - 0.72)
      : 0.5;
  const densityTarget = clamp(2 + style.density * 0.105, 2, 13) * options.bars;
  const densityScore =
    1 - Math.min(1, Math.abs(notes.length - densityTarget) / Math.max(4, densityTarget));
  const final = notes[notes.length - 1]!;
  const finalChord = harmony[(options.bars - 1) % harmony.length] ?? harmony[0]!;
  const finalTone = chordToneIndex(final.pitch, finalChord);
  const resolutionScore = finalTone === 0 ? 1 : finalTone === 1 || finalTone === 2 ? 0.84 : 0.25;
  const span =
    Math.max(...notes.map((note) => note.pitch)) - Math.min(...notes.map((note) => note.pitch));
  const registerScore =
    notes.filter((note) => note.pitch >= range.min && note.pitch <= range.max).length /
    notes.length;
  const contourScore = contourCoherence(notes, style.contour);
  const rhythmConsistency = rhythmicRepeats.length > 0 ? repeatScore : 0.5;
  const harmonicScore =
    (scaleScore / notes.length) * 0.62 +
    Math.min(1, chordScore / Math.max(1, notes.length * 1.1)) * 0.38;
  const jumpQuality = jumps > 0 ? clamp01(jumpScore / jumps) : 0.5;
  const spanScore = span <= range.max - range.min ? 1 : 0.6;
  return clamp01(
    harmonicScore * 0.25 +
      jumpQuality * 0.14 +
      repeatScore * 0.14 +
      clamp01(variationScore) * 0.12 +
      rhythmConsistency * 0.1 +
      resolutionScore * 0.11 +
      densityScore * 0.06 +
      contourScore * 0.05 +
      registerScore * 0.03 +
      spanScore * 0.05,
  );
}

function contourCoherence(notes: readonly MidiClipNote[], contour: MelodyContour): number {
  if (notes.length < 2) return 0.5;
  let score = 0;
  for (let index = 0; index < notes.length; index++) {
    const note = notes[index]!;
    const next = notes[index + 1];
    if (!next) break;
    const x = note.step / Math.max(1, notes[notes.length - 1]!.step);
    const expected = contourTarget(contour, x, new SeededRandom(index + 77));
    const expectedNext = contourTarget(
      contour,
      Math.min(1, x + 0.08),
      new SeededRandom(index + 113),
    );
    const desiredDirection = Math.sign(expectedNext - expected);
    const actualDirection = Math.sign(next.pitch - note.pitch);
    score += desiredDirection === 0 || actualDirection === desiredDirection ? 1 : 0.35;
  }
  return score / Math.max(1, notes.length - 1);
}

function selectCandidate(
  candidates: readonly MelodyCandidate[],
  rng: SeededRandom,
): MelodyCandidate {
  const ranked = [...candidates].sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, Math.min(6, ranked.length));
  const best = top[0]?.score ?? 0;
  const weights = top.map((candidate) => Math.exp((candidate.score - best) / 0.07));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = rng.float(0, total);
  for (let index = 0; index < top.length; index++) {
    cursor -= weights[index] ?? 0;
    if (cursor <= 0) return top[index]!;
  }
  return ranked[0]!;
}

export function generateProceduralMelody(options: MelodyEngineOptions): GeneratedMelody {
  const normalizedOptions: MelodyEngineOptions = {
    ...options,
    rootMidi: Math.round(options.rootMidi),
    rootPc: ((Math.round(options.rootPc) % 12) + 12) % 12,
    bars: Math.max(1, Math.round(options.bars)),
    seed: normalizeSeed(options.seed),
  };
  const style = resolveStyle(normalizedOptions);
  const harmony = harmonyForOptions(normalizedOptions, style);
  const candidates: MelodyCandidate[] = [];
  const count = clamp(Math.round(normalizedOptions.candidateCount ?? 24), 8, 50);
  for (let candidateIndex = 0; candidateIndex < count; candidateIndex++) {
    const rng = new SeededRandom(mixSeed(normalizedOptions.seed, candidateIndex + 0x5100));
    const rhythm = generateRhythmPattern(
      normalizedOptions,
      mixSeed(normalizedOptions.seed, candidateIndex + 0x1700),
    );
    const motif = createMotif(style, rng);
    const notes = assignPitches(normalizedOptions, style, harmony, rhythm, motif, rng);
    candidates.push({
      notes,
      rhythm,
      motif,
      score: scoreCandidate(notes, rhythm, normalizedOptions, style, harmony),
    });
  }
  const selected = selectCandidate(
    candidates,
    new SeededRandom(mixSeed(normalizedOptions.seed, 0x9e3779b9)),
  );
  return {
    notes: selected.notes,
    qualityScore: selected.score,
    progression: harmony,
    motif: selected.motif,
    rhythm: selected.rhythm,
  };
}

function metadataOptions(
  clip: MidiClip,
  seed: number,
  overrides: Partial<MelodyEngineOptions> = {},
): MelodyEngineOptions {
  const metadata = clip.generation;
  const key = clip.key ?? metadata?.key;
  const keyIndex = key ? NOTE_NAMES.indexOf(key as (typeof NOTE_NAMES)[number]) : -1;
  const rootPc =
    keyIndex >= 0
      ? keyIndex
      : (((clip.notes.find((note) => note.track === "melody")?.pitch ?? 60) % 12) + 12) % 12;
  const style = LOOP_STYLES.includes(metadata?.style as LoopStyle)
    ? (metadata?.style as LoopStyle)
    : "melodic";
  return {
    rootMidi: 48 + rootPc,
    rootPc,
    mode:
      clip.scale === "Major" || clip.scale === "Minor" ? clip.scale : (metadata?.mode ?? "Minor"),
    bars: clip.bars,
    style,
    seed: normalizeSeed(seed),
    density: metadata?.density,
    movement: metadata?.movement,
    register: MELODY_REGISTERS.includes(metadata?.register as MelodyRegister)
      ? (metadata?.register as MelodyRegister)
      : undefined,
    contour: MELODY_CONTOURS.includes(metadata?.contour as MelodyContour)
      ? (metadata?.contour as MelodyContour)
      : undefined,
    timingHumanize: metadata?.timingHumanize,
    velocityHumanize: metadata?.velocityHumanize,
    ...overrides,
  };
}

function nextMetadata(
  options: MelodyEngineOptions,
  result: GeneratedMelody,
): MidiGenerationMetadata {
  return {
    seed: normalizeSeed(options.seed),
    style: options.style,
    key: NOTE_NAMES[options.rootPc],
    mode: options.mode,
    density: options.density,
    movement: options.movement,
    register: options.register,
    contour: options.contour,
    timingHumanize: options.timingHumanize,
    velocityHumanize: options.velocityHumanize,
    qualityScore: result.qualityScore,
    progression: result.progression.map((chord) => chord.degree),
    motif: result.motif,
  };
}

export function generateMidiVariation(
  clip: MidiClip,
  variation: MelodyVariationOptions = {},
): MidiClip {
  const baseSeed = clip.seed ?? clip.generation?.seed ?? 1;
  const options = metadataOptions(clip, variation.seed ?? mixSeed(baseSeed, 0x2a11));
  const result = generateProceduralMelody({ ...options, candidateCount: 18 });
  const rng = new SeededRandom(mixSeed(options.seed, 0x3b22));
  const pitchChance = clamp(variation.pitchVariation ?? 0.24, 0, 1);
  const noteChance = clamp(variation.noteVariation ?? 0.16, 0, 1);
  const rhythmChance = clamp(variation.rhythmVariation ?? 0.1, 0, 1);
  const octaveChance = clamp(variation.octaveVariation ?? 0.07, 0, 1);
  const densityChance = clamp(variation.densityVariation ?? 0.08, 0, 1);
  const contourChance = clamp(variation.contourVariation ?? 0.12, 0, 1);
  const intervals = SCALE_INTERVALS[options.mode]!;
  const melody = clip.notes
    .filter((note) => note.track === "melody")
    .sort((a, b) => a.step - b.step);
  const updated = clip.notes.map((note) => ({ ...note }));

  for (const note of melody) {
    const targetIndex = clip.notes.indexOf(note);
    if (targetIndex < 0) continue;
    const shouldChangePitch = rng.chance(pitchChance) || rng.chance(noteChance * 0.45);
    if (shouldChangePitch) {
      const offset = rng.pick([-3, -2, -1, 1, 2, 3]);
      let nextPitch = snapToScale(note.pitch + offset, options.rootPc, intervals);
      if (rng.chance(octaveChance)) nextPitch += rng.pick([-12, 12]);
      updated[targetIndex] = { ...updated[targetIndex]!, pitch: clamp(nextPitch, 36, 100) };
    }
    if (rng.chance(contourChance * 0.35)) {
      const direction = rng.pick([-1, 1]);
      const nextPitch = snapToScale(note.pitch + direction * 2, options.rootPc, intervals);
      updated[targetIndex] = { ...updated[targetIndex]!, pitch: clamp(nextPitch, 36, 100) };
    }
    if (rng.chance(rhythmChance)) {
      const step = clamp(note.step + rng.pick([-1, 1]), 0, clip.bars * 16 - 1);
      updated[targetIndex] = {
        ...updated[targetIndex]!,
        step,
        durationSteps: clamp(note.durationSteps + rng.pick([-1, 1]), 0.5, clip.bars * 16 - step),
      };
    }
    if (rng.chance(densityChance) && note.step % 4 !== 0 && melody.length > 5) {
      updated[targetIndex] = {
        ...updated[targetIndex]!,
        velocity: clamp(note.velocity * 0.85, 0.25, 1),
      };
    }
  }

  const next = {
    ...clip,
    seed: options.seed,
    notes: updated
      .map((note, index) =>
        clip.scale && note.pitch !== clip.notes[index]!.pitch
          ? {
              ...note,
              pitch: snapPitch(
                note.pitch,
                scalePitches(clip.key ?? NOTE_NAMES[options.rootPc]!, clip.scale),
              ),
            }
          : note,
      )
      .sort((a, b) => a.step - b.step || a.pitch - b.pitch),
    generation: nextMetadata(options, result),
  };
  return next;
}

export function generateMidiNewRhythm(clip: MidiClip, seed?: number): MidiClip {
  const baseSeed = clip.seed ?? clip.generation?.seed ?? 1;
  const options = metadataOptions(clip, seed ?? mixSeed(baseSeed, 0x4c33));
  const currentMelody = clip.notes
    .filter((note) => note.track === "melody")
    .sort((a, b) => a.step - b.step);
  if (currentMelody.length === 0) return clip;
  const estimatedDensity = clamp(
    (currentMelody.length / Math.max(1, clip.bars * 16)) * 100,
    12,
    86,
  );
  const rawRhythm = generateRhythmPattern(
    { ...options, density: estimatedDensity },
    mixSeed(options.seed, 0x4d44),
  );
  const rhythm = fitRhythmEventCount(
    rawRhythm,
    currentMelody.length,
    clip.bars,
    new SeededRandom(mixSeed(options.seed, 0x4e55)),
  );
  const updatedMelody = rhythm.map((event, index) => {
    const source = currentMelody[index % currentMelody.length]!;
    return {
      ...source,
      step: event.step,
      durationSteps: Math.min(event.durationSteps, Math.max(0.5, clip.bars * 16 - event.step)),
      velocity: clamp(source.velocity + event.accent * 0.35, 0.25, 1),
    };
  });
  const notes = clip.notes
    .filter((note) => note.track !== "melody")
    .concat(updatedMelody)
    .sort((a, b) => a.step - b.step || a.pitch - b.pitch);
  const generated = generateProceduralMelody({
    ...options,
    density: estimatedDensity,
    candidateCount: 12,
  });
  return {
    ...clip,
    seed: options.seed,
    notes,
    generation: nextMetadata(options, {
      ...generated,
      rhythm,
      notes: updatedMelody,
    }),
  };
}

function fitRhythmEventCount(
  events: readonly RhythmEvent[],
  targetCount: number,
  bars: number,
  rng: SeededRandom,
): RhythmEvent[] {
  const target = Math.max(1, targetCount);
  // A hand-edited or imported clip may be denser than one note per sixteenth.
  // New Rhythm must preserve every pitch, even for these dense patterns.
  if (target > bars * 16) {
    const spacing = (bars * 16) / target;
    return Array.from({ length: target }, (_, index) => ({
      step: index * spacing,
      durationSteps: spacing * rng.float(0.55, 0.9),
      accent: index % 4 === 0 ? 0.25 : 0,
      orderInBar: Math.floor(((index * spacing) % 16) / spacing),
    }));
  }
  const next = [...events].sort((a, b) => a.step - b.step);
  while (next.length > target) {
    const removable = next
      .map((event, index) => ({ event, index }))
      .filter(({ event, index }) => index > 0 && index < next.length - 1 && event.accent < 0.25);
    const pool =
      removable.length > 0
        ? removable
        : next.slice(1, -1).map((event, index) => ({ event, index: index + 1 }));
    if (pool.length === 0) break;
    const weakest = pool.reduce((best, item) =>
      item.event.accent < best.event.accent ? item : best,
    );
    next.splice(weakest.index, 1);
  }
  const occupied = new Set(next.map((event) => Math.round(event.step)));
  while (next.length < target) {
    const candidates = Array.from({ length: bars * 16 }, (_, step) => step).filter(
      (step) => !occupied.has(step),
    );
    if (candidates.length === 0) break;
    const step = rng.pick(candidates);
    occupied.add(step);
    next.push({
      step,
      durationSteps: 1,
      accent: step % 4 === 0 ? 0.25 : step % 2 === 0 ? 0.08 : 0,
      orderInBar: 0,
    });
  }
  next.sort((a, b) => a.step - b.step);
  const orderByBar = new Map<number, number>();
  return next.map((event) => {
    const bar = Math.floor(event.step / 16);
    const order = orderByBar.get(bar) ?? 0;
    orderByBar.set(bar, order + 1);
    return { ...event, orderInBar: order };
  });
}

export function generateMidiNewMelody(clip: MidiClip, seed?: number): MidiClip {
  const baseSeed = clip.seed ?? clip.generation?.seed ?? 1;
  const options = metadataOptions(clip, seed ?? mixSeed(baseSeed, 0x5e55));
  const currentMelody = clip.notes
    .filter((note) => note.track === "melody")
    .sort((a, b) => a.step - b.step);
  if (currentMelody.length === 0) return clip;
  const density = clamp((currentMelody.length / Math.max(1, clip.bars * 16)) * 100, 15, 86);
  const generated = generateProceduralMelody({ ...options, density, candidateCount: 26 });
  const sourcePitches = generated.notes.length > 0 ? generated.notes : currentMelody;
  const updatedMelody = currentMelody.map((note, index) => {
    const source =
      sourcePitches[
        Math.floor((index / Math.max(1, currentMelody.length)) * sourcePitches.length)
      ] ?? sourcePitches[index % sourcePitches.length]!;
    return {
      ...note,
      pitch: clip.scale
        ? snapPitch(source.pitch, scalePitches(clip.key ?? NOTE_NAMES[options.rootPc]!, clip.scale))
        : source.pitch,
      voice: source.voice,
      velocity: clamp(note.velocity * 0.65 + source.velocity * 0.35, 0.25, 1),
    };
  });
  let melodyIndex = 0;
  const notes = clip.notes
    .map((note) => (note.track === "melody" ? updatedMelody[melodyIndex++]! : note))
    .sort((a, b) => a.step - b.step || a.pitch - b.pitch);
  return {
    ...clip,
    seed: options.seed,
    notes,
    generation: nextMetadata(options, generated),
  };
}
