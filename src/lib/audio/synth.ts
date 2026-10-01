import { getAnalyser } from "./engine";

export type SynthWavetableId =
  | "saw"
  | "square"
  | "triangle"
  | "sine"
  | "neon"
  | "warm"
  | "glass"
  | "vocal"
  | "hollow"
  | "pulse"
  | "brass"
  | "organ"
  | "reed"
  | "metal"
  | "bell"
  | "noise";
export type SynthClassicWaveform = "saw" | "square" | "triangle" | "sine";
export type SynthNoiseProfile =
  "white" | "pink" | "brown" | "blue" | "organ" | "arp" | "jp" | "juno";
export type SynthOscillatorMode = "classic" | "wavetable" | "noise";
export type SynthFilterType = "lowpass" | "ladder" | "highpass" | "bandpass";
export type SynthLfoTarget = "pitch" | "filter" | "both";
export type SynthUnison = 1 | 2 | 4 | 6;

export type SynthParams = {
  wavetableA: SynthWavetableId;
  wavetableB: SynthWavetableId;
  oscillatorModeA: SynthOscillatorMode;
  oscillatorModeB: SynthOscillatorMode;
  classicWaveA: SynthClassicWaveform;
  classicWaveB: SynthClassicWaveform;
  noiseA: SynthNoiseProfile;
  noiseB: SynthNoiseProfile;
  oscBEnabled: boolean;
  filterEnabled: boolean;
  lfoEnabled: boolean;
  distortionEnabled: boolean;
  distortionAmount: number;
  distortionMix: number;
  chorusEnabled: boolean;
  chorusRate: number;
  chorusDepth: number;
  chorusMix: number;
  phaserEnabled: boolean;
  phaserRate: number;
  phaserDepth: number;
  phaserMix: number;
  delayEnabled: boolean;
  delayTone: number;
  reverbEnabled: boolean;
  reverbDecay: number;
  reverbTone: number;
  reverbPreDelay: number;
  morphA: number;
  morphB: number;
  oscMix: number;
  oscADetune: number;
  phaseA: number;
  phaseB: number;
  oscBTranspose: number;
  oscBDetune: number;
  unison: SynthUnison;
  unisonDetune: number;
  filterType: SynthFilterType;
  cutoff: number;
  resonance: number;
  filterEnv: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  attackA: number;
  decayA: number;
  sustainA: number;
  releaseA: number;
  attackB: number;
  decayB: number;
  sustainB: number;
  releaseB: number;
  lfoRate: number;
  lfoDepth: number;
  lfoTarget: SynthLfoTarget;
  delay: number;
  delayTime: number;
  delayFeedback: number;
  space: number;
  master: number;
};

export const SYNTH_WAVETABLES: readonly { id: SynthWavetableId; label: string }[] = [
  { id: "saw", label: "SAW" },
  { id: "square", label: "SQUARE" },
  { id: "triangle", label: "TRIANGLE" },
  { id: "sine", label: "SIN" },
  { id: "neon", label: "Neon Saw" },
  { id: "warm", label: "Warm Fold" },
  { id: "glass", label: "Glass Digital" },
  { id: "vocal", label: "Vocal Formant" },
  { id: "hollow", label: "Hollow Pulse" },
  { id: "pulse", label: "Pulse Core" },
  { id: "brass", label: "Brass Edge" },
  { id: "organ", label: "Tonewheel Organ" },
  { id: "reed", label: "Reed Formant" },
  { id: "metal", label: "Metal Bloom" },
  { id: "bell", label: "Shimmer Bell" },
  { id: "noise", label: "Harmonic Noise" },
];

export const SYNTH_NOISE_PROFILES: readonly { id: SynthNoiseProfile; label: string }[] = [
  { id: "white", label: "White" },
  { id: "pink", label: "Pink" },
  { id: "brown", label: "Brown" },
  { id: "blue", label: "Blue" },
  { id: "organ", label: "Organ" },
  { id: "arp", label: "ARP" },
  { id: "jp", label: "JP" },
  { id: "juno", label: "Juno" },
];

const MAX_PARTIALS = 32;
const TAU = Math.PI * 2;
type WavetableFrame = Float32Array;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normaliseFrame(values: number[]): Float32Array {
  const peak = Math.max(...values.map((value) => Math.abs(value)), 0.001);
  return Float32Array.from(values, (value) => value / peak);
}

export function sampleNoise(
  profile: SynthNoiseProfile,
  points = 128,
  sampleRate = 4096,
  seed = 0x4b494c4e,
): number[] {
  let state = seed >>> 0;
  let pink0 = 0;
  let pink1 = 0;
  let pink2 = 0;
  let pink3 = 0;
  let pink4 = 0;
  let pink5 = 0;
  let pink6 = 0;
  let brown = 0;
  let previousWhite = 0;
  let low = 0;
  let highLow = 0;
  const lowPassCoefficient = 1 - Math.exp((-TAU * 3200) / sampleRate);
  const highPassCoefficient = 1 - Math.exp((-TAU * 950) / sampleRate);
  state ||= 1;
  const values = new Array<number>(Math.max(1, points));
  for (let index = 0; index < values.length; index += 1) {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    const white = (state / 4294967295) * 2 - 1;
    pink0 = 0.99886 * pink0 + white * 0.0555179;
    pink1 = 0.99332 * pink1 + white * 0.0750759;
    pink2 = 0.969 * pink2 + white * 0.153852;
    pink3 = 0.8665 * pink3 + white * 0.3104856;
    pink4 = 0.55 * pink4 + white * 0.5329522;
    pink5 = -0.7616 * pink5 - white * 0.016898;
    const pinkValue =
      (pink0 + pink1 + pink2 + pink3 + pink4 + pink5 + pink6 + white * 0.5362) * 0.11;
    pink6 = white * 0.115926;
    brown = (brown + 0.02 * white) / 1.02;
    low += lowPassCoefficient * (white - low);
    highLow += highPassCoefficient * (white - highLow);
    const blue = white - previousWhite;
    previousWhite = white;
    let value: number;
    switch (profile) {
      case "white":
        value = white;
        break;
      case "pink":
        value = pinkValue;
        break;
      case "brown":
        value = brown * 3.5;
        break;
      case "blue":
        value = blue * 0.72;
        break;
      case "organ":
        value = low * 1.45;
        break;
      case "arp":
        value = (white * 0.36 + (white - highLow) * 0.64) * 0.82;
        break;
      case "jp":
        value = (white * 0.58 + blue * 0.42) * 0.78;
        break;
      case "juno":
        value = (pinkValue * 0.78 + (white - highLow) * 0.22) * 1.05;
        break;
    }
    values[index] = value;
  }
  let peak = 0.001;
  for (const value of values) peak = Math.max(peak, Math.abs(value));
  return values.map((value) => value / peak);
}

function buildFrame(table: SynthWavetableId, position: number): WavetableFrame {
  const brightness = clamp(position, 0, 1);
  const values: number[] = [];
  for (let harmonic = 1; harmonic <= MAX_PARTIALS; harmonic += 1) {
    const odd = harmonic % 2 === 1;
    const rollOff = 1 / Math.pow(harmonic, 0.72 + brightness * 0.82);
    let amplitude = 0;
    switch (table) {
      case "neon":
        amplitude = rollOff * (0.92 + 0.08 * Math.cos(harmonic * 0.55));
        break;
      case "warm":
        amplitude = (odd ? 1 : 0.42) * rollOff * (1.1 - brightness * harmonic * 0.015);
        break;
      case "glass":
        amplitude = rollOff * (0.5 + brightness * 0.95) * (odd ? 1 : 0.7);
        if (harmonic % 5 === 0) amplitude *= 1.8;
        break;
      case "vocal": {
        const firstFormant = Math.exp(-Math.pow((harmonic - (3 + brightness * 2)) / 1.9, 2));
        const secondFormant = Math.exp(-Math.pow((harmonic - (8 + brightness * 5)) / 2.8, 2));
        amplitude = rollOff * (0.2 + firstFormant * 1.9 + secondFormant * 1.35);
        break;
      }
      case "hollow":
        amplitude = odd ? rollOff * (0.8 + brightness * 0.7) : rollOff * brightness * 0.14;
        if (harmonic === 3 || harmonic === 7) amplitude *= 1.5;
        break;
      case "saw":
        amplitude = 1 / harmonic;
        break;
      case "square":
        amplitude = odd ? 1 / harmonic : 0;
        break;
      case "triangle":
        amplitude = odd ? (harmonic % 4 === 1 ? 1 : -1) / Math.pow(harmonic, 2) : 0;
        break;
      case "sine":
        amplitude = harmonic === 1 ? 1.2 : 0;
        break;
      case "pulse":
        amplitude =
          harmonic === 1 ? 1.1 : harmonic % 2 === 1 ? rollOff * (0.38 + brightness * 0.48) : 0;
        break;
      case "brass":
        amplitude = odd ? rollOff * (1.15 + brightness * 0.65) : rollOff * 0.4;
        if (harmonic > 1 && harmonic < 9) amplitude *= 1.3;
        break;
      case "organ":
        amplitude = harmonic <= 12 ? (harmonic % 3 === 0 ? 0.56 : 1) / Math.sqrt(harmonic) : 0;
        break;
      case "reed":
        amplitude =
          rollOff *
          (0.22 + Math.exp(-Math.pow((harmonic - (4 + brightness * 4)) / 2.4, 2)) * 1.8) *
          (odd ? 1 : 0.72);
        break;
      case "metal":
        amplitude = harmonic === 1 ? 0.65 : 1 / Math.pow(harmonic, 0.6 + brightness * 0.3);
        if (harmonic % 4 === 0) amplitude *= 1.7;
        break;
      case "bell":
        amplitude = harmonic <= 20 ? 1 / Math.pow(harmonic, 0.45 + brightness * 0.4) : 0;
        if (harmonic === 2 || harmonic === 5 || harmonic === 9) amplitude *= 1.8;
        break;
      case "noise":
        amplitude = rollOff * (0.25 + ((harmonic * 17) % 11) / 12);
        break;
    }
    values.push(table === "triangle" ? amplitude : Math.max(0, amplitude));
  }
  return normaliseFrame(values);
}

const WAVETABLE_FRAMES = new Map<SynthWavetableId, WavetableFrame[]>(
  SYNTH_WAVETABLES.map(({ id }) => [
    id,
    [0, 0.33, 0.66, 1].map((position) => buildFrame(id, position)),
  ]),
);

function interpolatedFrame(table: SynthWavetableId, position: number): WavetableFrame {
  const frames = WAVETABLE_FRAMES.get(table) ?? [];
  if (frames.length === 0) return buildFrame("neon", position);
  const scaled = clamp(position, 0, 1) * (frames.length - 1);
  const lower = Math.floor(scaled);
  const upper = Math.min(frames.length - 1, lower + 1);
  const amount = scaled - lower;
  const first = frames[lower] ?? frames[0]!;
  const second = frames[upper] ?? first;
  return Float32Array.from(
    first,
    (value, index) => value + ((second[index] ?? value) - value) * amount,
  );
}

export function sampleWavetable(
  table: SynthWavetableId,
  position: number,
  points = 128,
  phaseDegrees = 0,
): number[] {
  if (table === "saw" || table === "square" || table === "triangle" || table === "sine") {
    const phaseOffset = clamp(phaseDegrees, 0, 360) / 360;
    return Array.from({ length: points }, (_, point) => {
      const phase = (point / points + phaseOffset) % 1;
      if (table === "saw") return phase * 2 - 1;
      if (table === "square") return phase < 0.5 ? 1 : -1;
      if (table === "triangle") return 1 - 4 * Math.abs(phase - 0.5);
      return Math.sin(phase * TAU);
    });
  }
  const frame = interpolatedFrame(table, position);
  const values: number[] = [];
  const phaseOffset = (clamp(phaseDegrees, 0, 360) / 360) * TAU;
  for (let point = 0; point < points; point += 1) {
    const phase = (point / points) * TAU + phaseOffset;
    let value = 0;
    for (let harmonic = 1; harmonic <= frame.length; harmonic += 1) {
      value += (frame[harmonic - 1] ?? 0) * Math.sin(phase * harmonic);
    }
    values.push(value);
  }
  const peak = Math.max(...values.map((value) => Math.abs(value)), 0.001);
  return values.map((value) => value / peak);
}

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

type SynthVoiceLayer = {
  oscillatorA: SynthOscillatorSource;
  oscillatorB: SynthOscillatorSource;
  oscGainA: GainNode;
  oscGainB: GainNode;
  oscLevelA: GainNode;
  oscLevelB: GainNode;
  filter: BiquadFilterNode;
  amp: GainNode;
  lfo: OscillatorNode;
  lfoPitch: GainNode;
  lfoFilter: GainNode;
  filterWet: GainNode;
  filterBypass: GainNode;
};

type SynthOscillatorSource = OscillatorNode | AudioBufferSourceNode;

type SynthVoice = {
  midi: number;
  layers: SynthVoiceLayer[];
  released: boolean;
};

type RecorderMessage = {
  left?: Float32Array;
  right?: Float32Array;
  stopped?: boolean;
};

const recordingWorkletLoads = new WeakMap<AudioContext, Promise<void>>();
const noiseBuffers = new WeakMap<AudioContext, Map<SynthNoiseProfile, AudioBuffer>>();

function isPitchOscillator(source: SynthOscillatorSource): source is OscillatorNode {
  return "setPeriodicWave" in source;
}

function loadRecordingWorklet(ctx: AudioContext): Promise<void> {
  const loaded = recordingWorkletLoads.get(ctx);
  if (loaded) return loaded;
  const moduleUrl = new URL("/kiln-recorder-processor.js", window.location.href).toString();
  const loading = ctx.audioWorklet.addModule(moduleUrl).catch((error: unknown) => {
    recordingWorkletLoads.delete(ctx);
    throw error;
  });
  recordingWorkletLoads.set(ctx, loading);
  return loading;
}

export class KilnSynthEngine {
  private readonly ctx: AudioContext;
  private readonly mix: GainNode;
  private readonly master: GainNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly distortion: WaveShaperNode;
  private readonly distortionDry: GainNode;
  private readonly distortionWet: GainNode;
  private readonly chorusInput: GainNode;
  private readonly chorusDelay: DelayNode;
  private readonly chorusDry: GainNode;
  private readonly chorusWet: GainNode;
  private readonly chorusLfo: OscillatorNode;
  private readonly chorusModulation: GainNode;
  private readonly phaserInput: GainNode;
  private readonly phaserDry: GainNode;
  private readonly phaserWet: GainNode;
  private readonly phaserStages: BiquadFilterNode[];
  private readonly phaserLfo: OscillatorNode;
  private readonly phaserModulation: GainNode;
  private readonly effectsOutput: GainNode;
  private readonly delay: DelayNode;
  private readonly delayFeedback: GainNode;
  private readonly delayToneFilter: BiquadFilterNode;
  private readonly delayWet: GainNode;
  private readonly delayPanner: StereoPannerNode;
  private readonly reverb: ConvolverNode;
  private readonly reverbPreDelay: DelayNode;
  private readonly reverbWet: GainNode;
  private readonly waves = new Map<string, PeriodicWave>();
  private readonly voices = new Map<number, SynthVoice>();
  private readonly pendingRelease = new Set<number>();
  private reverbUpdateTimer: ReturnType<typeof setTimeout> | null = null;
  private recordingProcessor: AudioWorkletNode | null = null;
  private recordingSilence: GainNode | null = null;
  private recordingChunks: [Float32Array, Float32Array][] = [];
  private recordingStopResolve: (() => void) | null = null;
  private recordingStarting = false;
  private params: SynthParams;
  private pitchBend = 0;
  private sustain = false;

  constructor(ctx: AudioContext, params: SynthParams) {
    this.ctx = ctx;
    this.params = params;
    this.mix = ctx.createGain();
    this.master = ctx.createGain();
    this.compressor = ctx.createDynamicsCompressor();
    this.distortion = ctx.createWaveShaper();
    this.distortionDry = ctx.createGain();
    this.distortionWet = ctx.createGain();
    this.chorusInput = ctx.createGain();
    this.chorusDelay = ctx.createDelay(0.1);
    this.chorusDry = ctx.createGain();
    this.chorusWet = ctx.createGain();
    this.chorusLfo = ctx.createOscillator();
    this.chorusModulation = ctx.createGain();
    this.phaserInput = ctx.createGain();
    this.phaserDry = ctx.createGain();
    this.phaserWet = ctx.createGain();
    this.phaserStages = Array.from({ length: 4 }, (_, index) => {
      const stage = ctx.createBiquadFilter();
      stage.type = "allpass";
      stage.frequency.value = [350, 650, 1200, 2200][index]!;
      stage.Q.value = 0.7;
      return stage;
    });
    this.phaserLfo = ctx.createOscillator();
    this.phaserModulation = ctx.createGain();
    this.effectsOutput = ctx.createGain();
    this.delay = ctx.createDelay(1.2);
    this.delayFeedback = ctx.createGain();
    this.delayToneFilter = ctx.createBiquadFilter();
    this.delayWet = ctx.createGain();
    this.delayPanner = ctx.createStereoPanner();
    this.reverb = ctx.createConvolver();
    this.reverbPreDelay = ctx.createDelay(0.3);
    this.reverbWet = ctx.createGain();

    this.compressor.threshold.value = -12;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.16;
    this.distortion.oversample = "4x";
    this.chorusDelay.delayTime.value = 0.025;
    this.chorusLfo.type = "sine";
    this.phaserLfo.type = "sine";
    this.delayToneFilter.type = "lowpass";
    this.delayPanner.pan.value = 0.18;

    this.chorusLfo.connect(this.chorusModulation).connect(this.chorusDelay.delayTime);
    this.phaserLfo.connect(this.phaserModulation);
    for (const stage of this.phaserStages) this.phaserModulation.connect(stage.frequency);
    this.mix.connect(this.distortionDry).connect(this.chorusInput);
    this.mix.connect(this.distortion).connect(this.distortionWet).connect(this.chorusInput);
    this.chorusInput.connect(this.chorusDry).connect(this.phaserInput);
    this.chorusInput.connect(this.chorusDelay).connect(this.chorusWet).connect(this.phaserInput);
    this.phaserInput.connect(this.phaserDry).connect(this.effectsOutput);
    let phaserChain: AudioNode = this.phaserInput;
    for (const stage of this.phaserStages) phaserChain = phaserChain.connect(stage);
    phaserChain.connect(this.phaserWet).connect(this.effectsOutput);
    this.delay.connect(this.delayToneFilter).connect(this.delayFeedback);
    this.delayFeedback.connect(this.delay);
    this.delay.connect(this.delayWet).connect(this.delayPanner);
    this.reverb.buffer = this.createImpulseResponse(params.reverbDecay, params.reverbTone);
    this.effectsOutput.connect(this.master);
    this.effectsOutput.connect(this.delay);
    this.effectsOutput.connect(this.reverbPreDelay).connect(this.reverb);
    this.reverbPreDelay.delayTime.value = params.reverbPreDelay;
    this.delayPanner.connect(this.master);
    this.reverb.connect(this.reverbWet);
    this.reverbWet.connect(this.master);
    this.chorusLfo.start();
    this.phaserLfo.start();
    this.master.connect(this.compressor);
    this.compressor.connect(getAnalyser());
    this.distortion.curve = this.createDistortionCurve(params.distortionAmount);
    this.setParams(params);
  }

  async startRecording(): Promise<void> {
    if (this.recordingStarting || this.recordingProcessor)
      throw new Error("Nagrywanie jest już aktywne.");
    if (!this.ctx.audioWorklet) throw new Error("Ta przeglądarka nie obsługuje nagrywania audio.");
    this.recordingStarting = true;
    let processor: AudioWorkletNode | null = null;
    let silence: GainNode | null = null;
    let compressorConnected = false;
    try {
      await loadRecordingWorklet(this.ctx);
      processor = new AudioWorkletNode(this.ctx, "kiln-recorder-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
      });
      silence = this.ctx.createGain();
      silence.gain.value = 0;
      this.recordingChunks = [];
      processor.port.onmessage = (event: MessageEvent<RecorderMessage>) => {
        const { left, right, stopped } = event.data;
        if (left && right) this.recordingChunks.push([left, right]);
        if (stopped) this.recordingStopResolve?.();
      };
      this.compressor.connect(processor);
      compressorConnected = true;
      processor.connect(silence).connect(this.ctx.destination);
      this.recordingProcessor = processor;
      this.recordingSilence = silence;
    } catch (error) {
      if (processor && compressorConnected) this.compressor.disconnect(processor);
      processor?.disconnect();
      processor?.port.close();
      silence?.disconnect();
      throw error;
    } finally {
      this.recordingStarting = false;
    }
  }

  async stopRecording(): Promise<AudioBuffer> {
    const processor = this.recordingProcessor;
    if (!processor) throw new Error("Nagrywanie nie jest aktywne.");
    await new Promise<void>((resolve) => {
      this.recordingStopResolve = resolve;
      processor.port.postMessage({ type: "stop" });
    });
    this.clearRecordingNodes();
    const chunks = this.recordingChunks;
    this.recordingChunks = [];
    if (chunks.length === 0)
      throw new Error("Nagranie jest puste. Zagraj kilka dźwięków i spróbuj ponownie.");

    const length = chunks.reduce((total, [left]) => total + left.length, 0);
    if (length === 0) throw new Error("Nie udało się przechwycić próbek audio.");
    const buffer = this.ctx.createBuffer(2, length, this.ctx.sampleRate);
    const leftChannel = buffer.getChannelData(0);
    const rightChannel = buffer.getChannelData(1);
    let offset = 0;
    for (const [left, right] of chunks) {
      leftChannel.set(left, offset);
      rightChannel.set(right, offset);
      offset += left.length;
    }
    return buffer;
  }

  setParams(params: SynthParams): void {
    const previous = this.params;
    this.params = params;
    const now = this.ctx.currentTime;
    this.mix.gain.setTargetAtTime(0.9, now, 0.02);
    this.master.gain.setTargetAtTime(clamp(params.master, 0, 1), now, 0.02);
    if (previous.distortionAmount !== params.distortionAmount) {
      this.distortion.curve = this.createDistortionCurve(params.distortionAmount);
    }
    this.distortionDry.gain.setTargetAtTime(
      params.distortionEnabled ? 1 - params.distortionMix : 1,
      now,
      0.02,
    );
    this.distortionWet.gain.setTargetAtTime(
      params.distortionEnabled ? params.distortionMix : 0,
      now,
      0.02,
    );
    this.chorusLfo.frequency.setTargetAtTime(params.chorusRate, now, 0.03);
    this.chorusModulation.gain.setTargetAtTime(
      params.chorusEnabled ? params.chorusDepth * 0.004 : 0,
      now,
      0.03,
    );
    this.chorusDry.gain.setTargetAtTime(1, now, 0.02);
    this.chorusWet.gain.setTargetAtTime(params.chorusEnabled ? params.chorusMix : 0, now, 0.02);
    this.phaserLfo.frequency.setTargetAtTime(params.phaserRate, now, 0.03);
    this.phaserModulation.gain.setTargetAtTime(
      params.phaserEnabled ? params.phaserDepth * 700 : 0,
      now,
      0.03,
    );
    this.phaserDry.gain.setTargetAtTime(1, now, 0.02);
    this.phaserWet.gain.setTargetAtTime(params.phaserEnabled ? params.phaserMix : 0, now, 0.02);
    this.delay.delayTime.setTargetAtTime(clamp(params.delayTime, 0.03, 1.1), now, 0.02);
    this.delayToneFilter.frequency.setTargetAtTime(600 + params.delayTone * 17_400, now, 0.02);
    this.delayFeedback.gain.setTargetAtTime(
      params.delayEnabled ? clamp(params.delayFeedback, 0, 0.86) : 0,
      now,
      0.02,
    );
    this.delayWet.gain.setTargetAtTime(
      params.delayEnabled ? clamp(params.delay, 0, 1) * 0.55 : 0,
      now,
      0.02,
    );
    this.reverbWet.gain.setTargetAtTime(
      params.reverbEnabled ? clamp(params.space, 0, 1) * 0.5 : 0,
      now,
      0.02,
    );
    this.reverbPreDelay.delayTime.setTargetAtTime(clamp(params.reverbPreDelay, 0, 0.25), now, 0.02);
    if (previous.reverbDecay !== params.reverbDecay || previous.reverbTone !== params.reverbTone) {
      if (this.reverbUpdateTimer !== null) globalThis.clearTimeout(this.reverbUpdateTimer);
      this.reverbUpdateTimer = globalThis.setTimeout(() => {
        this.reverb.buffer = this.createImpulseResponse(params.reverbDecay, params.reverbTone);
        this.reverbUpdateTimer = null;
      }, 140);
    }

    for (const voice of this.voices.values()) {
      for (const [index, layer] of voice.layers.entries()) {
        this.applyPitchDetune(layer, index, voice.layers.length, now);
        if (
          previous.oscillatorModeA !== params.oscillatorModeA ||
          previous.classicWaveA !== params.classicWaveA ||
          previous.wavetableA !== params.wavetableA ||
          previous.morphA !== params.morphA ||
          previous.phaseA !== params.phaseA
        ) {
          if (isPitchOscillator(layer.oscillatorA))
            this.applyOscillatorWave(layer.oscillatorA, "A");
        }
        if (
          previous.oscillatorModeB !== params.oscillatorModeB ||
          previous.classicWaveB !== params.classicWaveB ||
          previous.wavetableB !== params.wavetableB ||
          previous.morphB !== params.morphB ||
          previous.phaseB !== params.phaseB
        ) {
          if (isPitchOscillator(layer.oscillatorB))
            this.applyOscillatorWave(layer.oscillatorB, "B");
        }
        layer.oscLevelA.gain.setTargetAtTime((1 - params.oscMix) * 0.72, now, 0.02);
        layer.oscLevelB.gain.setTargetAtTime(
          params.oscBEnabled ? params.oscMix * 0.72 : 0,
          now,
          0.02,
        );
        layer.filterWet.gain.setTargetAtTime(params.filterEnabled ? 1 : 0, now, 0.02);
        layer.filterBypass.gain.setTargetAtTime(params.filterEnabled ? 0 : 1, now, 0.02);
        layer.filter.type = params.filterType === "ladder" ? "lowpass" : params.filterType;
        layer.filter.frequency.setTargetAtTime(params.cutoff, now, 0.02);
        layer.filter.Q.setTargetAtTime(params.resonance, now, 0.02);
        layer.lfo.frequency.setTargetAtTime(params.lfoRate, now, 0.03);
        layer.lfoPitch.gain.setTargetAtTime(
          !params.lfoEnabled || params.lfoTarget === "filter" ? 0 : params.lfoDepth * 38,
          now,
          0.03,
        );
        layer.lfoFilter.gain.setTargetAtTime(
          !params.lfoEnabled || !params.filterEnabled || params.lfoTarget === "pitch"
            ? 0
            : params.lfoDepth * 4200,
          now,
          0.03,
        );
      }
    }
  }

  setPitchBend(value: number): void {
    this.pitchBend = clamp(value, -1, 1);
    const now = this.ctx.currentTime;
    for (const voice of this.voices.values()) {
      for (const [index, layer] of voice.layers.entries()) {
        this.applyPitchDetune(layer, index, voice.layers.length, now);
      }
    }
  }

  setSustain(enabled: boolean): void {
    if (this.sustain === enabled) return;
    this.sustain = enabled;
    if (!enabled) {
      const queued = [...this.pendingRelease];
      this.pendingRelease.clear();
      for (const midi of queued) this.noteOff(midi);
    }
  }

  noteOn(midi: number, velocity = 0.82): void {
    this.noteOff(midi, 0.015);
    this.pendingRelease.delete(midi);
    const now = this.ctx.currentTime;
    const layers: SynthVoiceLayer[] = [];
    const unisonCount = this.params.unison;
    for (let index = 0; index < unisonCount; index += 1) {
      const spread = this.unisonSpread(index, unisonCount);
      const oscillatorA = this.createOscillatorSource("A");
      const oscillatorB = this.createOscillatorSource("B");
      const oscGainA = this.ctx.createGain();
      const oscGainB = this.ctx.createGain();
      const oscLevelA = this.ctx.createGain();
      const oscLevelB = this.ctx.createGain();
      const oscillatorMix = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      const amp = this.ctx.createGain();
      const filterWet = this.ctx.createGain();
      const filterBypass = this.ctx.createGain();
      const lfo = this.ctx.createOscillator();
      const lfoPitch = this.ctx.createGain();
      const lfoFilter = this.ctx.createGain();

      const frequency = midiToFrequency(midi);
      if (isPitchOscillator(oscillatorA)) {
        oscillatorA.frequency.value = frequency;
        oscillatorA.detune.value = this.params.oscADetune + spread + this.pitchBend * 200;
      }
      if (isPitchOscillator(oscillatorB)) {
        oscillatorB.frequency.value = frequency;
        oscillatorB.detune.value =
          this.params.oscBTranspose * 100 + this.params.oscBDetune + spread + this.pitchBend * 200;
      }
      oscLevelA.gain.value = (1 - this.params.oscMix) * 0.72;
      oscLevelB.gain.value = this.params.oscBEnabled ? this.params.oscMix * 0.72 : 0;
      filter.type = this.params.filterType === "ladder" ? "lowpass" : this.params.filterType;
      filter.frequency.value = this.filterStartFrequency();
      filter.Q.value = this.params.resonance;
      filterWet.gain.value = this.params.filterEnabled ? 1 : 0;
      filterBypass.gain.value = this.params.filterEnabled ? 0 : 1;

      const peak = clamp(velocity, 0.05, 1) / Math.sqrt(unisonCount);
      const attackA = Math.max(0.003, this.params.attackA ?? this.params.attack);
      const decayA = Math.max(0.01, this.params.decayA ?? this.params.decay);
      const sustainA = clamp(this.params.sustainA ?? this.params.sustain, 0, 1);
      const attackB = Math.max(0.003, this.params.attackB ?? this.params.attack);
      const decayB = Math.max(0.01, this.params.decayB ?? this.params.decay);
      const sustainB = clamp(this.params.sustainB ?? this.params.sustain, 0, 1);
      oscGainA.gain.setValueAtTime(0, now);
      oscGainA.gain.linearRampToValueAtTime(peak, now + attackA);
      oscGainA.gain.linearRampToValueAtTime(peak * sustainA, now + attackA + decayA);
      oscGainB.gain.setValueAtTime(0, now);
      oscGainB.gain.linearRampToValueAtTime(peak, now + attackB);
      oscGainB.gain.linearRampToValueAtTime(peak * sustainB, now + attackB + decayB);
      amp.gain.setValueAtTime(1, now);

      const attack = Math.max(attackA, attackB);
      const decay = Math.max(decayA, decayB);
      const filterPeak = this.filterPeakFrequency();
      filter.frequency.setValueAtTime(this.filterStartFrequency(), now);
      filter.frequency.linearRampToValueAtTime(filterPeak, now + attack);
      filter.frequency.linearRampToValueAtTime(this.params.cutoff, now + attack + decay);
      lfo.frequency.value = this.params.lfoRate;
      lfoPitch.gain.value =
        !this.params.lfoEnabled || this.params.lfoTarget === "filter"
          ? 0
          : this.params.lfoDepth * 38;
      lfoFilter.gain.value =
        !this.params.lfoEnabled || !this.params.filterEnabled || this.params.lfoTarget === "pitch"
          ? 0
          : this.params.lfoDepth * 4200;

      oscillatorA.connect(oscGainA).connect(oscLevelA).connect(oscillatorMix);
      oscillatorB.connect(oscGainB).connect(oscLevelB).connect(oscillatorMix);
      oscillatorMix.connect(filter).connect(filterWet).connect(amp).connect(this.mix);
      oscillatorMix.connect(filterBypass).connect(amp);
      lfo.connect(lfoPitch);
      if (isPitchOscillator(oscillatorA)) lfoPitch.connect(oscillatorA.detune);
      if (isPitchOscillator(oscillatorB)) lfoPitch.connect(oscillatorB.detune);
      lfo.connect(lfoFilter).connect(filter.frequency);
      oscillatorA.start(now);
      oscillatorB.start(now);
      lfo.start(now);
      layers.push({
        oscillatorA,
        oscillatorB,
        oscGainA,
        oscGainB,
        oscLevelA,
        oscLevelB,
        filter,
        amp,
        lfo,
        lfoPitch,
        lfoFilter,
        filterWet,
        filterBypass,
      });
    }
    this.voices.set(midi, { midi, layers, released: false });
  }

  noteOff(midi: number, releaseOverride?: number): void {
    const voice = this.voices.get(midi);
    if (!voice || voice.released) return;
    if (this.sustain && releaseOverride === undefined) {
      this.pendingRelease.add(midi);
      return;
    }
    this.pendingRelease.delete(midi);
    voice.released = true;
    const now = this.ctx.currentTime;
    const releaseA = Math.max(
      0.025,
      releaseOverride ?? this.params.releaseA ?? this.params.release,
    );
    const releaseB = Math.max(
      0.025,
      releaseOverride ?? this.params.releaseB ?? this.params.release,
    );
    for (const layer of voice.layers) {
      layer.oscGainA.gain.cancelScheduledValues(now);
      layer.oscGainA.gain.setValueAtTime(Math.max(0.001, layer.oscGainA.gain.value), now);
      layer.oscGainA.gain.linearRampToValueAtTime(0, now + releaseA);
      layer.oscGainB.gain.cancelScheduledValues(now);
      layer.oscGainB.gain.setValueAtTime(Math.max(0.001, layer.oscGainB.gain.value), now);
      layer.oscGainB.gain.linearRampToValueAtTime(0, now + releaseB);
      try {
        layer.oscillatorA.stop(now + Math.max(releaseA, releaseB) + 0.04);
        layer.oscillatorB.stop(now + Math.max(releaseA, releaseB) + 0.04);
        layer.lfo.stop(now + Math.max(releaseA, releaseB) + 0.04);
      } catch {
        /* A voice may already be stopping during a fast retrigger. */
      }
    }
    globalThis.setTimeout(
      () => {
        if (this.voices.get(midi) === voice) this.voices.delete(midi);
      },
      (Math.max(releaseA, releaseB) + 0.12) * 1000,
    );
  }

  stopAll(): void {
    for (const voice of this.voices.values()) {
      for (const layer of voice.layers) {
        try {
          layer.oscillatorA.stop();
          layer.oscillatorB.stop();
          layer.lfo.stop();
        } catch {
          /* A voice may already have stopped. */
        }
        layer.oscillatorA.disconnect();
        layer.oscillatorB.disconnect();
        layer.oscLevelA.disconnect();
        layer.oscLevelB.disconnect();
        layer.amp.disconnect();
      }
    }
    this.voices.clear();
    this.pendingRelease.clear();
  }

  dispose(): void {
    this.stopAll();
    if (this.reverbUpdateTimer !== null) globalThis.clearTimeout(this.reverbUpdateTimer);
    this.clearRecordingNodes();
    this.recordingChunks = [];
    this.mix.disconnect();
    this.master.disconnect();
    this.compressor.disconnect();
    this.chorusLfo.stop();
    this.phaserLfo.stop();
    this.distortion.disconnect();
    this.distortionDry.disconnect();
    this.distortionWet.disconnect();
    this.chorusInput.disconnect();
    this.chorusDelay.disconnect();
    this.chorusDry.disconnect();
    this.chorusWet.disconnect();
    this.chorusLfo.disconnect();
    this.chorusModulation.disconnect();
    this.phaserInput.disconnect();
    this.phaserDry.disconnect();
    this.phaserWet.disconnect();
    this.phaserLfo.disconnect();
    this.phaserModulation.disconnect();
    for (const stage of this.phaserStages) stage.disconnect();
    this.effectsOutput.disconnect();
    this.delay.disconnect();
    this.delayFeedback.disconnect();
    this.delayToneFilter.disconnect();
    this.delayWet.disconnect();
    this.delayPanner.disconnect();
    this.reverb.disconnect();
    this.reverbPreDelay.disconnect();
    this.reverbWet.disconnect();
    this.waves.clear();
  }

  private getOscillatorWave(oscillator: "A" | "B"): PeriodicWave {
    const isA = oscillator === "A";
    const table = isA
      ? this.params.oscillatorModeA === "classic"
        ? this.params.classicWaveA
        : this.params.wavetableA
      : this.params.oscillatorModeB === "classic"
        ? this.params.classicWaveB
        : this.params.wavetableB;
    const position = isA ? this.params.morphA : this.params.morphB;
    const phase = isA ? this.params.phaseA : this.params.phaseB;
    return this.getWave(table, position, phase);
  }

  private getNoiseBuffer(profile: SynthNoiseProfile): AudioBuffer {
    let buffers = noiseBuffers.get(this.ctx);
    if (!buffers) {
      buffers = new Map();
      noiseBuffers.set(this.ctx, buffers);
    }
    const cached = buffers.get(profile);
    if (cached) return cached;
    const sampleCount = Math.floor(this.ctx.sampleRate * 2);
    const samples = sampleNoise(
      profile,
      sampleCount,
      this.ctx.sampleRate,
      Math.floor(Math.random() * 0xffffffff),
    );
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    buffer.copyToChannel(Float32Array.from(samples), 0);
    buffers.set(profile, buffer);
    return buffer;
  }

  private createOscillatorSource(which: "A" | "B"): SynthOscillatorSource {
    const isA = which === "A";
    const mode = isA ? this.params.oscillatorModeA : this.params.oscillatorModeB;
    if (mode === "noise") {
      const source = this.ctx.createBufferSource();
      source.buffer = this.getNoiseBuffer(isA ? this.params.noiseA : this.params.noiseB);
      source.loop = true;
      return source;
    }
    const oscillator = this.ctx.createOscillator();
    this.applyOscillatorWave(oscillator, which);
    return oscillator;
  }

  private applyOscillatorWave(oscillator: OscillatorNode, which: "A" | "B"): void {
    const isA = which === "A";
    const mode = isA ? this.params.oscillatorModeA : this.params.oscillatorModeB;
    if (mode === "noise") return;
    const phase = isA ? this.params.phaseA : this.params.phaseB;
    if (mode === "classic" && Math.abs(phase % 360) < 0.001) {
      const wave = isA ? this.params.classicWaveA : this.params.classicWaveB;
      oscillator.type =
        wave === "saw"
          ? "sawtooth"
          : wave === "square"
            ? "square"
            : wave === "triangle"
              ? "triangle"
              : "sine";
      return;
    }
    oscillator.setPeriodicWave(this.getOscillatorWave(which));
  }

  private createDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 2048;
    const curve = new Float32Array(samples);
    const drive = 1 + clamp(amount, 0, 100) * 0.24;
    for (let index = 0; index < samples; index += 1) {
      const x = (index * 2) / samples - 1;
      curve[index] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    return curve;
  }

  private getWave(table: SynthWavetableId, position: number, phaseDegrees: number): PeriodicWave {
    const phase = (clamp(phaseDegrees, 0, 360) / 360) * TAU;
    const key = `${table}:${position.toFixed(3)}:${phaseDegrees.toFixed(1)}`;
    const existing = this.waves.get(key);
    if (existing) return existing;
    const frame = interpolatedFrame(table, position);
    const real = new Float32Array(MAX_PARTIALS + 1);
    const imag = new Float32Array(MAX_PARTIALS + 1);
    for (let index = 0; index < frame.length; index += 1) {
      const harmonic = index + 1;
      const amplitude = frame[index] ?? 0;
      real[harmonic] = amplitude * Math.sin(harmonic * phase);
      imag[harmonic] = amplitude * Math.cos(harmonic * phase);
    }
    const wave = this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.waves.set(key, wave);
    return wave;
  }

  private unisonSpread(index: number, count: number): number {
    if (count <= 1) return 0;
    return (index / (count - 1) - 0.5) * this.params.unisonDetune;
  }

  private applyPitchDetune(
    layer: SynthVoiceLayer,
    index: number,
    count: number,
    now: number,
  ): void {
    const spread = this.unisonSpread(index, count);
    const bend = this.pitchBend * 200;
    if (isPitchOscillator(layer.oscillatorA)) {
      layer.oscillatorA.detune.setTargetAtTime(this.params.oscADetune + spread + bend, now, 0.02);
    }
    if (isPitchOscillator(layer.oscillatorB)) {
      layer.oscillatorB.detune.setTargetAtTime(
        this.params.oscBTranspose * 100 + this.params.oscBDetune + spread + bend,
        now,
        0.02,
      );
    }
  }

  private filterStartFrequency(): number {
    return clamp(this.params.cutoff * (1 - this.params.filterEnv * 0.62), 35, 18000);
  }

  private filterPeakFrequency(): number {
    return clamp(this.params.cutoff + this.params.filterEnv * 10500, 45, 19000);
  }

  private createImpulseResponse(seconds: number, tone: number): AudioBuffer {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const impulse = this.ctx.createBuffer(2, length, this.ctx.sampleRate);
    const cutoff = 700 + clamp(tone, 0, 1) * 17300;
    const smoothing = 1 - Math.exp((-2 * Math.PI * cutoff) / this.ctx.sampleRate);
    for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
      const data = impulse.getChannelData(channel);
      let filteredNoise = 0;
      for (let index = 0; index < length; index += 1) {
        const fade = Math.exp((-6.91 * index) / (length * 0.72));
        filteredNoise += smoothing * (Math.random() * 2 - 1 - filteredNoise);
        data[index] = filteredNoise * fade * (channel === 0 ? 0.82 : 0.74);
      }
    }
    return impulse;
  }

  private clearRecordingNodes(): void {
    if (this.recordingProcessor) {
      this.compressor.disconnect(this.recordingProcessor);
      this.recordingProcessor.port.onmessage = null;
      this.recordingProcessor.port.close();
      this.recordingProcessor.disconnect();
      this.recordingProcessor = null;
    }
    if (this.recordingSilence) {
      this.recordingSilence.disconnect();
      this.recordingSilence = null;
    }
    this.recordingStopResolve?.();
    this.recordingStopResolve = null;
  }
}
