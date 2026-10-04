import assert from "node:assert/strict";
import test from "node:test";
import {
  clipSlice,
  clipGain,
  positionAt,
  projectEnd,
  secondsPerBeat,
  trackGain,
  transportSpans,
} from "./scheduling.ts";
import type { BeatClip, BeatProject, BeatTrack } from "./types.ts";
const track: BeatTrack = {
  id: "t",
  name: "Track",
  type: "audio",
  volume: 0.7,
  pan: 0,
  mute: false,
  solo: false,
  effects: [],
};
const clip: BeatClip = {
  id: "c",
  trackId: "t",
  sourceId: "a",
  type: "audio",
  name: "Clip",
  start: 2,
  duration: 8,
  offset: 1,
  gain: 0.5,
  loop: false,
  muted: false,
  transpose: 0,
  velocity: 1,
  pitch: 0,
  stretchMode: "original",
};
const project: BeatProject = {
  version: 1,
  id: "p",
  name: "Project",
  bpm: 120,
  bars: 4,
  timeSignature: [4, 4],
  tracks: [track],
  clips: [clip],
  patterns: {},
  assets: {},
  markers: [],
  loopRegion: { start: 4, end: 8, enabled: false },
  master: { volume: 0.8, effects: [] },
  automation: [],
  updatedAt: 0,
};
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
test("seek inside a trimmed clip uses source offset plus elapsed time", () => {
  assert.deepEqual(clipSlice(clip, 10, 120, 4, 8), { beat: 4, offset: 1.5, duration: 2, rate: 1 });
});
test("split clips retain the same source phase", () => {
  const unsplit = clipSlice(clip, 10, 120, 6, 10)!;
  const right = clipSlice({ ...clip, start: 6, duration: 4, offset: 5 }, 10, 120, 6, 10)!;
  assert.deepEqual(right, unsplit);
});
test("source looping wraps offset and sustains across many repetitions", () => {
  assert.deepEqual(clipSlice({ ...clip, loop: true }, 1, 120, 7, 10), {
    beat: 7,
    offset: 0,
    duration: 1.5,
    rate: 1,
  });
});
test("original audio does not change rate on BPM changes", () => {
  assert.equal(clipSlice(clip, 10, 60, 2, 10)!.rate, 1);
  assert.equal(clipSlice(clip, 10, 180, 2, 10)!.rate, 1);
  near(clipSlice(clip, 10, 60, 4, 8)!.offset, 3);
});
test("explicit pitch changes rate and remaining audible duration", () => {
  const slice = clipSlice({ ...clip, pitch: 12 }, 3, 120, 3, 10)!;
  assert.equal(slice.rate, 2);
  near(slice.offset, 1.5);
  near(slice.duration, 0.75);
});
test("nonlooping exhausted sources and muted clips schedule nothing", () => {
  assert.equal(clipSlice(clip, 1, 120, 6, 10), undefined);
  assert.equal(clipSlice({ ...clip, muted: true }, 10, 120, 2, 10), undefined);
  assert.equal(clipSlice(clip, 10, 120, 10, 12), undefined);
});
test("reserved stretch mode rejects explicitly", () => {
  assert.throws(
    () => clipSlice({ ...clip, stretchMode: "preserve-pitch" }, 10, 120, 0, 10),
    /not supported/,
  );
});
test("global loop crossing splits an absolute audio window", () => {
  const p = { ...project, loopRegion: { start: 4, end: 8, enabled: true } };
  assert.deepEqual(transportSpans(p, 7.5, 0.5, 20), [
    { beat: 7.5, end: 8, time: 20, boundary: 8 },
    { beat: 4, end: 4.5, time: 20.25, boundary: 8 },
  ]);
  near(positionAt(p, 7.5, 0.5), 4.5);
  near(positionAt(p, 7.5, 4.5), 4.5);
  assert.equal(positionAt(p, 8, 0), 4);
});
test("loop crossing preserves source phase at both sides", () => {
  const p = { ...project, loopRegion: { start: 4, end: 8, enabled: true } };
  const slices = transportSpans(p, 7, 1).map((span) =>
    clipSlice({ ...clip, loop: true }, 1.25, p.bpm, span.beat, span.end)!,
  );
  near(slices[0].offset, 0.5);
  near(slices[1].offset, 0.25);
});
test("transport stops at end and respects denominator in bar duration", () => {
  assert.equal(positionAt(project, 15, 20), 16);
  assert.deepEqual(transportSpans(project, 15, 2), [{ beat: 15, end: 16, time: 0, boundary: 16 }]);
  assert.equal(projectEnd({ ...project, clips: [], timeSignature: [6, 8] }), 12);
  assert.throws(() => secondsPerBeat(0), /BPM/);
});
test("group gain is clip × track × master; mute and solo gate tracks", () => {
  near(clip.gain * trackGain(track, [track]) * project.master.volume, 0.28);
  assert.equal(trackGain({ ...track, mute: true }, [track]), 0);
  const solo = { ...track, id: "solo", solo: true, volume: 0.4 };
  assert.equal(trackGain(track, [track, solo]), 0);
  assert.equal(trackGain(solo, [track, solo]), 0.4);
  assert.equal(trackGain({ ...solo, mute: true }, [solo]), 0);
});
test("adjacent lookahead windows have a stable occurrence identity", () => {
  const first = transportSpans(project, 3, 0.2, 100)[0];
  const next = transportSpans(project, 3.4, 0.2, 100.2)[0];
  near(first.time - first.beat * 0.5, next.time - next.beat * 0.5);
});

test("a global loop may include silence beyond the arrangement end", () => {
  const p = { ...project, loopRegion: { start: 12, end: 20, enabled: true } };
  assert.equal(positionAt(p, 15, 1), 17);
  assert.equal(positionAt(p, 19, 1), 13);
});

test("MIDI velocity scales normalized pattern output and leaves audio gain unchanged", () => {
  const midi: BeatClip = { ...clip, type: "midi", velocity: 0.25 };
  near(clipGain(midi), 0.125);
  near(clipGain({ ...midi, velocity: 0.5 }) / clipGain(midi), 2);
  near(clipGain(midi) * trackGain(track, [track]) * project.master.volume, 0.07);
  assert.equal(clipGain({ ...midi, velocity: 0 }), 0);
  assert.equal(clipGain({ ...clip, velocity: 0.25 }), clip.gain);
});
test("pitched audio split advances source offset by delta times playback rate", () => {
  const pitched = { ...clip, pitch: 12 };
  const right = { ...pitched, start: 6, duration: 4, offset: clip.offset + 4 * 2 };
  assert.deepEqual(clipSlice(pitched, 10, 120, 6, 10), clipSlice(right, 10, 120, 6, 10));
});
test("128 bars need only a lookahead span, not a full arrangement render", () => {
  const p = { ...project, bars: 128 };
  const spans = transportSpans(p, 256, 0.2, 50);
  assert.equal(spans.length, 1);
  near(spans[0].end - spans[0].beat, 0.4);
  assert.equal(spans[0].boundary, 512);
});

test("project end handles one million clips without spreading function arguments", () => {
  const clips = Array<BeatClip>(1_000_000).fill(clip);
  clips[clips.length - 1] = { ...clip, start: 1000, duration: 4 };
  assert.equal(projectEnd({ ...project, clips }), 1004);
});
