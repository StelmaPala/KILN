import {
  choice,
  filteredNoise,
  makeDrive,
  metallicNoise,
  midiToFreq,
  midiToName,
  rand,
  randInt,
  tone,
} from "./dsp";
import { renderSample, wrapSample, type RenderedSample } from "./engine";

export const DRUM_TYPES = [
  { id: "kick", label: "Kick" },
  { id: "808", label: "808" },
  { id: "snare", label: "Snare" },
  { id: "clap", label: "Clap" },
  { id: "perc", label: "Perc" },
  { id: "tom", label: "Tom" },
  { id: "hihat", label: "Hihat" },
  { id: "crash", label: "Crash" },
  { id: "openhat", label: "Open Hihat" },
  { id: "zap", label: "Zap" },
  { id: "rim", label: "Rim shot" },
  { id: "cowbell", label: "Cowbell" },
] as const;

export type DrumType = (typeof DRUM_TYPES)[number]["id"];

export async function generateDrum(type: DrumType): Promise<RenderedSample> {
  const long808 = type === "808" && Math.random() < 0.25;
  const duration = drumDuration(type, long808);
  let pitchHz: number | null = null;
  const buffer = await renderSample(
    duration,
    (ctx, dest) => {
      pitchHz = synthDrum(type, ctx, dest, 0, long808);
    },
    {
      masterGain: 0.58,
      compressor: { threshold: -7, knee: 9, ratio: 2.5, attack: 0.012, release: 0.09 },
    },
  );
  const label = DRUM_TYPES.find((d) => d.id === type)?.label ?? type;
  return wrapSample(buffer, {
    title: long808 ? "808 Long" : label,
    subtitle: pitchHz ? midiToName(Math.round(69 + 12 * Math.log2(pitchHz / 440))) : "Atonal",
    filename: `kiln-${type}${long808 ? "-long" : ""}-${Math.floor(Math.random() * 0xffff)
      .toString(16)
      .padStart(4, "0")}.wav`,
  });
}

function drumDuration(type: DrumType, long808 = false): number {
  switch (type) {
    case "kick":
      return rand(0.42, 0.62);
    case "808":
      return long808 ? rand(4.8, 5.2) : rand(1.6, 1.75);
    case "snare":
      return rand(0.3, 0.48);
    case "clap":
      return rand(0.24, 0.38);
    case "perc":
      return rand(0.1, 0.2);
    case "tom":
      return rand(0.24, 0.44);
    case "hihat":
      return rand(0.055, 0.1);
    case "crash":
      return rand(1.2, 1.9);
    case "openhat":
      return rand(0.28, 0.5);
    case "zap":
      return rand(0.16, 0.28);
    case "rim":
      return rand(0.08, 0.14);
    case "cowbell":
      return rand(0.36, 0.58);
  }
}

function synthDrum(
  type: DrumType,
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  long808 = false,
): number | null {
  switch (type) {
    case "kick":
      return kick(ctx, dest, t);
    case "808":
      return bass808(ctx, dest, t, long808);
    case "snare":
      return snare(ctx, dest, t);
    case "clap":
      return clap(ctx, dest, t);
    case "perc":
      return perc(ctx, dest, t);
    case "tom":
      return tom(ctx, dest, t);
    case "hihat":
      return hat(ctx, dest, t, "closed");
    case "crash":
      return crash(ctx, dest, t);
    case "openhat":
      return hat(ctx, dest, t, "open");
    case "zap":
      return zap(ctx, dest, t);
    case "rim":
      return rim(ctx, dest, t);
    case "cowbell":
      return cowbell(ctx, dest, t);
  }
}

function bass808(ctx: BaseAudioContext, dest: AudioNode, t: number, long = false): number {
  const midi = randInt(29, 34);
  const fundamental = midiToFreq(midi);
  const pitchDrop = rand(0.035, 0.075);
  const decay = long ? rand(0.58, 0.82) : rand(0.42, 0.68);
  const sustain = long ? rand(2.5, 3.9) : rand(0.45, 0.82);
  const bodyDrive = makeDrive(ctx, rand(1.08, 1.24));
  bodyDrive.connect(dest);
  tone(ctx, bodyDrive, t, {
    type: "sine",
    freq: fundamental * rand(2.2, 2.8),
    endFreq: fundamental,
    pitchDecay: pitchDrop,
    peak: 1.1,
    attack: 0.0015,
    decay,
    sustain,
  });
  tone(ctx, bodyDrive, t, {
    type: "triangle",
    freq: fundamental * 2.02,
    endFreq: fundamental * 2,
    pitchDecay: pitchDrop,
    peak: 0.1,
    attack: 0.001,
    decay: rand(0.12, 0.18),
  });
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(3000, 5200),
    peak: rand(0.18, 0.26),
    decay: rand(0.004, 0.009),
  });
  return fundamental;
}

function perc(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const base = rand(720, 1150);
  const bodyDecay = rand(0.045, 0.085);
  tone(ctx, dest, t, {
    type: "triangle",
    freq: base * rand(1.45, 1.8),
    endFreq: base,
    peak: rand(0.38, 0.52),
    attack: 0.001,
    decay: bodyDecay,
  });
  tone(ctx, dest, t, {
    type: "sine",
    freq: base * rand(0.48, 0.72),
    endFreq: base * 0.62,
    peak: rand(0.14, 0.22),
    attack: 0.001,
    decay: bodyDecay * 1.5,
  });
  filteredNoise(ctx, dest, t, {
    type: "bandpass",
    freq: rand(3200, 5600),
    q: rand(1.2, 2.4),
    peak: rand(0.12, 0.22),
    decay: rand(0.006, 0.012),
  });
  return base;
}

function tom(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const pitch = rand(90, 190);
  const decay = rand(0.2, 0.38);
  tone(ctx, dest, t, {
    type: "sine",
    freq: pitch * rand(1.8, 2.05),
    endFreq: pitch,
    pitchDecay: rand(0.035, 0.07),
    peak: rand(0.78, 0.98),
    attack: 0.0015,
    decay,
  });
  tone(ctx, dest, t, {
    type: "sine",
    freq: pitch * 2.01,
    endFreq: pitch * 2,
    pitchDecay: 0.05,
    peak: rand(0.1, 0.18),
    attack: 0.001,
    decay: rand(0.05, 0.09),
  });
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(2200, 3800),
    peak: rand(0.16, 0.24),
    decay: rand(0.006, 0.014),
  });
  return pitch;
}

function kick(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const fundamental = rand(48, 60);
  const bodyDecay = rand(0.18, 0.3);
  tone(ctx, dest, t, {
    type: "sine",
    freq: fundamental * rand(2.3, 2.8),
    endFreq: fundamental,
    pitchDecay: rand(0.028, 0.05),
    peak: 1.08,
    attack: 0.001,
    decay: bodyDecay,
  });
  tone(ctx, dest, t, {
    type: "triangle",
    freq: fundamental * 2.15,
    endFreq: fundamental * 1.55,
    pitchDecay: 0.035,
    peak: 0.16,
    attack: 0.001,
    decay: rand(0.035, 0.06),
  });
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(2600, 4800),
    peak: rand(0.28, 0.4),
    decay: rand(0.004, 0.009),
  });
  return fundamental;
}

function snare(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const body = rand(175, 215);
  tone(ctx, dest, t, {
    type: "triangle",
    freq: body * 1.08,
    endFreq: body,
    pitchDecay: 0.025,
    peak: rand(0.32, 0.42),
    attack: 0.001,
    decay: rand(0.08, 0.12),
  });
  tone(ctx, dest, t, {
    type: "sine",
    freq: body * 0.52,
    peak: rand(0.08, 0.13),
    attack: 0.001,
    decay: rand(0.07, 0.11),
  });
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(4200, 6200),
    peak: rand(0.3, 0.42),
    decay: rand(0.006, 0.012),
  });
  filteredNoise(ctx, dest, t, {
    type: "bandpass",
    freq: rand(1600, 2500),
    q: rand(0.8, 1.25),
    peak: rand(0.46, 0.6),
    decay: rand(0.11, 0.19),
    pan: rand(-0.08, 0.08),
  });
  return body;
}

function clap(ctx: BaseAudioContext, dest: AudioNode, t: number): null {
  const offsets = [0, rand(0.009, 0.012), rand(0.019, 0.025)];
  offsets.forEach((off, i) => {
    filteredNoise(ctx, dest, t + off, {
      type: "bandpass",
      freq: rand(1100, 1900),
      q: rand(0.7, 1.15),
      peak: i === 0 ? rand(0.68, 0.82) : rand(0.32, 0.48),
      decay: i === offsets.length - 1 ? rand(0.13, 0.2) : rand(0.014, 0.024),
      pan: i === 1 ? rand(-0.12, 0.12) : 0,
    });
  });
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(3600, 5200),
    peak: rand(0.12, 0.2),
    decay: rand(0.018, 0.035),
  });
  return null;
}

function hat(ctx: BaseAudioContext, dest: AudioNode, t: number, mode: "closed" | "open"): null {
  const decay = mode === "closed" ? rand(0.035, 0.07) : rand(0.24, 0.44);
  const freqs =
    mode === "closed"
      ? [4200, 6100, 7900, 10200, 12700].map((freq) => freq * rand(0.97, 1.03))
      : [3100, 4500, 6900, 9100, 11800, 14600].map((freq) => freq * rand(0.97, 1.03));
  const toneLevel = mode === "closed" ? rand(0.34, 0.44) : rand(0.27, 0.38);
  metallicNoise(ctx, dest, t, freqs, toneLevel, decay, rand(5.5, 8));
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: mode === "closed" ? 7600 : 5700,
    peak: mode === "closed" ? 0.15 : 0.18,
    decay: decay * 0.62,
  });
  return null;
}

function crash(ctx: BaseAudioContext, dest: AudioNode, t: number): null {
  const decay = rand(1.1, 1.75);
  const frequencies = [330, 510, 790, 1250, 1900, 2850, 4200, 6100, 8700, 11800].map(
    (freq) => freq * rand(0.965, 1.035),
  );
  metallicNoise(ctx, dest, t, frequencies, 0.35, decay, rand(4.5, 6.5));
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(1900, 2600),
    peak: 0.2,
    decay: decay * 0.82,
    pan: -0.18,
  });
  filteredNoise(ctx, dest, t, {
    type: "highpass",
    freq: rand(3600, 4900),
    peak: 0.16,
    decay,
    pan: 0.2,
  });
  return null;
}

function zap(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const start = rand(1400, 3200);
  const end = rand(80, 220);
  const decay = rand(0.12, 0.24);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 6;
  filter.frequency.setValueAtTime(start * 1.4, t);
  filter.frequency.exponentialRampToValueAtTime(end * 3, t + decay);
  filter.connect(dest);
  tone(ctx, filter, t, {
    type: choice(["square", "sawtooth"] as const),
    freq: start,
    endFreq: end,
    peak: 0.7,
    attack: 0.002,
    decay,
  });
  tone(ctx, dest, t, {
    type: "sine",
    freq: start * 0.5,
    endFreq: end,
    peak: 0.22,
    decay: decay * 0.8,
  });
  return end;
}

function rim(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const frequency = rand(850, 1150);
  tone(ctx, dest, t, {
    type: "sine",
    freq: frequency,
    endFreq: rand(600, 780),
    pitchDecay: 0.012,
    peak: 0.46,
    attack: 0.001,
    decay: rand(0.022, 0.038),
  });
  tone(ctx, dest, t, {
    type: "triangle",
    freq: rand(1750, 2350),
    peak: 0.17,
    decay: 0.012,
  });
  filteredNoise(ctx, dest, t, {
    type: "bandpass",
    freq: rand(2400, 3800),
    q: 1.6,
    peak: 0.28,
    decay: 0.012,
  });
  return frequency;
}

function cowbell(ctx: BaseAudioContext, dest: AudioNode, t: number): number {
  const f1 = rand(520, 560);
  const f2 = rand(780, 845);
  const decay = rand(0.32, 0.52);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 700;
  bp.Q.value = 2.2;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 220;
  bp.connect(hp);
  hp.connect(dest);
  tone(ctx, bp, t, {
    type: "square",
    freq: f1,
    peak: 0.28,
    attack: 0.002,
    decay,
  });
  tone(ctx, bp, t, {
    type: "square",
    freq: f2,
    peak: 0.24,
    attack: 0.002,
    decay: decay * 0.92,
  });
  filteredNoise(ctx, dest, t, {
    type: "bandpass",
    freq: 2400,
    q: 2,
    peak: 0.08,
    decay: 0.04,
  });
  return f1;
}
