import type { BeatClip, BeatProject, BeatTrack } from "./types.ts";

export const secondsPerBeat = (bpm: number): number => {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error("BPM must be greater than zero.");
  return 60 / bpm;
};
export const projectEnd = (p: BeatProject): number =>
  p.clips.reduce(
    (end, clip) => Math.max(end, clip.start + clip.duration),
    Math.max(0, (p.bars * p.timeSignature[0] * 4) / p.timeSignature[1]),
  );
export function loopBounds(p: BeatProject): { start: number; end: number } | undefined {
  const r = p.loopRegion;
  return r.enabled && r.start >= 0 && r.end > r.start ? r : undefined;
}
export function positionAt(p: BeatProject, beat: number, elapsedSeconds: number): number {
  const next = beat + Math.max(0, elapsedSeconds) / secondsPerBeat(p.bpm);
  const loop = loopBounds(p);
  if (loop)
    return next >= loop.end ? loop.start + ((next - loop.start) % (loop.end - loop.start)) : next;
  return Math.min(next, projectEnd(p));
}
export type TransportSpan = { beat: number; end: number; time: number; boundary: number };
/** Splits an audio-clock window at transport wraps, retaining the full occurrence boundary. */
export function transportSpans(
  p: BeatProject,
  beat: number,
  seconds: number,
  time = 0,
): TransportSpan[] {
  const result: TransportSpan[] = [];
  const spb = secondsPerBeat(p.bpm);
  const loop = loopBounds(p);
  let cursor = positionAt(p, beat, 0);
  let remaining = seconds;
  while (remaining > 1e-9) {
    const boundary = loop?.end ?? projectEnd(p);
    const duration = Math.min(remaining, (boundary - cursor) * spb);
    if (duration <= 1e-9) break;
    result.push({ beat: cursor, end: cursor + duration / spb, time, boundary });
    time += duration;
    remaining -= duration;
    cursor += duration / spb;
    if (loop && cursor >= loop.end - 1e-9) cursor = loop.start;
  }
  return result;
}
export function trackGain(track: BeatTrack, tracks: readonly BeatTrack[]): number {
  return track.mute || (tracks.some((t) => t.solo) && !track.solo) ? 0 : Math.max(0, track.volume);
}
/** MIDI preview normalizes its render, so clip velocity belongs after that render. */
export function clipGain(clip: BeatClip): number {
  return Math.max(0, clip.gain) * (clip.type === "midi" ? Math.max(0, clip.velocity) : 1);
}
export type ClipSlice = { beat: number; offset: number; duration: number; rate: number };
/** Offset is buffer seconds; duration is wall-clock seconds, independent of playback rate. */
export function clipSlice(
  clip: BeatClip,
  bufferDuration: number,
  bpm: number,
  from: number,
  to: number,
): ClipSlice | undefined {
  if (clip.stretchMode !== "original")
    throw new Error("Preserve-pitch stretching is not supported. Choose Original playback.");
  if (clip.muted || bufferDuration <= 0) return;
  const spb = secondsPerBeat(bpm);
  const beat = Math.max(from, clip.start);
  const end = Math.min(to, clip.start + clip.duration);
  const rate = 2 ** (clip.pitch / 12);
  let offset = clip.offset * spb + (beat - clip.start) * spb * rate;
  if (clip.loop) offset = ((offset % bufferDuration) + bufferDuration) % bufferDuration;
  const duration = Math.min(
    (end - beat) * spb,
    clip.loop ? Infinity : (bufferDuration - offset) / rate,
  );
  if (duration <= 1e-9 || offset < 0 || !Number.isFinite(rate) || rate <= 0) return;
  return { beat, offset, duration, rate };
}
