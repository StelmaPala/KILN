import type { BeatClip } from "@/lib/beatmaker/types";

type PatternInstance = Pick<BeatClip, "start" | "duration" | "offset" | "loop">;

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
const modulo = (value: number, length: number) => ((value % length) + length) % length;

/** Project beats map to source beats, including trimmed and repeated instances. */
export function patternProgress(clip: PatternInstance, length: number, beat: number): number {
  if (!(length > 0) || !Number.isFinite(beat)) return 0;
  const source = clip.offset + clamp(beat - clip.start, clip.duration);
  return (clip.loop ? modulo(source, length) : clamp(source, length)) / length;
}

/** Seeking in the editor stays within the currently viewed arrangement instance. */
export function patternSeekBeat(
  clip: PatternInstance,
  length: number,
  fraction: number,
  beat: number,
): number {
  if (!(length > 0)) return clip.start;
  const source = clamp(fraction, 1) * length;
  let elapsed = source - clip.offset;
  if (clip.loop) {
    const currentSource = clip.offset + clamp(beat - clip.start, clip.duration);
    elapsed += Math.floor(currentSource / length) * length;
    if (elapsed < 0) elapsed += length;
    if (elapsed > clip.duration && elapsed - length >= 0) elapsed -= length;
  }
  return clip.start + clamp(elapsed, clip.duration);
}
