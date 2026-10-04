import type { BeatProject, BeatTrack, BeatMaterial, BeatClip } from './types.ts';
import type { MidiClip } from '../audio/midi-file.ts';
import { z } from 'zod';

const MAX_BARS = 100_000;
const MAX_ITEMS = 1_000_000;
let sequence = 0;
export function newBeatId(): string { return globalThis.crypto?.randomUUID?.() ?? `beat-${Date.now().toString(36)}-${sequence++}`; }
export function createBeatTrack(name: string, type: BeatTrack['type'] = 'midi'): BeatTrack {
  return { id: newBeatId(), name, type, volume: 1, pan: 0, mute: false, solo: false, effects: [] };
}
export function createBeatProject(name = 'Untitled beat'): BeatProject {
  return { version: 1, id: newBeatId(), name, bpm: 120, timeSignature: [4, 4], bars: 16, tracks: [], clips: [], patterns: {}, assets: {}, markers: [], loopRegion: { start: 0, end: 64, enabled: false }, master: { volume: 1, effects: [] }, automation: [], updatedAt: Date.now() };
}
function changed(project: BeatProject, patch: Partial<BeatProject>): BeatProject { return { ...project, ...patch, updatedAt: Date.now() }; }
function withClips(project: BeatProject, clips: BeatClip[]): BeatProject {
  if (!Number.isInteger(project.bars) || project.bars < 1 || project.bars > MAX_BARS) throw new Error('Project bars must be an integer between 1 and 100000.');
  if (clips.length > MAX_ITEMS) throw new Error('Arrangement exceeds one million clips; remove clips before adding more.');
  for (const clip of clips) {
    if (![clip.start, clip.duration, clip.offset, clip.gain, clip.transpose, clip.velocity, clip.pitch].every(Number.isFinite)
      || clip.start < 0 || clip.duration <= 0 || clip.offset < 0 || clip.gain < 0 || clip.velocity < 0) {
      throw new Error(`Clip ${clip.id} has invalid timing or playback values; use finite numbers and positive duration.`);
    }
    if (clip.type === 'audio' && (!Number.isFinite(2 ** (clip.pitch / 12)) || 2 ** (clip.pitch / 12) === 0)) throw new Error(`Clip ${clip.id} has an unsupported audio pitch.`);
  }
  const bars = clips.reduce((n, c) => Math.max(n, Math.ceil((c.start + c.duration) / 4)), project.bars);
  if (bars > MAX_BARS) throw new Error('Arrangement exceeds 100000 bars; move or shorten the clips.');
  return changed(project, { clips, bars });
}
export function addBeatMaterial(project: BeatProject, material: BeatMaterial, trackId?: string, beat = 0): BeatProject {
  if (!Number.isFinite(beat) || beat < 0) throw new Error('Clip position must be a finite, nonnegative beat.');
  const { item } = material;
  let track = project.tracks.find(t => t.id === trackId);
  if (trackId && !track) throw new Error(`Track ${trackId} does not exist.`);
  if (!track) { track = createBeatTrack(item.title, item.kind); project = { ...project, tracks: [...project.tracks, track] }; }
  let sourceId: string, duration: number;
  if (item.kind === 'midi') {
    sourceId = item.id;
    const existing = Object.hasOwn(project.patterns, sourceId) ? project.patterns[sourceId] : undefined;
    const midi = existing?.midi ?? material.midi ?? item.midi;
    if (!midi) throw new Error(`No MIDI notes supplied for ${item.title}.`);
    duration = midi.bars * 4;
    if (!existing) project = { ...project, patterns: { ...project.patterns, [sourceId]: { id: sourceId, name: item.title, midi: structuredClone(midi) } } };
  } else {
    sourceId = material.asset?.id ?? item.id;
    const asset = material.asset ?? project.assets[sourceId];
    if (!asset) throw new Error(`Audio asset for ${item.title} is missing; import it again.`);
    const { id, libraryId, title, peaks, duration: seconds, bpm } = asset;
    duration = seconds * project.bpm / 60;
    project = { ...project, assets: { ...project.assets, [sourceId]: { id, libraryId, title, peaks: [...peaks], duration: seconds, bpm } } };
  }
  if (!Number.isFinite(duration) || duration < 0) throw new Error('Material duration is invalid.');
  return withClips(project, [...project.clips, { id: newBeatId(), trackId: track.id, sourceId, type: item.kind, name: item.title, start: beat, duration: Math.max(.125, duration), offset: 0, gain: 1, loop: false, muted: false, transpose: 0, velocity: 1, pitch: 0, stretchMode: 'original' }]);
}
export function duplicateBeatClips(project: BeatProject, ids: Set<string>, atBeat?: number): BeatProject {
  const selected = project.clips.filter(c => ids.has(c.id));
  if (!selected.length) return project;
  const start = selected.reduce((n, c) => Math.min(n, c.start), Infinity);
  const target = atBeat ?? selected.reduce((n, c) => Math.max(n, c.start + c.duration), 0);
  if (!Number.isFinite(target) || target < 0) throw new Error('Duplicate position must be a nonnegative beat.');
  return withClips(project, [...project.clips, ...selected.map(c => ({ ...c, id: newBeatId(), start: c.start + target - start }))]);
}
export function deleteBeatClips(project: BeatProject, ids: Set<string>): BeatProject {
  const clips = project.clips.filter(c => !ids.has(c.id));
  return clips.length === project.clips.length ? project : changed(project, { clips });
}
export function splitBeatClips(project: BeatProject, ids: Set<string>, beat: number): BeatProject {
  let split = false;
  const clips = project.clips.flatMap(c => {
    if (!ids.has(c.id) || !Number.isFinite(beat) || beat <= c.start || beat >= c.start + c.duration) return [c];
    split = true;
    const left = beat - c.start;
    // Audio offsets follow source time, which advances at the pitched playback rate.
    const rate = c.type === 'audio' ? 2 ** (c.pitch / 12) : 1;
    return [{ ...c, duration: left }, { ...c, id: newBeatId(), start: beat, duration: c.duration - left, offset: c.offset + left * rate }];
  });
  return split ? withClips(project, clips) : project;
}
export function makeBeatUnique(project: BeatProject, clipId: string): BeatProject {
  const clip = project.clips.find(c => c.id === clipId);
  if (!clip || clip.type !== 'midi') return project;
  const pattern = project.patterns[clip.sourceId];
  if (!pattern) throw new Error(`Pattern ${clip.sourceId} is missing.`);
  const id = newBeatId();
  return changed(project, { patterns: { ...project.patterns, [id]: { ...structuredClone(pattern), id } }, clips: project.clips.map(c => c.id === clipId ? { ...c, sourceId: id } : c) });
}
export function duplicateBeatTrack(project: BeatProject, trackId: string): BeatProject {
  const track = project.tracks.find(t => t.id === trackId);
  if (!track) return project;
  const id = newBeatId();
  return changed(project, { tracks: [...project.tracks, { ...structuredClone(track), id, name: `${track.name} copy` }], clips: [...project.clips, ...project.clips.filter(c => c.trackId === trackId).map(c => ({ ...c, id: newBeatId(), trackId: id }))], automation: [...project.automation, ...project.automation.filter(a => a.trackId === trackId).map(a => ({ ...structuredClone(a), id: newBeatId(), trackId: id }))] });
}
export function deleteBeatTrack(project: BeatProject, trackId: string): BeatProject {
  if (!project.tracks.some(t => t.id === trackId)) return project;
  return changed(project, { tracks: project.tracks.filter(t => t.id !== trackId), clips: project.clips.filter(c => c.trackId !== trackId), automation: project.automation.filter(a => a.trackId !== trackId) });
}

const number = z.number().finite();
const positive = number.positive();
const nonnegative = number.nonnegative();
const id = z.string().min(1).max(1024);
const text = z.string().max(100_000);
const effect = z.object({ id, type: text, enabled: z.boolean(), parameters: z.record(z.string(), number) }).passthrough();
const midiSchema = z.object({ key: text.optional(), scale: text.optional(), instrument: text.optional(), seed: number.optional(), generation: z.object({ seed: number, style: text.optional(), key: text.optional(), mode: z.enum(['Major', 'Minor']).optional(), density: number.optional(), movement: number.optional(), register: text.optional(), contour: text.optional(), timingHumanize: number.optional(), velocityHumanize: number.optional(), qualityScore: number.optional(), progression: z.array(number).max(MAX_ITEMS).optional(), motif: z.array(number).max(MAX_ITEMS).optional() }).passthrough().optional(), bpm: positive, bars: positive.max(MAX_BARS), swing: number.min(-1).max(1), notes: z.array(z.object({ id: id.optional(), muted: z.boolean().optional(), step: nonnegative.max(MAX_BARS * 16), durationSteps: nonnegative.max(MAX_BARS * 16), pitch: number.int().min(0).max(127), velocity: nonnegative.max(1), track: z.enum(['melody', 'bass', 'chords']), voice: z.enum(['lead', 'pluck', 'bells']).optional() }).passthrough()).max(MAX_ITEMS) }).passthrough();
export const beatAssetInfoSchema = z.object({ id, libraryId: id.optional(), title: text, peaks: z.array(number).max(MAX_ITEMS), duration: nonnegative, bpm: positive.optional() }).passthrough();
const schema = z.object({
  version: z.literal(1), id, name: text, bpm: positive.max(10000), timeSignature: z.tuple([number.int().min(1).max(64), z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16), z.literal(32), z.literal(64)])]), bars: number.int().min(1).max(MAX_BARS), updatedAt: nonnegative,
  tracks: z.array(z.object({ id, name: text, type: z.enum(['audio', 'midi', 'drums']), volume: nonnegative, pan: number.min(-1).max(1), mute: z.boolean(), solo: z.boolean(), effects: z.array(effect).max(10000) }).passthrough()).max(10000),
  clips: z.array(z.object({ id, trackId: id, sourceId: id, type: z.enum(['audio', 'midi']), name: text, start: nonnegative.max(MAX_BARS * 4), duration: positive.max(MAX_BARS * 4), offset: nonnegative.max(MAX_BARS * 4), gain: nonnegative, loop: z.boolean(), muted: z.boolean(), transpose: number, velocity: nonnegative, pitch: number, stretchMode: z.enum(['original', 'preserve-pitch']) }).passthrough()).max(MAX_ITEMS),
  patterns: z.record(z.string(), z.object({ id, name: text, midi: midiSchema }).passthrough()), assets: z.record(z.string(), beatAssetInfoSchema),
  markers: z.array(z.object({ id, name: text, beat: nonnegative }).passthrough()).max(MAX_ITEMS),
  loopRegion: z.object({ start: nonnegative, end: positive, enabled: z.boolean() }).passthrough(), master: z.object({ volume: nonnegative, effects: z.array(effect).max(10000) }).passthrough(),
  automation: z.array(z.object({ id, trackId: id.optional(), target: text, points: z.array(z.object({ beat: nonnegative, value: number }).passthrough()).max(MAX_ITEMS) }).passthrough()).max(MAX_ITEMS),
}).passthrough();
/** Validate without repairing or dropping saved content. Unsupported/corrupt saves fail explicitly. */
export function sanitizeBeatProject(input: unknown): BeatProject {
  // Check aggregate sizes before the schema clones large nested collections.
  if (input && typeof input === 'object') {
    const data = input as Record<string, unknown>;
    let total = 0;
    const count = (value: unknown, limit = MAX_ITEMS): void => {
      if (!Array.isArray(value)) return;
      total += value.length;
      if (value.length > limit || total > MAX_ITEMS) throw new Error('Cannot open Beatmaker project: collections exceed the safe import size of one million entries. Split the project into smaller projects.');
    };
    for (const key of ['clips', 'markers', 'automation']) count(data[key]);
    count(data.tracks, 10000);
    for (const key of ['patterns', 'assets']) {
      const record = data[key];
      if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
      let entries = 0;
      for (const entry in record) {
        if (!Object.hasOwn(record, entry)) continue;
        if (++entries > 10000) throw new Error(`Cannot open Beatmaker project: ${key} exceeds 10000 entries. Split the project into smaller projects.`);
        const value = (record as Record<string, any>)[entry];
        count(key === 'patterns' ? value?.midi?.notes : value?.peaks);
        if (key === 'patterns') { count(value?.midi?.generation?.progression); count(value?.midi?.generation?.motif); }
      }
    }
    if (Array.isArray(data.automation)) for (const a of data.automation) count(a?.points);
    if (Array.isArray(data.tracks)) for (const track of data.tracks) count(track?.effects, 10000);
    count((data.master as { effects?: unknown } | undefined)?.effects, 10000);
  }
  const result = schema.safeParse(input);
  if (!result.success) throw new Error(`Cannot open Beatmaker project: ${result.error.issues.slice(0, 5).map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}. Restore a valid version 1 backup.`);
  const p = result.data as BeatProject;
  const fail = (message: string): never => { throw new Error(`Cannot open Beatmaker project: ${message}. Restore or repair the saved project.`); };
  for (const [label, entries] of [['tracks', p.tracks], ['clips', p.clips], ['markers', p.markers], ['automation', p.automation]] as const) {
    if (new Set(entries.map(e => e.id)).size !== entries.length) fail(`duplicate IDs in ${label}`);
  }
  let notes = 0;
  for (const [key, value] of Object.entries(p.patterns)) { if (key !== value.id) fail(`pattern key ${key} differs from its ID`); notes += value.midi.notes.length; }
  if (notes > MAX_ITEMS || Object.keys(p.patterns).length > 10000 || Object.keys(p.assets).length > 10000) fail('project exceeds the safe import size');
  for (const [key, value] of Object.entries(p.assets)) if (key !== value.id) fail(`asset key ${key} differs from its ID`);
  const tracks = new Set(p.tracks.map(t => t.id));
  for (const c of p.clips) {
    if (!tracks.has(c.trackId)) fail(`clip ${c.id} references missing track ${c.trackId}`);
    if (!Object.hasOwn(c.type === 'midi' ? p.patterns : p.assets, c.sourceId)) fail(`clip ${c.id} references missing ${c.type} source ${c.sourceId}`);
    if (c.start + c.duration > p.bars * 4) fail(`clip ${c.id} extends beyond the project bars`);
  }
  for (const a of p.automation) if (a.trackId && !tracks.has(a.trackId)) fail(`automation ${a.id} references a missing track`);
  if (p.loopRegion.end <= p.loopRegion.start || p.loopRegion.end > p.bars * 4) fail('loop region must be inside the project with end after start');
  return structuredClone(p);
}

export function arrangeBeatMidi(project: BeatProject, loopOnly = false): MidiClip {
  const start = loopOnly && project.loopRegion.enabled ? project.loopRegion.start : 0;
  const end = Math.min(project.bars * 4, loopOnly && project.loopRegion.enabled ? project.loopRegion.end : project.bars * 4);
  const notes: MidiClip['notes'] = [];
  const solo = project.tracks.some(t => t.solo);
  for (const clip of project.clips) {
    const track = project.tracks.find(t => t.id === clip.trackId);
    if (clip.type !== 'midi' || clip.muted || !track || track.mute || (solo && !track.solo)) continue;
    const midi = project.patterns[clip.sourceId]?.midi;
    if (!midi) throw new Error(`Cannot export: missing pattern ${clip.sourceId}.`);
    const length = midi.bars * 4;
    if (!(length > 0) || !Number.isFinite(length)) throw new Error('Cannot export: invalid pattern duration.');
    const lo = Math.max(start, clip.start), hi = Math.min(end, clip.start + clip.duration);
    if (hi <= lo) continue;
    for (const note of midi.notes) {
      if (note.muted) continue;
      const warp = (step: number) => { const phase = ((step % 2) + 2) % 2; return (step + (phase <= 1 ? phase : 2 - phase) * midi.swing) / 4; };
      const ns = warp(note.step), ne = warp(note.step + note.durationSteps);
      const base = clip.start - clip.offset;
      const first = clip.loop ? Math.max(0, Math.floor((lo - base - ne) / length) + 1) : 0;
      const last = clip.loop ? Math.ceil((hi - base - ns) / length) - 1 : 0;
      if (last - first > MAX_ITEMS) throw new Error('MIDI export exceeds one million repetitions; shorten the selection.');
      for (let repeat = first; repeat <= last; repeat++) {
        const a = Math.max(lo, base + ns + repeat * length), b = Math.min(hi, base + ne + repeat * length);
        const velocity = Math.min(1, note.velocity * clip.velocity * clip.gain * track.volume * project.master.volume);
        if (b <= a || velocity <= 0) continue;
        if (notes.length >= MAX_ITEMS) throw new Error('MIDI export exceeds one million notes; export a smaller loop.');
        notes.push({ ...note, id: `${clip.id}:${repeat}:${notes.length}`, step: (a - start) * 4, durationSteps: (b - a) * 4, pitch: Math.max(0, Math.min(127, Math.round(note.pitch + clip.transpose))), velocity });
      }
    }
  }
  notes.sort((a, b) => a.step - b.step || a.pitch - b.pitch);
  return { bpm: project.bpm, bars: Math.max(.03125, (end - start) / 4), swing: 0, notes };
}

export class BeatHistory {
  current: BeatProject;
  private past: BeatProject[] = [];
  private future: BeatProject[] = [];
  constructor(project: BeatProject) { this.current = project; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  commit(next: BeatProject): void {
    if (next === this.current) return;
    this.past.push(this.current);
    if (this.past.length > 100) this.past.shift();
    this.current = next; this.future = [];
  }
  undo(): BeatProject { const previous = this.past.pop(); if (previous) { this.future.push(this.current); this.current = previous; } return this.current; }
  redo(): BeatProject { const next = this.future.pop(); if (next) { this.past.push(this.current); this.current = next; } return this.current; }
  reset(next: BeatProject): void { this.current = next; this.past = []; this.future = []; }
}
