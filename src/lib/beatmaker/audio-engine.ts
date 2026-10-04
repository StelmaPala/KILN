import {
  audioBufferToWav,
  getAudioContext,
  getAnalyser as sharedAnalyser,
  resumeAudio,
} from "../audio/engine";
import { renderMidiPreview } from "../audio/loops";
import { getStoredSample } from "../audio/sample-storage";
import type { BeatAsset, BeatClip, BeatEngineState, BeatProject } from "./types";
import {
  clipSlice,
  clipGain,
  loopBounds,
  positionAt,
  projectEnd,
  secondsPerBeat,
  trackGain,
  transportSpans,
} from "./scheduling.ts";

type Resolver = (id: string) => Promise<BeatAsset | undefined>;
type TrackGraph = {
  input: GainNode;
  gain: GainNode;
  pan: StereoPannerNode;
  analyser: AnalyserNode;
};
type Graph = {
  tracks: Map<string, TrackGraph>;
  master: GainNode;
  analyser: AnalyserNode;
  dispose(): void;
};
type Cache = Map<string, Promise<AudioBuffer>>;
type Voice = { source: AudioBufferSourceNode; gain: GainNode; end: number };
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

function validate(p: BeatProject): void {
  secondsPerBeat(p.bpm);
  if (
    !p.timeSignature.every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isFinite(p.bars) ||
    p.bars <= 0
  )
    throw new Error("Use a positive bar count and time signature.");
  if (!Number.isFinite(projectEnd(p)) || projectEnd(p) <= 0)
    throw new Error("The arrangement must have a finite positive length.");
  if (
    !Number.isFinite(p.master.volume) ||
    p.tracks.some((t) => !Number.isFinite(t.volume) || !Number.isFinite(t.pan))
  )
    throw new Error("Mixer values must be finite.");
  if (
    p.loopRegion.enabled &&
    (!Number.isFinite(p.loopRegion.start) ||
      !Number.isFinite(p.loopRegion.end) ||
      p.loopRegion.start < 0 ||
      p.loopRegion.end <= p.loopRegion.start)
  )
    throw new Error("Set a loop end after its start.");
  for (const clip of p.clips) {
    if (clip.stretchMode !== "original")
      throw new Error("Preserve-pitch stretching is not supported. Choose Original playback.");
    if (
      ![
        clip.start,
        clip.duration,
        clip.offset,
        clip.gain,
        clip.pitch,
        clip.transpose,
        clip.velocity,
      ].every(Number.isFinite) ||
      clip.start < 0 ||
      clip.duration < 0 ||
      clip.offset < 0 ||
      Math.abs(clip.pitch) > 96
    )
      throw new Error(`Invalid timing or pitch in clip “${clip.name}”.`);
  }
}

/** Same graph for live and offline rendering. Effects have an explicit future input slot. */
function createGraph(
  ctx: BaseAudioContext,
  p: BeatProject,
  destination: AudioNode,
  trackId?: string,
): Graph {
  const master = ctx.createGain();
  const analyser = ctx.createAnalyser();
  master.connect(analyser);
  analyser.connect(destination);
  const tracks = new Map<string, TrackGraph>();
  for (const track of p.tracks) {
    if (trackId && track.id !== trackId) continue;
    const input = ctx.createGain();
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const meter = ctx.createAnalyser();
    input.connect(gain);
    gain.connect(pan);
    pan.connect(meter);
    meter.connect(master);
    tracks.set(track.id, { input, gain, pan, analyser: meter });
  }
  const graph = {
    tracks,
    master,
    analyser,
    dispose() {
      for (const t of tracks.values()) for (const node of Object.values(t)) node.disconnect();
      master.disconnect();
      analyser.disconnect();
      tracks.clear();
    },
  };
  updateMix(graph, p, ctx.currentTime);
  return graph;
}
function updateMix(graph: Graph, p: BeatProject, time: number): void {
  graph.master.gain.setValueAtTime(Math.max(0, p.master.volume), time);
  for (const track of p.tracks) {
    const t = graph.tracks.get(track.id);
    if (!t) continue;
    t.gain.gain.setValueAtTime(trackGain(track, p.tracks), time);
    t.pan.pan.setValueAtTime(clamp(track.pan, -1, 1), time);
  }
}
function bufferKey(p: BeatProject, clip: BeatClip): string {
  if (clip.type === "audio")
    return `audio:${clip.sourceId}:${JSON.stringify(p.assets[clip.sourceId] ?? null)}`;
  const pattern = p.patterns[clip.sourceId];
  if (!pattern)
    throw new Error(`Pattern “${clip.name}” is missing. Restore it or remove the clip.`);
  return `midi:${JSON.stringify([pattern.midi, p.bpm, clip.transpose])}`;
}
async function prepareBuffers(
  p: BeatProject,
  resolve: Resolver,
  cache: Cache,
  current: () => boolean,
): Promise<Map<string, AudioBuffer>> {
  validate(p);
  const buffers = new Map<string, AudioBuffer>();
  const wanted = new Set(p.clips.map((c) => bufferKey(p, c)));
  // Only variants referenced by the latest project survive. Stale jobs cannot reinsert entries.
  for (const key of cache.keys()) if (!wanted.has(key)) cache.delete(key);
  const checkedInstruments = new Set<string>();
  for (const clip of p.clips) {
    if (!current()) return buffers;
    const key = bufferKey(p, clip);
    const instrument =
      clip.type === "midi" ? p.patterns[clip.sourceId]?.midi.instrument : undefined;
    // A cached pattern must not silently conceal deletion of its custom instrument.
    if (instrument?.startsWith("library:") && !checkedInstruments.has(instrument)) {
      checkedInstruments.add(instrument);
      if (!(await getStoredSample(instrument.slice("library:".length)))) {
        cache.delete(key);
        throw new Error(
          `The library instrument for "${clip.name}" is missing. Restore the sample or choose another instrument.`,
        );
      }
      if (!current()) return buffers;
    }
    let job = cache.get(key);
    if (!job) {
      job = (async () => {
        if (clip.type === "audio") {
          const asset = await resolve(clip.sourceId);
          if (!asset)
            throw new Error(
              `Audio asset “${clip.name}” is missing. Re-import it or remove the clip.`,
            );
          // New preparations may share this promise. Finish this decode, then
          // let the caller generation cancel further work and stale commits.
          return getAudioContext().decodeAudioData(await asset.blob.arrayBuffer());
        }
        const midi = p.patterns[clip.sourceId]!.midi;
        return (
          await renderMidiPreview({
            ...midi,
            bpm: p.bpm,
            notes: midi.notes.map((note) => ({
              ...note,
              pitch: clamp(note.pitch + clip.transpose, 0, 127),
            })),
          })
        ).buffer;
      })();
      cache.set(key, job);
      // A rejected promise must be retryable; don't delete a newer replacement.
      void job.catch(() => {
        if (cache.get(key) === job) cache.delete(key);
      });
    }
    buffers.set(clip.id, await job);
  }
  return buffers;
}
function startVoice(
  ctx: BaseAudioContext,
  graph: Graph,
  clip: BeatClip,
  buffer: AudioBuffer,
  bpm: number,
  from: number,
  to: number,
  time: number,
): Voice | undefined {
  const track = graph.tracks.get(clip.trackId);
  const slice = clipSlice(clip, buffer.duration, bpm, from, to);
  if (!track || !slice) return;
  const start = time + (slice.beat - from) * secondsPerBeat(bpm);
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = clipGain(clip);
  source.buffer = buffer;
  source.playbackRate.value = slice.rate;
  source.loop = clip.loop;
  source.connect(gain);
  gain.connect(track.input);
  source.start(start, slice.offset);
  source.stop(start + slice.duration);
  return { source, gain, end: start + slice.duration };
}
function stopVoice(voice: Voice): void {
  voice.source.onended = null;
  try {
    voice.source.stop();
  } catch {
    /* already ended */
  }
  voice.source.disconnect();
  voice.gain.disconnect();
}
function scheduleSignature(p: BeatProject): string {
  return JSON.stringify([
    p.bpm,
    p.bars,
    p.timeSignature,
    p.loopRegion,
    p.clips,
    p.patterns,
    p.assets,
    p.tracks.map((t) => t.id),
  ]);
}

export class BeatAudioEngine {
  private options: { onState?: (state: BeatEngineState) => void; onError?: (error: Error) => void };
  private project?: BeatProject;
  private desired?: BeatProject;
  private resolver?: Resolver;
  private buffers = new Map<string, AudioBuffer>();
  private cache: Cache = new Map();
  private graph?: Graph;
  private state: BeatEngineState = "stopped";
  private intent: "playing" | "paused" | "stopped" = "stopped";
  private beat = 0;
  private anchor = 0;
  private cursor = 0;
  private timer?: ReturnType<typeof setInterval>;
  private generation = 0;
  private playGeneration = 0;
  private pending?: Promise<void>;
  private voices = new Map<string, Voice>();
  private clicks = new Set<Voice>();
  private previewVoice?: Voice;
  private previewGeneration = 0;
  private previewBus?: GainNode;
  private metronome = false;
  private disposed = false;

  constructor(
    options: { onState?: (state: BeatEngineState) => void; onError?: (error: Error) => void } = {},
  ) {
    this.options = options;
  }
  private assertLive(): void {
    if (this.disposed) throw new Error("This BeatAudioEngine has been disposed.");
  }
  private emit(state: BeatEngineState): void {
    if (this.state !== state) {
      this.state = state;
      this.options.onState?.(state);
    }
  }
  private error(error: unknown): Error {
    const e = asError(error);
    this.options.onError?.(e);
    return e;
  }

  async prepare(project: BeatProject, resolveAsset: Resolver): Promise<void> {
    this.assertLive();
    const p = structuredClone(project);
    const generation = ++this.generation;
    this.desired = p;
    this.resolver = resolveAsset;
    if (this.state !== "playing") this.emit("preparing");
    const job = (async () => {
      try {
        const buffers = await prepareBuffers(
          p,
          resolveAsset,
          this.cache,
          () => !this.disposed && generation === this.generation,
        );
        if (this.disposed || generation !== this.generation) return;
        // Mixer changes made during decoding win over the preparation snapshot.
        const next = { ...p, tracks: this.desired!.tracks, master: this.desired!.master };
        const graph = createGraph(getAudioContext(), next, sharedAnalyser());
        const position = this.getPosition();
        this.halt();
        this.graph?.dispose();
        this.project = next;
        this.buffers = buffers;
        this.graph = graph;
        this.beat = positionAt(next, position, 0);
        if (this.intent === "playing") this.begin();
        else this.emit(this.intent);
      } catch (error) {
        if (this.disposed || generation !== this.generation) return;
        if (this.state === "preparing")
          this.emit(this.intent === "playing" ? "paused" : this.intent);
        throw this.error(error);
      }
    })();
    this.pending = job;
    try {
      await job;
    } finally {
      if (this.pending === job) this.pending = undefined;
    }
  }
  async play(): Promise<void> {
    this.assertLive();
    const request = ++this.playGeneration;
    try {
      await resumeAudio();
      while (this.pending) await this.pending;
      if (this.disposed || request !== this.playGeneration) return;
      if (!this.project || !this.graph) throw new Error("Prepare an arrangement before playing.");
      if (this.state === "playing") return;
      if (!loopBounds(this.project) && this.beat >= projectEnd(this.project)) this.beat = 0;
      this.intent = "playing";
      this.begin();
    } catch (error) {
      throw this.error(error);
    }
  }
  private begin(): void {
    this.anchor = getAudioContext().currentTime + 0.015;
    this.cursor = this.anchor;
    this.emit("playing");
    this.tick();
    if (this.state !== "playing") return;
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (error) {
        this.pause();
        this.error(error);
      }
    }, 25);
  }
  private tick(): void {
    const p = this.project;
    if (!p || !this.graph || this.state !== "playing") return;
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    if (!loopBounds(p) && this.getPosition() >= projectEnd(p)) {
      this.halt();
      this.beat = projectEnd(p);
      this.intent = "stopped";
      this.emit("stopped");
      return;
    }
    // After a throttled timer, recover from the audio clock instead of playing late events.
    const from = Math.max(this.cursor, now);
    const end = now + 0.2;
    if (end <= from) return;
    const beat = positionAt(p, this.beat, from - this.anchor);
    for (const span of transportSpans(p, beat, end - from, from)) {
      for (const clip of p.clips) {
        if (clip.start >= span.end || clip.start + clip.duration <= span.beat) continue;
        const buffer = this.buffers.get(clip.id);
        if (!buffer) continue;
        // Absolute occurrence identity stays stable across lookahead windows and changes on wrap.
        const occurrence = Math.round((span.time - span.beat * secondsPerBeat(p.bpm)) * 1e6);
        const key = `${clip.id}:${occurrence}`;
        if (this.voices.has(key)) continue;
        const voice = startVoice(
          ctx,
          this.graph,
          clip,
          buffer,
          p.bpm,
          span.beat,
          span.boundary,
          span.time,
        );
        if (voice) {
          this.voices.set(key, voice);
          voice.source.onended = () => {
            voice.source.disconnect();
            voice.gain.disconnect();
            if (this.voices.get(key) === voice) this.voices.delete(key);
          };
        }
      }
      if (this.metronome) {
        const unit = 4 / p.timeSignature[1];
        for (let b = Math.ceil((span.beat - 1e-8) / unit) * unit; b < span.end - 1e-8; b += unit) {
          this.click(
            span.time + (b - span.beat) * secondsPerBeat(p.bpm),
            Math.round(b / unit) % p.timeSignature[0] === 0,
          );
        }
      }
    }
    this.cursor = end;
  }
  private click(time: number, accent: boolean): void {
    const ctx = getAudioContext();
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.025), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++)
      data[i] =
        Math.sin((i / ctx.sampleRate) * Math.PI * 2 * (accent ? 1500 : 1000)) *
        Math.exp((-i / ctx.sampleRate) * 180) *
        0.18;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(this.graph!.master);
    const voice = { source, gain, end: time + buffer.duration };
    this.clicks.add(voice);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.clicks.delete(voice);
    };
    source.start(Math.max(time, ctx.currentTime));
  }
  private halt(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    for (const voice of this.voices.values()) stopVoice(voice);
    this.voices.clear();
    for (const voice of this.clicks) stopVoice(voice);
    this.clicks.clear();
  }
  pause(): void {
    ++this.playGeneration;
    this.beat = this.getPosition();
    this.halt();
    this.intent = "paused";
    this.emit("paused");
  }
  stop(): void {
    ++this.playGeneration;
    this.halt();
    this.beat = 0;
    this.intent = "stopped";
    this.emit("stopped");
  }
  seek(beat: number): void {
    this.assertLive();
    if (!Number.isFinite(beat)) throw this.error(new Error("Seek position must be finite."));
    this.halt();
    this.beat = Math.max(0, beat);
    if (this.project) this.beat = positionAt(this.project, this.beat, 0);
    if (this.intent === "playing" && this.project) this.begin();
  }
  getPosition(): number {
    return this.state === "playing" && this.project
      ? positionAt(this.project, this.beat, getAudioContext().currentTime - this.anchor)
      : this.beat;
  }
  getState(): BeatEngineState {
    return this.state;
  }
  setProject(project: BeatProject): void {
    this.assertLive();
    try {
      validate(project);
    } catch (error) {
      throw this.error(error);
    }
    const p = structuredClone(project);
    const previous = this.desired;
    this.desired = p;
    if (this.graph) updateMix(this.graph, p, getAudioContext().currentTime);
    if (this.project)
      this.project = {
        ...this.project,
        tracks: this.project.tracks.map((t) => p.tracks.find((n) => n.id === t.id) ?? t),
        master: p.master,
      };
    // BPM/arrangement edits are committed atomically with freshly rendered MIDI buffers.
    if (this.resolver && (!previous || scheduleSignature(previous) !== scheduleSignature(p)))
      void this.prepare(p, this.resolver).catch(() => {});
  }
  setMetronome(enabled: boolean): void {
    this.metronome = enabled;
    if (!enabled) {
      for (const voice of this.clicks) stopVoice(voice);
      this.clicks.clear();
    }
  }
  getAnalyser(trackId?: string): AnalyserNode | undefined {
    return trackId ? this.graph?.tracks.get(trackId)?.analyser : this.graph?.analyser;
  }
  async preview(buffer: AudioBuffer): Promise<void> {
    this.assertLive();
    const generation = ++this.previewGeneration;
    await resumeAudio();
    if (this.disposed || generation !== this.previewGeneration) return;
    if (this.previewVoice) stopVoice(this.previewVoice);
    const ctx = getAudioContext();
    if (!this.previewBus) {
      this.previewBus = ctx.createGain();
      this.previewBus.connect(sharedAnalyser());
    }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(this.previewBus);
    const voice = { source, gain, end: ctx.currentTime + buffer.duration };
    this.previewVoice = voice;
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.previewVoice === voice) this.previewVoice = undefined;
    };
    source.start();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    ++this.generation;
    ++this.playGeneration;
    ++this.previewGeneration;
    this.halt();
    this.graph?.dispose();
    this.graph = undefined;
    if (this.previewVoice) stopVoice(this.previewVoice);
    this.previewVoice = undefined;
    this.previewBus?.disconnect();
    this.previewBus = undefined;
    this.buffers.clear();
    this.cache.clear();
    this.project = undefined;
    this.desired = undefined;
    this.resolver = undefined;
    this.intent = "stopped";
    this.beat = 0;
    this.emit("stopped");
  }
}

/** Stereo PCM16 WAV, unity routing and no export normalization. trackId retains mixer/solo semantics. */
export async function exportBeatWav(
  project: BeatProject,
  resolveAsset: Resolver,
  options: { loopOnly?: boolean; trackId?: string } = {},
): Promise<Blob> {
  const p = structuredClone(project);
  validate(p);
  if (options.trackId && !p.tracks.some((t) => t.id === options.trackId))
    throw new Error("The requested stem track no longer exists.");
  const start = options.loopOnly ? p.loopRegion.start : 0;
  const end = options.loopOnly ? p.loopRegion.end : projectEnd(p);
  const duration = (end - start) * secondsPerBeat(p.bpm);
  const rate = getAudioContext().sampleRate;
  const frames = Math.ceil(duration * rate);
  // Stereo float render + interleaved PCM output + encoder copy: approximately 16 bytes/frame.
  if (
    !Number.isFinite(duration) ||
    start < 0 ||
    duration <= 0 ||
    duration > 1200 ||
    frames * 16 > 1024 * 1024 * 1024
  )
    throw new Error(
      "Export is too large (maximum 20 minutes / 1 GB working audio memory). Export a shorter loop region or individual stems.",
    );
  const selected = options.trackId
    ? { ...p, clips: p.clips.filter((c) => c.trackId === options.trackId) }
    : p;
  const buffers = await prepareBuffers(selected, resolveAsset, new Map(), () => true);
  let ctx: OfflineAudioContext;
  try {
    ctx = new OfflineAudioContext(2, frames, rate);
  } catch {
    throw new Error(
      "Not enough audio memory for this export. Export a shorter loop region or individual stems.",
    );
  }
  const graph = createGraph(ctx, p, ctx.destination, options.trackId);
  const voices: Voice[] = [];
  try {
    for (const clip of selected.clips) {
      const buffer = buffers.get(clip.id);
      if (!buffer) continue;
      const voice = startVoice(ctx, graph, clip, buffer, p.bpm, start, end, 0);
      if (voice) voices.push(voice);
    }
    return audioBufferToWav(await ctx.startRendering());
  } finally {
    for (const voice of voices) stopVoice(voice);
    graph.dispose();
    buffers.clear();
  }
}
