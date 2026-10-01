export function rand(min = 0, max = 1): number {
  return min + Math.random() * (max - min);
}

export function randInt(min: number, max: number): number {
  return Math.floor(rand(min, max + 1));
}

export function choice<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function midiToName(midi: number): string {
  const n = NOTE_NAMES[((midi % 12) + 12) % 12];
  const o = Math.floor(midi / 12) - 1;
  return `${n}${o}`;
}

export const SCALE_INTERVALS: Record<string, readonly number[]> = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

export function scaleMidi(
  rootMidi: number,
  intervals: readonly number[],
  octaves: number,
): number[] {
  const notes: number[] = [];
  for (let o = 0; o < octaves; o++) {
    for (const i of intervals) notes.push(rootMidi + o * 12 + i);
  }
  return notes;
}

export function nameToMidi(name: string): number | null {
  const match = name.trim().match(/^([A-G])([#b]?)(-?\d)$/i);
  if (!match) return null;
  const letter = match[1]!.toUpperCase();
  const acc = match[2];
  const oct = Number(match[3]);
  const base: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  let pc = base[letter];
  if (pc == null) return null;
  if (acc === "#") pc += 1;
  if (acc === "b") pc -= 1;
  return (oct + 1) * 12 + ((pc + 12) % 12);
}

export function snapToScale(midi: number, rootPc: number, intervals: readonly number[]): number {
  const pc = ((midi % 12) + 12) % 12;
  const allowed = intervals.map((i) => (rootPc + i) % 12);
  let best = allowed[0] ?? 0;
  let bestDist = 12;
  for (const a of allowed) {
    const d = Math.min((pc - a + 12) % 12, (a - pc + 12) % 12);
    if (d < bestDist) {
      bestDist = d;
      best = a;
    }
  }
  const base = midi - pc;
  let snapped = base + best;
  if (snapped - midi > 6) snapped -= 12;
  if (midi - snapped > 6) snapped += 12;
  return snapped;
}

export function clampBars(value: number): number {
  return Math.min(16, Math.max(4, Math.round(value)));
}

export function envGain(
  gain: GainNode,
  time: number,
  peak: number,
  attack: number,
  decay: number,
  sustainTime = 0,
): void {
  const p = Math.max(peak, 0.0001);
  const a = Math.max(attack, 0.001);
  const d = Math.max(decay, 0.01);
  gain.gain.cancelScheduledValues(time);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(p, time + a);
  if (sustainTime > 0) {
    gain.gain.setValueAtTime(p, time + a + sustainTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + a + sustainTime + d);
  } else {
    gain.gain.exponentialRampToValueAtTime(0.0001, time + a + d);
  }
}

export function createNoiseBuffer(ctx: BaseAudioContext, seconds = 1.6): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function startNoise(
  ctx: BaseAudioContext,
  time: number,
  duration: number,
): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, Math.max(duration + 0.05, 0.2));
  src.loop = true;
  src.start(time);
  src.stop(time + duration + 0.04);
  return src;
}

export function makeDrive(ctx: BaseAudioContext, amount: number): WaveShaperNode {
  const shaper = ctx.createWaveShaper();
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount);
  }
  shaper.curve = curve;
  shaper.oversample = "2x";
  return shaper;
}

export function tone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  opts: {
    type?: OscillatorType;
    freq: number;
    endFreq?: number;
    pitchDecay?: number;
    peak: number;
    attack?: number;
    decay: number;
    sustain?: number;
    detune?: number;
  },
): OscillatorNode {
  const osc = ctx.createOscillator();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(Math.max(20, opts.freq), time);
  if (opts.endFreq != null) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, opts.endFreq),
      time + Math.min(opts.decay, opts.pitchDecay ?? opts.decay),
    );
  }
  if (opts.detune) osc.detune.setValueAtTime(opts.detune, time);
  const g = ctx.createGain();
  envGain(g, time, opts.peak, opts.attack ?? 0.004, opts.decay, opts.sustain ?? 0);
  osc.connect(g);
  g.connect(dest);
  osc.start(time);
  osc.stop(time + (opts.attack ?? 0.004) + (opts.sustain ?? 0) + opts.decay + 0.03);
  return osc;
}

export function filteredNoise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  opts: {
    type: BiquadFilterType;
    freq: number;
    q?: number;
    peak: number;
    attack?: number;
    decay: number;
    pan?: number;
  },
): void {
  const noise = startNoise(ctx, time, opts.attack ?? 0.002 + opts.decay + 0.05);
  const filter = ctx.createBiquadFilter();
  filter.type = opts.type;
  filter.frequency.setValueAtTime(opts.freq, time);
  filter.Q.value = opts.q ?? 0.7;
  const g = ctx.createGain();
  envGain(g, time, opts.peak, opts.attack ?? 0.002, opts.decay);
  if (opts.pan != null && "createStereoPanner" in ctx) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = opts.pan;
    noise.connect(filter);
    filter.connect(g);
    g.connect(panner);
    panner.connect(dest);
  } else {
    noise.connect(filter);
    filter.connect(g);
    g.connect(dest);
  }
}

export function metallicNoise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  freqs: number[],
  peak: number,
  decay: number,
  q = 7,
): void {
  const noise = startNoise(ctx, time, decay + 0.08);
  const mix = ctx.createGain();
  envGain(mix, time, peak, 0.0015, decay);
  mix.connect(dest);
  for (const freq of freqs) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = freq;
    bp.Q.value = q;
    noise.connect(bp);
    bp.connect(mix);
  }
}

export function normalizeBuffer(buffer: AudioBuffer, peak = 0.92): void {
  let max = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i] ?? 0);
      if (a > max) max = a;
    }
  }
  if (max < 1e-5) return;
  const g = peak / max;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] = (data[i] ?? 0) * g;
  }
}

export function extractPeaks(buffer: AudioBuffer, bars = 96): number[] {
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const peaks = new Array<number>(bars).fill(0);
  const spb = Math.max(1, Math.floor(left.length / bars));
  for (let i = 0; i < bars; i++) {
    let max = 0;
    const start = i * spb;
    const end = Math.min(left.length, start + spb);
    for (let j = start; j < end; j++) {
      const v = Math.max(Math.abs(left[j] ?? 0), Math.abs(right[j] ?? 0));
      if (v > max) max = v;
    }
    peaks[i] = max;
  }
  return peaks;
}

export function slug(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("#", "s")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/(^-|-$)/g, "");
}
