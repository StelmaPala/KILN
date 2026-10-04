import {
  NOTE_NAMES,
  SCALE_INTERVALS,
  choice,
  clampBars,
  midiToFreq,
  rand,
  randInt,
  scaleMidi,
  snapToScale,
  tone,
} from "./dsp";
import {
  getAnalyser,
  getAudioContext,
  resumeAudio,
  renderSample,
  wrapSample,
  type RenderedSample,
} from "./engine";
import {
  LOOP_STYLES,
  LOOP_STYLE_LABELS,
  runLength,
  tileSequence,
  type LoopStyle,
  type MelodyPlan,
} from "./melody-plan";
import {
  generateProceduralMelody,
  normalizeSeed,
  randomSeed,
  SeededRandom,
  STYLE_PRESETS,
  type MelodyContour,
  type MelodyRegister,
} from "./melody-engine";
import {
  getLoopInstrumentLabel,
  MIDI_SELECTABLE_INSTRUMENTS,
  loadLoopInstrument,
  type LoopInstrument,
  type LoopInstrumentSample,
} from "./loop-instruments";
import type { MidiTrainingPattern } from "./midi-training";
import type { MidiClip, MidiClipNote, MidiTrackName } from "./midi-file";

export type LoopOptions = {
  bars?: number;
  bpm?: number | "random";
  key?: (typeof NOTE_NAMES)[number] | "random";
  mode?: MelodyPlan["mode"] | "random";
  instrument?: LoopInstrument | "random";
  instrumentLabel?: string;
  style?: LoopStyle;
  seed?: number;
  density?: number;
  movement?: number;
  register?: MelodyRegister;
  contour?: MelodyContour;
  swing?: number;
  timingHumanize?: number;
  velocityHumanize?: number;
  candidateCount?: number;
  plan?: MelodyPlan;
  trainingPatterns?: MidiTrainingPattern[];
};

export type GeneratedMidiLoop = {
  title: string;
  subtitle: string;
  bpm: number;
  scale: string;
  bars: number;
  midi: MidiClip;
};

export function generateMidiLoop(opts: LoopOptions = {}): GeneratedMidiLoop {
  const bars = clampBars(opts.bars ?? 8);
  const plan = opts.plan;
  const seed = normalizeSeed(opts.seed ?? randomSeed());
  const seeded = new SeededRandom(seed);
  const instrument =
    opts.instrument === "random"
      ? seeded.pick(MIDI_SELECTABLE_INSTRUMENTS).id
      : (opts.instrument ?? "piano-deep");
  const rootIndex =
    opts.key === "random"
      ? seeded.int(0, 11)
      : opts.key
        ? NOTE_NAMES.indexOf(opts.key)
        : plan
          ? Math.max(0, NOTE_NAMES.indexOf(plan.key as (typeof NOTE_NAMES)[number]))
          : seeded.int(0, 11);
  const mode =
    opts.mode === "random"
      ? seeded.pick(["Major", "Minor"] as const)
      : (opts.mode ?? plan?.mode ?? seeded.pick(["Major", "Minor"] as const));
  const intervals = SCALE_INTERVALS[mode]!;
  const bpm =
    opts.bpm === "random" ? seeded.int(55, 200) : (opts.bpm ?? plan?.bpm ?? seeded.int(55, 200));
  const scaleName = `${NOTE_NAMES[rootIndex]} ${mode}`;
  const style: LoopStyle = plan?.style ?? opts.style ?? seeded.pick(LOOP_STYLES);
  const rootMidi = 48 + rootIndex;
  const swing = plan
    ? 0
    : opts.swing != null
      ? Math.max(0, Math.min(0.5, opts.swing))
      : Math.max(0, Math.min(0.5, (STYLE_PRESETS[style]?.swing ?? 0) / 100));
  const midiNotes: MidiClipNote[] = [];

  const sixteenth = 60 / bpm / 4;
  const stepTime = (step: number) => {
    const base = step * sixteenth;
    return base + (step % 2 === 1 ? sixteenth * swing : 0);
  };
  const loop: LoopCtx = {
    ctx: null,
    lead: null,
    bass: null,
    pad: null,
    dest: null,
    bassNotes: scaleMidi(rootMidi - 24, intervals, 2),
    intervals,
    rootMidi,
    rootPc: rootIndex,
    mode,
    steps: bars * 16,
    stepTime,
    sixteenth,
    instrument,
    instrumentSample: null,
    midiNotes,
    midiOnly: true,
  };

  let generatedMelody: ReturnType<typeof generateProceduralMelody> | null = null;
  if (plan) {
    renderPlan(loop, plan);
  } else if ((opts.trainingPatterns ?? []).length > 0) {
    renderStyle(style, loop, opts.trainingPatterns ?? [], seed);
  } else {
    generatedMelody = generateProceduralMelody({
      rootMidi,
      rootPc: rootIndex,
      mode,
      bars,
      style,
      seed,
      density: opts.density,
      movement: opts.movement,
      register: opts.register,
      contour: opts.contour,
      timingHumanize: opts.timingHumanize,
      velocityHumanize: opts.velocityHumanize,
      candidateCount: opts.candidateCount,
    });
    renderChordBed(
      loop,
      style,
      generatedMelody.progression.map((chord) => chord.degree),
    );
    for (const note of generatedMelody.notes) {
      playLeadAtStep(
        loop,
        note.step,
        note.pitch,
        loop.sixteenth * note.durationSteps,
        note.voice ?? "lead",
        note.velocity,
      );
    }
  }

  const title = plan ? `${plan.title}` : styleTitle(style);
  const midi: MidiClip = {
    bpm,
    bars,
    swing,
    notes: midiNotes,
    instrument,
    seed,
    generation: {
      seed,
      style,
      key: NOTE_NAMES[rootIndex],
      mode,
      density: opts.density ?? STYLE_PRESETS[style]?.density,
      movement: opts.movement ?? STYLE_PRESETS[style]?.movement,
      register: opts.register ?? STYLE_PRESETS[style]?.register,
      contour: opts.contour ?? STYLE_PRESETS[style]?.contour,
      timingHumanize: opts.timingHumanize,
      velocityHumanize: opts.velocityHumanize,
      qualityScore: generatedMelody?.qualityScore,
      progression: generatedMelody?.progression.map((chord) => chord.degree),
      motif: generatedMelody?.motif,
    },
  };
  return {
    title: `${title} · ${opts.instrumentLabel ?? getLoopInstrumentLabel(instrument)}`,
    subtitle: scaleName,
    bpm,
    scale: scaleName,
    bars,
    midi,
  };
}

export async function renderMidiPreview(
  midi: MidiClip,
  instrument: LoopInstrument = midi.instrument ?? "synth",
): Promise<RenderedSample> {
  const duration = (midi.bars * 4 * 60) / midi.bpm;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 300) {
    throw new Error(
      "MIDI preview supports up to five minutes. Shorten the loop region or increase BPM.",
    );
  }
  let resolvedInstrument = instrument;
  let instrumentSample: LoopInstrumentSample | null;
  try {
    instrumentSample = await loadLoopInstrument(instrument);
  } catch (error) {
    if (instrument.startsWith("library:")) throw error;
    // A static host may omit an optional sample asset (for example when it
    // rejects filenames with spaces). MIDI export should still succeed, so
    // fall back to the built-in synth for the rendered preview.
    if (instrument === "synth") throw error;
    console.warn(
      `[KILN] Instrument sample unavailable for ${instrument}; falling back to the built-in synth.`,
      error,
    );
    resolvedInstrument = "synth";
    instrumentSample = null;
  }
  const buffer = await renderSample(duration, (ctx, dest) => {
    const lead = ctx.createGain();
    lead.gain.value = 0.9;
    const leadPan = ctx.createStereoPanner();
    leadPan.pan.value = 0.18;
    lead.connect(leadPan);
    leadPan.connect(dest);
    const bass = ctx.createGain();
    bass.gain.value = 1;
    bass.connect(dest);
    const pad = ctx.createGain();
    pad.gain.value = 0.55;
    const padPan = ctx.createStereoPanner();
    padPan.pan.value = -0.22;
    pad.connect(padPan);
    padPan.connect(dest);
    const sixteenth = 60 / midi.bpm / 4;
    const stepTime = (step: number) => {
      const pairPosition = ((step % 2) + 2) % 2;
      return (
        (step + midi.swing * (pairPosition <= 1 ? pairPosition : 2 - pairPosition)) * sixteenth
      );
    };
    const loop: LoopCtx = {
      ctx,
      lead,
      bass,
      pad,
      dest,
      bassNotes: [],
      intervals: SCALE_INTERVALS.Minor ?? [],
      rootMidi: 60,
      rootPc: 0,
      mode: "Minor",
      steps: midi.bars * 16,
      stepTime,
      sixteenth,
      instrument: resolvedInstrument,
      instrumentSample,
      midiNotes: [],
      midiOnly: false,
    };

    const chordNotesByStep = new Map<number, MidiClipNote[]>();
    for (const note of midi.notes) {
      if (note.track !== "chords" || note.muted || note.step >= midi.bars * 16) continue;
      const notes = chordNotesByStep.get(note.step) ?? [];
      notes.push(note);
      chordNotesByStep.set(note.step, notes);
    }

    for (const note of midi.notes) {
      if (note.muted || note.step >= midi.bars * 16) continue;
      const time = stepTime(note.step);
      const noteDuration = Math.max(0.005, stepTime(note.step + note.durationSteps) - time);
      if (note.track === "melody") {
        playLeadVoice(loop, time, note.pitch, noteDuration, note.voice ?? "lead", note.velocity);
      } else if (note.track === "bass") {
        const velocityGain = ctx.createGain();
        velocityGain.gain.value = note.velocity;
        velocityGain.connect(bass);
        bassVoice(ctx, velocityGain, time, note.pitch, noteDuration);
      } else {
        const chord = chordNotesByStep.get(note.step)!;
        const voice = [...chord]
          .sort((a, b) => a.pitch - b.pitch)
          .findIndex((chordNote) => chordNote === note);
        tone(ctx, pad, time, {
          type: voice === 0 ? "triangle" : "sine",
          freq: midiToFreq(note.pitch),
          peak: (voice === 0 ? 0.045 : 0.026) * note.velocity,
          attack: voice === 0 ? 0.035 : 0.055,
          decay: noteDuration,
        });
      }
    }
  });
  return wrapSample(buffer, {
    title: `Podgląd MIDI · ${getLoopInstrumentLabel(instrument)}`,
    filename: "kiln-midi-preview.wav",
    bpm: midi.bpm,
    bars: midi.bars,
  });
}

/** Audition is independent of the transport: editing never interrupts the loop. */
export async function auditionMidiNote(midi: MidiClip, note: MidiClipNote): Promise<void> {
  await resumeAudio();
  const instrument = midi.instrument ?? "synth";
  const instrumentSample = await loadLoopInstrument(instrument);
  const ctx = getAudioContext();
  const output = ctx.createGain();
  output.gain.value = 0.55;
  output.connect(getAnalyser());
  const duration = Math.min(0.65, Math.max(0.08, (note.durationSteps * 60) / midi.bpm / 4));
  const time = ctx.currentTime + 0.005;
  const loop: LoopCtx = {
    ctx,
    lead: output,
    bass: output,
    pad: output,
    dest: output,
    bassNotes: [],
    intervals: [],
    rootMidi: 60,
    rootPc: 0,
    mode: "Minor",
    steps: midi.bars * 16,
    stepTime: () => time,
    sixteenth: 60 / midi.bpm / 4,
    instrument,
    instrumentSample,
    midiNotes: [],
    midiOnly: false,
  };
  if (note.track === "bass") bassVoice(ctx, output, time, note.pitch, duration);
  else playLeadVoice(loop, time, note.pitch, duration, note.voice ?? "lead", note.velocity);
  setTimeout(() => output.disconnect(), (duration + 0.3) * 1000);
}

function styleTitle(style: LoopStyle): string {
  return LOOP_STYLE_LABELS[style];
}

type LoopCtx = {
  ctx: BaseAudioContext | null;
  lead: AudioNode | null;
  bass: AudioNode | null;
  pad: AudioNode | null;
  dest: AudioNode | null;
  bassNotes: number[];
  intervals: readonly number[];
  rootMidi: number;
  rootPc: number;
  mode: "Major" | "Minor";
  steps: number;
  stepTime: (step: number) => number;
  sixteenth: number;
  instrument: LoopInstrument;
  instrumentSample: LoopInstrumentSample | null;
  midiNotes: MidiClipNote[];
  midiOnly: boolean;
};

function recordMidiNote(
  g: LoopCtx,
  step: number,
  pitch: number,
  duration: number,
  track: MidiTrackName,
  velocity = 0.8,
  voice?: MidiClipNote["voice"],
): void {
  g.midiNotes.push({
    step,
    durationSteps: Math.max(0.5, duration / g.sixteenth),
    pitch,
    velocity,
    track,
    voice,
  });
}

function playLeadAtStep(
  g: LoopCtx,
  step: number,
  midi: number,
  duration: number,
  voice: "lead" | "pluck" | "bells" = "lead",
  velocity = 1,
): void {
  if (!g.midiOnly) playLeadVoice(g, g.stepTime(step), midi, duration, voice, velocity);
  recordMidiNote(g, step, midi, duration, "melody", velocity, voice);
}

function renderStyle(
  style: LoopStyle,
  g: LoopCtx,
  trainingPatterns: MidiTrainingPattern[],
  seed: number,
): void {
  renderChordBed(g, style);
  if (trainingPatterns.length > 0) {
    renderTrainedLead(g, trainingPatterns, style, seed);
    return;
  }
  switch (style) {
    case "arp":
      arp(g);
      break;
    case "melody":
      genreMelody("pop", g, true);
      break;
    case "bells":
      genreMelody("synthwave", g, true);
      break;
    default:
      genreMelody(style, g);
      break;
  }
}

function renderTrainedLead(
  g: LoopCtx,
  patterns: MidiTrainingPattern[],
  style: LoopStyle,
  seed: number,
): void {
  const seeded = new SeededRandom(seed);
  const notes: Array<{ step: number; midi: number; velocity: number; duration: number }> = [];
  const phraseSteps = MIDI_STEPS_PER_BAR * 4;

  for (let phraseStart = 0; phraseStart < g.steps; phraseStart += phraseSteps) {
    const pattern = seeded.pick(patterns);
    const events = pattern.events;
    if (events.length === 0 || pattern.steps <= 0) continue;

    for (let repeatStart = 0; repeatStart < phraseSteps; repeatStart += pattern.steps) {
      const repeatIndex = repeatStart / pattern.steps;
      for (const event of events) {
        const step = phraseStart + repeatStart + event.step;
        if (step >= g.steps || event.step >= pattern.steps) continue;
        if (repeatIndex > 0 && step % MIDI_STEPS_PER_BAR !== 0 && seeded.chance(0.08)) {
          continue;
        }

        const variation = repeatIndex > 0 && seeded.chance(0.1) ? seeded.pick([-2, 2] as const) : 0;
        const rawMidi = g.rootMidi + 12 + event.semitones + variation;
        const midi = snapToScale(
          Math.max(g.rootMidi + 7, Math.min(g.rootMidi + 36, rawMidi)),
          g.rootPc,
          g.intervals,
        );
        notes.push({
          step,
          midi,
          velocity: event.velocity,
          duration: event.duration,
        });
      }
    }
  }

  notes.sort((a, b) => a.step - b.step);
  const voice =
    style === "trap" || style === "drill" || style === "hiphop" || style === "lofi"
      ? "pluck"
      : style === "synthwave" || style === "bells"
        ? "bells"
        : "lead";

  for (let index = 0; index < notes.length; index++) {
    const note = notes[index]!;
    const next = notes[index + 1];
    const maxDuration = next ? Math.max(1, next.step - note.step) : note.duration;
    const duration = Math.min(note.duration, maxDuration) * 0.92;
    playLeadAtStep(
      g,
      note.step,
      note.midi,
      Math.max(g.sixteenth * 0.5, g.sixteenth * duration),
      voice,
      note.velocity,
    );
  }
}

const MIDI_STEPS_PER_BAR = 16;

function renderPlan(g: LoopCtx, plan: MelodyPlan): void {
  renderChordBed(g, plan.style);
  const lead = tileSequence(plan.lead, g.steps);
  for (let s = 0; s < g.steps; s++) {
    const rawLead = lead[s] ?? 0;
    if (rawLead > 0 && (s === 0 || lead[s - 1] !== rawLead)) {
      const midi = snapToScale(rawLead, g.rootPc, g.intervals);
      const hold = runLength(lead, s);
      const voice =
        plan.style === "bells" || plan.style === "synthwave"
          ? "bells"
          : plan.style === "arp" ||
              plan.style === "trap" ||
              plan.style === "drill" ||
              plan.style === "hiphop" ||
              plan.style === "lofi"
            ? "pluck"
            : "lead";
      const duration =
        voice === "bells"
          ? g.sixteenth * Math.max(hold, 4)
          : g.sixteenth * hold * (voice === "pluck" ? 1.4 : 0.92);
      playLeadAtStep(g, s, midi, duration, voice);
    }
  }
}

function renderChordBed(
  g: LoopCtx,
  style: LoopStyle,
  progressionOverride?: readonly number[],
): void {
  const progression = progressionOverride ?? chordProgression(g);
  const chordLength =
    style === "house" ? 7 : style === "rnb" || style === "lofi" || style === "synthwave" ? 11 : 14;
  const includeSeventh =
    STYLE_PRESETS[style]?.includeSeventh ??
    (style === "rnb" || style === "lofi" || style === "synthwave");

  for (let bar = 0; bar * 16 < g.steps; bar++) {
    const chordRoot = progression[bar % progression.length] ?? 0;
    const start = bar * 16;
    const degrees = includeSeventh ? [0, 2, 4, 6] : [0, 2, 4];
    for (let index = 0; index < degrees.length; index++) {
      const pitch = scaleDegreeMidi(g.rootMidi, g.intervals, chordRoot + degrees[index]!, 1);
      const velocity = index === 0 ? 0.46 : includeSeventh && index === 3 ? 0.24 : 0.34;
      const duration = g.sixteenth * chordLength;
      recordMidiNote(g, start, pitch, duration, "chords", velocity, "lead");
      if (!g.midiOnly) {
        if (!g.ctx || !g.pad) throw new Error("MIDI audio destination is unavailable.");
        tone(g.ctx, g.pad, g.stepTime(start), {
          type: index === 0 ? "triangle" : "sine",
          freq: midiToFreq(pitch),
          peak: velocity * 0.3,
          attack: 0.08,
          decay: duration,
        });
      }
    }
  }
}

function chordProgression(g: LoopCtx): number[] {
  return g.mode === "Minor" ? [0, 5, 2, 6] : [0, 4, 5, 3];
}

function arp(g: LoopCtx): void {
  const progression = chordProgression(g);
  const order = [0, 2, 4, 2, 1, 2, 4, 2];
  for (let s = 0; s < g.steps; s++) {
    if (s % 4 === 3 && Math.random() < 0.22) continue;
    const bar = Math.floor(s / 16);
    const root = progression[bar % progression.length] ?? 0;
    const degree = (root + (order[s % order.length] ?? 0)) % g.intervals.length;
    const octave = s % 16 >= 8 && Math.random() < 0.45 ? 12 : 0;
    const velocity = s % 4 === 0 ? 1 : s % 2 === 0 ? 0.72 : 0.52;
    playLeadAtStep(
      g,
      s,
      g.rootMidi + (g.intervals[degree] ?? 0) + 12 + octave,
      g.sixteenth * (s % 4 === 0 ? 2.2 : 1.45),
      "pluck",
      velocity,
    );
  }
}

const GENRE_RHYTHMS: Record<string, number[]> = {
  trap: [0, 3, 6, 10, 14],
  rnb: [0, 3, 6, 8, 11, 14],
  pop: [0, 2, 4, 6, 8, 10, 12, 14],
  hiphop: [0, 4, 7, 10, 12, 15],
  reggaeton: [0, 2, 5, 8, 10, 13],
  drill: [0, 3, 6, 7, 10, 13, 15],
  afrobeats: [0, 2, 5, 7, 8, 10, 13, 15],
  house: [0, 4, 8, 12],
  lofi: [0, 3, 8, 11],
  synthwave: [0, 4, 6, 8, 12, 14],
};

function genreMelody(style: LoopStyle, g: LoopCtx, free = false): void {
  const rhythm =
    style === "melody" || style === "arp"
      ? GENRE_RHYTHMS.pop
      : style === "bells"
        ? GENRE_RHYTHMS.synthwave
        : GENRE_RHYTHMS[style];
  renderPhrasedLead(style, g, rhythm, free);
}

function renderPhrasedLead(
  style: LoopStyle,
  g: LoopCtx,
  rhythm: readonly number[],
  free: boolean,
): void {
  const progression = chordProgression(g);
  const motifs: Record<string, readonly number[]> = {
    trap: [0, 0, 2, 4, 2, 0, 1, 0],
    rnb: [0, 2, 4, 3, 2, 1, 2, 0],
    pop: [0, 2, 4, 5, 4, 2, 3, 0],
    hiphop: [0, 0, 3, 2, 4, 2, 1, 0],
    reggaeton: [0, 2, 3, 2, 0, 2, 4, 0],
    drill: [0, 0, 2, 1, 4, 2, 0, 0],
    afrobeats: [0, 2, 3, 4, 3, 2, 1, 0],
    house: [0, 2, 4, 2, 1, 3, 2, 0],
    lofi: [0, 2, 1, 3, 2, 4, 2, 0],
    synthwave: [0, 2, 4, 6, 5, 3, 2, 0],
  };
  const motif = motifs[style] ?? motifs.pop!;
  const notes: Array<{ step: number; midi: number; velocity: number; gate: number }> = [];
  const phraseDynamics = [1, 0.9, 0.96, 0.82] as const;
  let previousMidi: number | null = null;
  const phraseVariants = Array.from({ length: Math.ceil(g.steps / 64) }, () => ({
    shift: randInt(0, motif.length - 1),
    transpose: choice([-1, 0, 0, 1] as const),
    reverse: Math.random() < 0.28,
    octave: Math.random() < 0.22 ? 12 : 0,
  }));

  for (let bar = 0; bar * 16 < g.steps; bar++) {
    const barStart = bar * 16;
    const chordRoot = progression[bar % progression.length] ?? 0;
    const phraseBar = bar % 4;
    const variant = phraseVariants[Math.floor(bar / 4)] ?? phraseVariants[0]!;
    const events = rhythm.filter(
      (offset) =>
        offset < (phraseBar === 3 ? 12 : 16) &&
        (offset === 0 || Math.random() > (phraseBar === 3 ? 0.08 : 0.16)),
    );
    if (phraseBar === 3 && !events.includes(12)) events.push(12);
    if (phraseBar === 1 && style !== "house" && Math.random() < 0.6 && !events.includes(14)) {
      events.push(14);
    }
    events.sort((a, b) => a - b);

    for (let event = 0; event < events.length; event++) {
      const offset = events[event]!;
      const step = barStart + offset;
      if (step >= g.steps) continue;
      const rawMotifIndex =
        event + (phraseBar === 1 ? 1 : 0) + (phraseBar === 2 ? 2 : 0) + variant.shift;
      const motifIndex = variant.reverse
        ? (motif.length - 1 - rawMotifIndex + motif.length * 2) % motif.length
        : rawMotifIndex % motif.length;
      let motifDegree = (motif[motifIndex] ?? 0) + variant.transpose;
      if (phraseBar === 2 && event === 0) motifDegree = Math.min(6, motifDegree + 1);
      if (phraseBar === 3 && event === events.length - 2)
        motifDegree = Math.max(0, motifDegree - 1);
      const targetDegree = chordRoot + motifDegree;
      const target = scaleDegreeMidi(g.rootMidi, g.intervals, targetDegree, 1);
      const isStrongBeat = offset % 4 === 0;
      const cadence = phraseBar === 3 && event === events.length - 1;
      const octaveShift =
        free && (style === "bells" || style === "synthwave") && event % 4 === 2
          ? 12
          : variant.octave;
      let midi = cadence
        ? nearestChordTone(g, chordRoot, target)
        : isStrongBeat
          ? nearestChordTone(g, chordRoot, target + octaveShift)
          : target + octaveShift;
      if (previousMidi != null) {
        while (midi - previousMidi > 9) midi -= 12;
        while (previousMidi - midi > 9) midi += 12;
        if (midi === previousMidi && !cadence) {
          const neighbor = scaleDegreeMidi(g.rootMidi, g.intervals, targetDegree + 1, 1);
          midi = Math.abs(neighbor - previousMidi) <= 9 ? neighbor : midi;
        }
      }
      midi = Math.max(g.rootMidi + 7, Math.min(g.rootMidi + 36, midi));
      const velocity =
        (offset % 4 === 0 ? (offset === 0 ? 0.95 : 0.78) : offset % 2 === 0 ? 0.64 : 0.48) *
        (phraseDynamics[phraseBar] ?? 1);
      const gate = cadence
        ? 1.28
        : style === "rnb" || style === "pop" || style === "lofi"
          ? 0.94
          : 0.84;
      notes.push({ step, midi, velocity, gate });
      previousMidi = midi;
    }
  }

  for (let index = 0; index < notes.length; index++) {
    const note = notes[index]!;
    const next = notes[index + 1];
    const voice =
      style === "trap" || style === "drill" || style === "hiphop" || style === "lofi"
        ? "pluck"
        : style === "synthwave"
          ? "bells"
          : "lead";
    const startTime = g.stepTime(note.step);
    const nextTime = next ? g.stepTime(next.step) : g.stepTime(note.step + (note.gate > 1 ? 6 : 4));
    const duration = Math.max(g.sixteenth * 0.5, (nextTime - startTime) * note.gate);
    playLeadAtStep(g, note.step, note.midi, duration, voice, note.velocity);
  }
}

function scaleDegreeMidi(
  rootMidi: number,
  intervals: readonly number[],
  degree: number,
  octave: number,
): number {
  const fullDegree = degree + octave * intervals.length;
  const octaveOffset = Math.floor(fullDegree / intervals.length);
  const normalizedDegree = ((fullDegree % intervals.length) + intervals.length) % intervals.length;
  return rootMidi + octaveOffset * 12 + (intervals[normalizedDegree] ?? 0);
}

function nearestChordTone(g: LoopCtx, chordRoot: number, target: number): number {
  const chordDegrees = [0, 2, 4].map((interval) => chordRoot + interval);
  const candidates = [1, 2].flatMap((octave) =>
    chordDegrees.map((degree) => scaleDegreeMidi(g.rootMidi, g.intervals, degree, octave)),
  );
  return candidates.reduce((best, note) =>
    Math.abs(note - target) < Math.abs(best - target) ? note : best,
  );
}

function bellHit(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  dur: number,
): void {
  const freq = midiToFreq(midi);
  [1, 2.76, 5.4].forEach((ratio, i) => {
    tone(ctx, dest, t, {
      type: "sine",
      freq: freq * ratio,
      peak: 0.16 / (i + 1),
      attack: 0.006,
      decay: dur,
    });
  });
}

function playLeadVoice(
  g: LoopCtx,
  time: number,
  midi: number,
  duration: number,
  synthVoice: "lead" | "pluck" | "bells" = "lead",
  velocity = 1,
): void {
  if (g.midiOnly) return;
  const ctx = g.ctx;
  const lead = g.lead;
  if (!ctx || !lead) throw new Error("MIDI audio destination is unavailable.");
  const voice = ctx.createGain();
  voice.gain.value = velocity;
  voice.connect(lead);
  if (g.instrument === "synth") {
    if (synthVoice === "bells") {
      bellHit(ctx, voice, time, midi, duration);
    } else if (synthVoice === "pluck") {
      pluckVoice(ctx, voice, time, midi, duration);
    } else {
      leadVoice(ctx, voice, time, midi, duration);
    }
    return;
  }

  const instrumentSample = g.instrumentSample;
  if (!instrumentSample) {
    throw new Error(`No decoded sample for loop instrument "${g.instrument}".`);
  }

  const source = ctx.createBufferSource();
  source.buffer = instrumentSample.buffer;
  const rate = 2 ** ((midi - instrumentSample.rootMidi) / 12);
  source.playbackRate.setValueAtTime(rate, time);

  const durationAtPitch = instrumentSample.buffer.duration / rate;
  const noteDuration = Math.min(durationAtPitch, Math.max(0.12, duration));
  const attack = Math.min(0.008, noteDuration * 0.2);
  const release = Math.min(0.04, noteDuration * 0.3);
  const end = time + noteDuration;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(0.72 * velocity, time + attack);
  gain.gain.setValueAtTime(0.72 * velocity, Math.max(time + attack, end - release));
  gain.gain.linearRampToValueAtTime(0.0001, end);
  source.connect(gain);
  gain.connect(voice);
  source.start(time);
  source.stop(end);
}

function leadVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  dur: number,
): void {
  const freq = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = rand(1800, 3800);
  lp.connect(dest);
  tone(ctx, lp, t, {
    type: "triangle",
    freq,
    peak: 0.28,
    attack: 0.008,
    decay: dur,
  });
  tone(ctx, lp, t, {
    type: "sawtooth",
    freq,
    detune: 8,
    peak: 0.1,
    attack: 0.01,
    decay: dur,
  });
}

function pluckVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  dur: number,
): void {
  const freq = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(3200, t);
  lp.frequency.exponentialRampToValueAtTime(500, t + dur);
  lp.connect(dest);
  tone(ctx, lp, t, {
    type: "sawtooth",
    freq,
    peak: 0.22,
    attack: 0.003,
    decay: dur,
  });
}

function bassVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  dur: number,
): void {
  const freq = midiToFreq(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = rand(0.8, 1.4);
  lp.frequency.setValueAtTime(Math.min(900, Math.max(260, freq * 5)), t);
  lp.frequency.exponentialRampToValueAtTime(
    Math.min(320, Math.max(100, freq * 2.8)),
    t + dur * 0.45,
  );
  lp.connect(dest);
  tone(ctx, lp, t, {
    type: "triangle",
    freq,
    peak: 0.17,
    attack: 0.004,
    decay: dur * 0.16,
    sustain: dur * 0.68,
  });
  tone(ctx, dest, t, {
    type: "sine",
    freq,
    peak: 0.38,
    attack: 0.003,
    decay: dur * 0.18,
    sustain: dur * 0.72,
  });
}
