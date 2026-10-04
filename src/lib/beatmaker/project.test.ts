import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeatProject, addBeatMaterial, splitBeatClips, makeBeatUnique, duplicateBeatClips, duplicateBeatTrack, deleteBeatTrack, deleteBeatClips, arrangeBeatMidi, sanitizeBeatProject, BeatHistory } from './project.ts';
import type { BeatMaterial } from './types.ts';
const material = (): BeatMaterial => ({ item: { id: 'pattern', title: 'Keys', category: 'keys', kind: 'midi', generated: true, peaks: [], duration: 2 }, midi: { bpm: 120, bars: 1, swing: 0, notes: [{ step: 0, durationSteps: 8, pitch: 60, velocity: .8, track: 'melody' }] } });
test('defaults, source reuse, extension, and independent make unique', () => {
  const empty = createBeatProject();
  assert.equal(empty.bars, 16); assert.equal(empty.bpm, 120); assert.equal(empty.tracks.length, 0);
  let p = addBeatMaterial(empty, material());
  p.patterns.pattern!.midi.notes[0]!.pitch = 65;
  p = addBeatMaterial(p, material(), p.tracks[0]!.id, 64);
  assert.equal(p.bars, 17); assert.equal(Object.keys(p.patterns).length, 1); assert.equal(p.patterns.pattern!.midi.notes[0]!.pitch, 65);
  const unique = makeBeatUnique(p, p.clips[1]!.id);
  assert.notEqual(unique.clips[1]!.sourceId, 'pattern');
  unique.patterns[unique.clips[1]!.sourceId]!.midi.notes[0]!.pitch = 70;
  assert.equal(p.patterns.pattern!.midi.notes[0]!.pitch, 65);
  assert.deepEqual(sanitizeBeatProject(p), p);
});
test('split advances source offset and preserves flattened sound', () => {
  const p = addBeatMaterial(createBeatProject(), material());
  p.clips[0]!.loop = true; p.clips[0]!.duration = 12; p.clips[0]!.offset = 1;
  const split = splitBeatClips(p, new Set([p.clips[0]!.id]), 5);
  assert.equal(split.clips[1]!.offset, 6);
  const duration = (project: typeof p) => arrangeBeatMidi(project).notes.reduce((n, note) => n + note.durationSteps, 0);
  assert.equal(duration(split), duration(p));
  assert.equal(split.clips[0]!.sourceId, split.clips[1]!.sourceId);
});
test('MIDI export repeats, trims, solos, transposes, and scales velocity', () => {
  let p = addBeatMaterial(createBeatProject(), material());
  p = addBeatMaterial(p, { ...material(), item: { ...material().item, id: 'other' } });
  p.tracks[0]!.solo = true; p.tracks[0]!.volume = .5;
  Object.assign(p.clips[0]!, { duration: 12, loop: true, offset: 1, transpose: 12, velocity: .5, gain: .5 });
  p.loopRegion = { enabled: true, start: 4, end: 9 };
  const out = arrangeBeatMidi(p, true);
  assert.deepEqual(out.notes.map(n => [n.step, n.durationSteps, n.pitch, n.velocity]), [[0, 4, 72, .1], [12, 8, 72, .1]]);
  assert.equal(out.bars, 1.25);
  p.tracks[0]!.mute = true; assert.equal(arrangeBeatMidi(p).notes.length, 0);
});
test('duplicate and delete operations retain shared source data', () => {
  const p = addBeatMaterial(createBeatProject(), material());
  const copied = duplicateBeatClips(p, new Set([p.clips[0]!.id]));
  assert.equal(copied.clips[1]!.start, 4);
  const track = duplicateBeatTrack(copied, p.tracks[0]!.id);
  assert.equal(track.clips.length, 4);
  assert.equal(deleteBeatTrack(track, track.tracks[1]!.id).clips.length, 2);
  assert.equal(deleteBeatClips(p, new Set([p.clips[0]!.id])).patterns.pattern!.id, 'pattern');
});
test('validation rejects malformed, nonfinite, missing references and future versions without truncation', () => {
  const p = addBeatMaterial(createBeatProject(), material());
  for (const bad of [{ ...p, version: 2 }, { ...p, bpm: NaN }, { ...p, patterns: {} }, { ...p, clips: [...p.clips, p.clips[0]] }, { ...p, bars: 100001 }]) assert.throws(() => sanitizeBeatProject(bad), /Cannot open/);
  p.bars = 100000; p.patterns.pattern!.midi.bars = 100000;
  assert.equal(sanitizeBeatProject(p).bars, 100000);
});
test('history supports identity no-op, branches, reset and 100 undo frames', () => {
  const p = createBeatProject(); const h = new BeatHistory(p);
  h.commit(p); assert.equal(h.canUndo, false);
  for (let i = 1; i <= 105; i++) h.commit({ ...p, name: String(i) });
  for (let i = 0; i < 100; i++) h.undo();
  assert.equal(h.current.name, '5'); assert.equal(h.canUndo, false); assert.equal(h.canRedo, true);
  h.redo(); assert.equal(h.current.name, '6');
  h.commit(p); assert.equal(h.canRedo, false);
  h.reset(p); assert.equal(h.canUndo, false);
});

test('audio splits preserve pitched source phase while MIDI advances at unit rate', () => {
  for (const pitch of [-12, 0, 12]) {
    const p = addBeatMaterial(createBeatProject(), material());
    Object.assign(p.clips[0]!, { type: 'audio', pitch, offset: 3, start: 2, duration: 8 });
    const split = splitBeatClips(p, new Set([p.clips[0]!.id]), 5);
    const right = split.clips[1]!;
    const rate = 2 ** (pitch / 12);
    assert.equal(right.offset, 3 + 3 * rate);
    assert.equal(right.offset + 2 * rate, p.clips[0]!.offset + 5 * rate);
    assert.equal(p.clips[0]!.offset, 3);
    p.clips[0]!.type = 'midi';
    assert.equal(splitBeatClips(p, new Set([p.clips[0]!.id]), 5).clips[1]!.offset, 6);
  }
});

test('import validation preserves zero-duration notes and rejects negative duration', () => {
  const p = addBeatMaterial(createBeatProject(), material());
  p.patterns.pattern!.midi.notes[0]!.durationSteps = 0;
  assert.equal(sanitizeBeatProject(p).patterns.pattern!.midi.notes[0]!.durationSteps, 0);
  p.patterns.pattern!.midi.notes[0]!.durationSteps = -1;
  assert.throws(() => sanitizeBeatProject(p), /durationSteps/);
});

test('clip operations reject nonfinite timing, pitch overflow, and excessive counts', () => {
  const p = addBeatMaterial(createBeatProject(), material());
  for (const patch of [{ start: NaN }, { duration: Infinity }, { offset: NaN }, { gain: Infinity }]) {
    const invalid = { ...p, clips: [{ ...p.clips[0]!, ...patch }] };
    assert.throws(() => addBeatMaterial(invalid, material()), /invalid timing/);
  }
  assert.throws(() => addBeatMaterial({ ...p, bars: NaN }, material()), /Project bars/);
  Object.assign(p.clips[0]!, { type: 'audio', pitch: 1e10 });
  assert.throws(() => splitBeatClips(p, new Set([p.clips[0]!.id]), 1), /unsupported audio pitch|invalid timing/);
  assert.throws(() => addBeatMaterial({ ...p, clips: new Array(1_000_000).fill(p.clips[0]) }, material()), /one million clips/);
});

test('validation limits aggregate nested collections before parsing individual entries', () => {
  const p = createBeatProject();
  const automation = [0, 1].map(i => ({ id: String(i), target: 'volume', points: new Array(500001) }));
  assert.throws(() => sanitizeBeatProject({ ...p, automation }), /safe import size/);
  assert.throws(() => sanitizeBeatProject({ ...p, tracks: new Array(10001) }), /safe import size/);
});
