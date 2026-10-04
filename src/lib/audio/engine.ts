import { extractPeaks, normalizeBuffer } from "./dsp";
import type { MidiClip } from "./midi-file";

export type RenderedSample = {
  buffer: AudioBuffer;
  peaks: number[];
  duration: number;
  filename: string;
  title: string;
  subtitle?: string;
  bpm?: number;
  scale?: string;
  bars?: number;
  midi?: MidiClip;
};

export type SampleLayer = {
  buffer: AudioBuffer;
  amount: number;
};

export type SampleRenderOptions = {
  masterGain?: number;
  compressor?: {
    threshold?: number;
    knee?: number;
    ratio?: number;
    attack?: number;
    release?: number;
  };
};

type AudioWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

let liveCtx: AudioContext | null = null;
let playBus: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let activeSource: AudioBufferSourceNode | null = null;

function audioCtor(): typeof AudioContext {
  const w = window as AudioWindow;
  return w.AudioContext || w.webkitAudioContext!;
}

export function getAudioContext(): AudioContext {
  if (!liveCtx) {
    liveCtx = new (audioCtor())();
  }
  return liveCtx;
}

export async function resumeAudio(): Promise<void> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();
}

export function getAnalyser(): AnalyserNode {
  ensurePlayGraph();
  return analyser!;
}

function ensurePlayGraph(): GainNode {
  const ctx = getAudioContext();
  if (!playBus || !analyser) {
    playBus = ctx.createGain();
    playBus.gain.value = 1;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.35;
    playBus.connect(analyser);
    analyser.connect(ctx.destination);
  }
  return playBus;
}

export async function renderSample(
  duration: number,
  graph: (ctx: OfflineAudioContext, dest: AudioNode) => void,
  options: SampleRenderOptions = {},
  layer?: SampleLayer,
): Promise<AudioBuffer> {
  const sr = getAudioContext().sampleRate;
  const frames = Math.max(1, Math.ceil(duration * sr));
  const offline = new OfflineAudioContext(2, frames, sr);
  const master = offline.createGain();
  master.gain.value = options.masterGain ?? 0.86;
  const comp = offline.createDynamicsCompressor();
  const compressor = options.compressor;
  if (compressor === undefined) {
    comp.threshold.value = -10;
    comp.knee.value = 10;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.14;
  } else {
    comp.threshold.value = compressor.threshold ?? -10;
    comp.knee.value = compressor.knee ?? 10;
    comp.ratio.value = compressor.ratio ?? 5;
    comp.attack.value = compressor.attack ?? 0.003;
    comp.release.value = compressor.release ?? 0.14;
  }
  master.connect(comp);
  comp.connect(offline.destination);
  graph(offline, master);
  const rendered = await offline.startRendering();
  const buffer = layer ? await blendSampleLayer(rendered, layer) : rendered;
  normalizeBuffer(buffer, 0.91);
  return buffer;
}

async function blendSampleLayer(sample: AudioBuffer, layer: SampleLayer): Promise<AudioBuffer> {
  const amount = Math.min(0.65, Math.max(0, layer.amount));
  if (amount === 0) return sample;

  const offline = new OfflineAudioContext(2, sample.length, sample.sampleRate);
  const sampleSource = offline.createBufferSource();
  sampleSource.buffer = sample;
  sampleSource.connect(offline.destination);

  const layerSource = offline.createBufferSource();
  layerSource.buffer = layer.buffer;
  layerSource.loop = true;
  const layerGain = offline.createGain();
  layerGain.gain.value = amount;
  layerSource.connect(layerGain);
  layerGain.connect(offline.destination);

  sampleSource.start();
  layerSource.start();
  layerSource.stop(sample.duration);
  return offline.startRendering();
}

export function wrapSample(
  buffer: AudioBuffer,
  meta: Omit<RenderedSample, "buffer" | "peaks" | "duration">,
): RenderedSample {
  return {
    buffer,
    peaks: extractPeaks(buffer),
    duration: buffer.duration,
    ...meta,
  };
}

export async function playBuffer(
  buffer: AudioBuffer,
  options: { loop?: boolean; offsetSeconds?: number; signal?: AbortSignal } = {},
): Promise<{
  startedAt: number;
  duration: number;
  ended: Promise<void>;
}> {
  await resumeAudio();
  // A newer MIDI edit may have superseded this preview while audio was resuming.
  options.signal?.throwIfAborted();
  stopPlayback();
  const ctx = getAudioContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = options.loop ?? false;
  source.connect(ensurePlayGraph());
  let resolveEnded: () => void = () => {};
  const ended = new Promise<void>((resolve) => {
    resolveEnded = resolve;
  });
  source.onended = () => {
    if (activeSource === source) activeSource = null;
    resolveEnded();
  };
  activeSource = source;
  const offset = Math.max(
    0,
    Math.min(options.offsetSeconds ?? 0, buffer.duration - 1 / buffer.sampleRate),
  );
  source.start(0, offset);
  return { startedAt: ctx.currentTime - offset, duration: buffer.duration, ended };
}

export function setPlaybackLoop(loop: boolean): void {
  if (activeSource) activeSource.loop = loop;
}

export function stopPlayback(): void {
  if (!activeSource) return;
  try {
    activeSource.stop();
  } catch {
    /* already stopped */
  }
  activeSource = null;
}

export function isPlaying(): boolean {
  return activeSource != null;
}

export function audioBufferToWav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels;
  const rate = buffer.sampleRate;
  const samples = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = channels * bytesPerSample;
  const dataSize = samples * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);

  writeStr(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(view, 8, "WAVE");
  writeStr(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(view, 36, "data");
  view.setUint32(40, dataSize, true);

  const chans: Float32Array[] = [];
  for (let c = 0; c < channels; c++) chans.push(buffer.getChannelData(c));

  let offset = 44;
  for (let i = 0; i < samples; i++) {
    for (let c = 0; c < channels; c++) {
      const s = Math.max(-1, Math.min(1, chans[c]![i] ?? 0));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([ab], { type: "audio/wav" });
}

export function downloadWav(buffer: AudioBuffer, filename: string): void {
  const blob = audioBufferToWav(buffer);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function writeStr(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}
