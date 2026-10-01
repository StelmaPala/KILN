import {
  choice,
  envGain,
  makeDrive,
  midiToFreq,
  midiToName,
  rand,
  randInt,
  startNoise,
  tone,
} from "./dsp";
import { renderSample, wrapSample, type RenderedSample } from "./engine";

export const ONESHOT_TYPES = [
  { id: "bass", label: "Synth Bass" },
  { id: "reese", label: "Reese Bass" },
  { id: "growl", label: "Growl Bass" },
  { id: "pluck", label: "Pluck" },
  { id: "long-synth", label: "Long Synth" },
  { id: "bell", label: "Bell" },
  { id: "keys", label: "Keys" },
  { id: "electric-piano", label: "Electric Piano" },
  { id: "guitar", label: "Guitar" },
] as const;

export type OneshotType = (typeof ONESHOT_TYPES)[number]["id"];

export async function generateOneshot(type: OneshotType): Promise<RenderedSample> {
  const midi = pickMidi(type);
  const supportsLongVariant = !["pluck", "bell", "guitar"].includes(type);
  const long = supportsLongVariant && Math.random() < 0.25;
  const duration = oneshotDuration(type, long);
  const buffer = await renderSample(
    duration,
    (ctx, dest) => {
      synthOneshot(type, ctx, dest, 0, midi, long ? duration : null);
    },
    {
      masterGain: 0.72,
      compressor: { threshold: -8, knee: 10, ratio: 2.2, attack: 0.01, release: 0.12 },
    },
  );
  const label = ONESHOT_TYPES.find((d) => d.id === type)?.label ?? type;
  const title = long ? (type === "long-synth" ? "Long Synth XL" : `${label} Long`) : label;
  return wrapSample(buffer, {
    title,
    subtitle: midiToName(midi),
    filename: `kiln-${type}${long ? "-long" : ""}-${midiToName(midi).toLowerCase()}.wav`,
  });
}

function pickMidi(type: OneshotType): number {
  switch (type) {
    case "bass":
      return randInt(36, 48);
    case "reese":
    case "growl":
      return randInt(30, 43);
    case "pluck":
      return randInt(52, 76);
    case "long-synth":
      return randInt(48, 72);
    case "bell":
      return randInt(67, 84);
    case "keys":
    case "electric-piano":
      return randInt(48, 72);
    case "guitar":
      return randInt(52, 76);
  }
}

function oneshotDuration(type: OneshotType, long: boolean): number {
  switch (type) {
    case "bass":
      return long ? rand(4.8, 6) : rand(0.85, 1.15);
    case "reese":
      return long ? rand(4.8, 6) : rand(1.3, 1.8);
    case "growl":
      return long ? rand(4.8, 6) : rand(1.15, 1.6);
    case "pluck":
      return rand(1.05, 1.4);
    case "long-synth":
      return long ? rand(8.2, 9.5) : rand(5.5, 6.2);
    case "bell":
      return rand(2.5, 3.2);
    case "keys":
      return long ? rand(4.8, 6) : rand(1.7, 2.2);
    case "electric-piano":
      return long ? rand(4.8, 6) : rand(2.0, 2.6);
    case "guitar":
      return rand(1.2, 1.7);
  }
}

function synthOneshot(
  type: OneshotType,
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  switch (type) {
    case "bass":
      return bass(ctx, dest, t, midi, longDuration);
    case "reese":
      return reese(ctx, dest, t, midi, longDuration);
    case "growl":
      return growl(ctx, dest, t, midi, longDuration);
    case "pluck":
      return pluck(ctx, dest, t, midi);
    case "long-synth":
      return longSynth(ctx, dest, t, midi, longDuration);
    case "bell":
      return bell(ctx, dest, t, midi);
    case "keys":
      return keys(ctx, dest, t, midi, longDuration);
    case "electric-piano":
      return electricPiano(ctx, dest, t, midi, longDuration);
    case "guitar":
      return guitar(ctx, dest, t, midi);
  }
}

function bass(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  const freq = midiToFreq(midi);
  const release = longDuration != null ? rand(0.35, 0.55) : rand(0.12, 0.2);
  const sustain = longDuration != null ? longDuration - release - 0.003 : rand(0.22, 0.48);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = rand(0.7, 1.2);
  const startCut = rand(900, 1800);
  lp.frequency.setValueAtTime(startCut, t);
  lp.frequency.exponentialRampToValueAtTime(Math.min(900, freq * 5), t + 0.16);
  const drive = makeDrive(ctx, rand(1.05, 1.3));
  const harmonics = ctx.createGain();
  harmonics.gain.value = 0.32;
  lp.connect(drive);
  drive.connect(harmonics);
  harmonics.connect(dest);

  tone(ctx, dest, t, {
    type: "sine",
    freq,
    peak: 0.92,
    attack: 0.003,
    decay: release,
    sustain,
  });
  tone(ctx, lp, t, {
    type: choice(["sawtooth", "triangle"] as const),
    freq,
    peak: 0.62,
    attack: 0.002,
    decay: release,
    sustain: sustain * 0.85,
  });
}

function reese(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  const freq = midiToFreq(midi);
  const release = longDuration != null ? rand(0.4, 0.6) : rand(0.16, 0.24);
  const sustain = longDuration != null ? longDuration - release - 0.008 : rand(0.72, 1.1);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = rand(0.8, 1.25);
  filter.frequency.setValueAtTime(rand(800, 1350), t);
  filter.frequency.exponentialRampToValueAtTime(rand(280, 520), t + 0.32);
  const drive = makeDrive(ctx, rand(1.15, 1.42));
  filter.connect(drive);
  drive.connect(dest);

  for (const detune of [-rand(8, 13), rand(8, 13)]) {
    tone(ctx, filter, t, {
      type: "sawtooth",
      freq,
      detune,
      peak: 0.44,
      attack: 0.008,
      decay: release,
      sustain,
    });
  }
  tone(ctx, dest, t, {
    type: "sine",
    freq,
    peak: 0.46,
    attack: 0.006,
    decay: release,
    sustain: sustain * 0.9,
  });
}

function growl(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  const freq = midiToFreq(midi);
  const duration = longDuration ?? rand(0.62, 0.92);
  const release = longDuration != null ? rand(0.4, 0.6) : rand(0.14, 0.2);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = rand(5, 8);
  filter.frequency.setValueAtTime(rand(800, 1250), t);
  const drive = makeDrive(ctx, rand(1.8, 2.4));
  filter.connect(drive);
  drive.connect(dest);

  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.type = "sawtooth";
  lfo.frequency.value = rand(5.5, 9);
  lfoGain.gain.value = rand(160, 260);
  lfo.connect(lfoGain);
  lfoGain.connect(filter.frequency);
  lfo.start(t);
  lfo.stop(t + duration + 0.1);

  tone(ctx, filter, t, {
    type: "sawtooth",
    freq,
    peak: 0.56,
    attack: 0.004,
    decay: release,
    sustain: longDuration != null ? duration - release - 0.004 : rand(0.35, 0.56),
  });
  tone(ctx, filter, t, {
    type: "square",
    freq: freq * 2,
    detune: rand(-4, 4),
    peak: 0.18,
    attack: 0.003,
    decay: release * 0.8,
    sustain: longDuration != null ? (duration - release - 0.003) * 0.8 : rand(0.2, 0.38),
  });
  tone(ctx, dest, t, {
    type: "sine",
    freq,
    peak: 0.3,
    attack: 0.004,
    decay: release,
    sustain: longDuration != null ? duration - release - 0.004 : rand(0.32, 0.52),
  });
}

function pluck(ctx: BaseAudioContext, dest: AudioNode, t: number, midi: number): void {
  const freq = midiToFreq(midi);
  const decay = rand(0.48, 0.78);
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = 1 / freq;
  const feedback = ctx.createGain();
  feedback.gain.value = rand(0.66, 0.76);
  const damp = ctx.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = Math.min(6500, Math.max(1800, freq * rand(5, 8)));
  damp.Q.value = 0.35;

  const burst = startNoise(ctx, t, 0.018);
  const burstFilter = ctx.createBiquadFilter();
  burstFilter.type = "bandpass";
  burstFilter.frequency.value = Math.min(9000, Math.max(1800, freq * 3));
  burstFilter.Q.value = 0.7;
  const burstG = ctx.createGain();
  envGain(burstG, t, 0.58, 0.001, 0.014);
  burst.connect(burstFilter);
  burstFilter.connect(burstG);
  burstG.connect(delay);
  burstG.connect(dest);

  delay.connect(damp);
  damp.connect(feedback);
  feedback.connect(delay);
  const stringOut = ctx.createGain();
  envGain(stringOut, t, 0.82, 0.002, decay);
  damp.connect(stringOut);
  stringOut.connect(dest);

  tone(ctx, dest, t, {
    type: "sine",
    freq,
    peak: 0.14,
    attack: 0.002,
    decay: decay * 0.72,
  });
}

function longSynth(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  const freq = midiToFreq(midi);
  const attack = rand(0.16, 0.24);
  const decay = rand(0.75, 1.05);
  const sustain = longDuration != null ? longDuration - attack - decay : rand(3.35, 3.65);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(Math.min(9500, freq * 10), t);
  filter.frequency.exponentialRampToValueAtTime(Math.min(4200, freq * 5), t + 1.1);
  filter.connect(dest);

  const chorus = ctx.createDelay(0.04);
  chorus.delayTime.value = 0.021;
  const chorusGain = ctx.createGain();
  chorusGain.gain.value = 0.12;
  const dry = ctx.createGain();
  dry.gain.value = 0.88;
  filter.connect(dry);
  dry.connect(dest);
  filter.connect(chorus);
  chorus.connect(chorusGain);
  chorusGain.connect(dest);

  for (const [partial, level, detune] of [
    [1, 0.48, -7],
    [1, 0.46, 7],
    [2, 0.13, 0],
    [3, 0.055, 0],
  ]) {
    tone(ctx, filter, t, {
      type: partial > 1 ? "sine" : "sawtooth",
      freq: freq * partial,
      detune: partial === 1 ? detune + rand(-1.5, 1.5) : 0,
      peak: level,
      attack,
      decay,
      sustain,
    });
  }
}

function bell(ctx: BaseAudioContext, dest: AudioNode, t: number, midi: number): void {
  const freq = midiToFreq(midi);
  const decay = rand(1.25, 1.8);
  const ratios = [1, 2, 2.76, 3.91, 5.42, 6.85];
  const gains = [0.62, 0.25, 0.14, 0.08, 0.045, 0.025];
  ratios.forEach((ratio, i) => {
    tone(ctx, dest, t, {
      type: "sine",
      freq: freq * ratio,
      peak: (gains[i] ?? 0.025) * rand(0.9, 1.1),
      attack: 0.001,
      decay: decay * (1 - i * 0.105),
    });
  });
  const strike = startNoise(ctx, t, 0.012);
  const strikeFilter = ctx.createBiquadFilter();
  strikeFilter.type = "highpass";
  strikeFilter.frequency.value = Math.min(9000, freq * 4);
  const strikeGain = ctx.createGain();
  envGain(strikeGain, t, 0.16, 0.001, 0.012);
  strike.connect(strikeFilter);
  strikeFilter.connect(strikeGain);
  strikeGain.connect(dest);
}

function keys(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  const freq = midiToFreq(midi);
  const decay = longDuration != null ? rand(0.4, 0.55) : rand(0.72, 1.15);
  const sustain = longDuration != null ? longDuration - decay - 0.012 : 0;
  const attack = rand(0.004, 0.012);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(Math.min(9000, Math.max(1800, freq * 9)), t);
  lp.frequency.exponentialRampToValueAtTime(Math.min(3400, Math.max(900, freq * 3)), t + 0.2);
  lp.Q.value = 0.8;
  lp.connect(dest);

  const partials = [1, 2, 3, 4.15, 5.4];
  const levels = [0.58, 0.2, 0.09, 0.045, 0.022];
  partials.forEach((partial, index) => {
    tone(ctx, lp, t, {
      type: "sine",
      freq: freq * partial,
      peak: (levels[index] ?? 0.02) * rand(0.92, 1.08),
      attack,
      decay: decay * (1 - index * 0.13),
      sustain: sustain * (1 - index * 0.15),
    });
  });
  tone(ctx, lp, t, {
    type: "triangle",
    freq,
    peak: 0.12,
    attack: attack * 0.6,
    decay: longDuration != null ? decay : decay * 0.48,
    sustain: longDuration != null ? sustain * 0.8 : 0,
  });
  const hammer = startNoise(ctx, t, 0.009);
  const hammerFilter = ctx.createBiquadFilter();
  hammerFilter.type = "highpass";
  hammerFilter.frequency.value = Math.min(8000, freq * 5);
  const hammerGain = ctx.createGain();
  envGain(hammerGain, t, 0.11, 0.001, 0.008);
  hammer.connect(hammerFilter);
  hammerFilter.connect(hammerGain);
  hammerGain.connect(dest);
}

function electricPiano(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  midi: number,
  longDuration: number | null,
): void {
  const freq = midiToFreq(midi);
  const decay = longDuration != null ? rand(0.4, 0.55) : rand(1.1, 1.5);
  const sustain = longDuration != null ? longDuration - decay - 0.002 : 0;
  const partials = [
    [1, 0.62, 1],
    [2, 0.34, 0.58],
    [3, 0.12, 0.3],
    [4.2, 0.055, 0.17],
  ] as const;
  for (const [ratio, level, durationScale] of partials) {
    tone(ctx, dest, t, {
      type: "sine",
      freq: freq * ratio,
      peak: level * rand(0.92, 1.08),
      attack: 0.002,
      decay: decay * durationScale,
      sustain: sustain * durationScale,
    });
  }
  tone(ctx, dest, t, {
    type: "triangle",
    freq: freq * 2.01,
    peak: 0.1,
    attack: 0.001,
    decay: 0.12,
  });
}

function guitar(ctx: BaseAudioContext, dest: AudioNode, t: number, midi: number): void {
  const freq = midiToFreq(midi);
  const decay = rand(0.58, 0.88);
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = 1 / freq;
  const damp = ctx.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = Math.min(7500, Math.max(2200, freq * rand(7, 11)));
  damp.Q.value = 0.4;
  const feedback = ctx.createGain();
  feedback.gain.value = rand(0.74, 0.82);
  const output = ctx.createGain();
  envGain(output, t, 0.76, 0.002, decay);

  const pick = startNoise(ctx, t, 0.014);
  const pickFilter = ctx.createBiquadFilter();
  pickFilter.type = "lowpass";
  pickFilter.frequency.value = Math.min(9000, freq * 12);
  const pickGain = ctx.createGain();
  envGain(pickGain, t, 0.65, 0.001, 0.012);
  pick.connect(pickFilter);
  pickFilter.connect(pickGain);
  pickGain.connect(delay);

  delay.connect(damp);
  damp.connect(feedback);
  feedback.connect(delay);
  damp.connect(output);
  output.connect(dest);
  tone(ctx, dest, t, {
    type: "sine",
    freq: freq * 2,
    peak: 0.12,
    attack: 0.001,
    decay: decay * 0.35,
  });
}
