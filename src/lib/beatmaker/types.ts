import type { MidiClip } from "../audio/midi-file";

/** Arrangement time is quarter-note beats; MidiClip continues to use sixteenths. */
export type BeatTrack = {
  id: string;
  name: string;
  type: "audio" | "midi" | "drums";
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  effects: BeatEffect[];
};
export type BeatEffect = {
  id: string;
  type: string;
  enabled: boolean;
  parameters: Record<string, number>;
};
export type BeatClip = {
  id: string;
  trackId: string;
  sourceId: string;
  type: "audio" | "midi";
  name: string;
  start: number;
  duration: number;
  offset: number;
  gain: number;
  loop: boolean;
  muted: boolean;
  transpose: number;
  velocity: number;
  pitch: number;
  stretchMode: "original" | "preserve-pitch";
};
export type BeatPattern = { id: string; name: string; midi: MidiClip };
export type BeatAsset = {
  id: string;
  libraryId?: string;
  title: string;
  blob: Blob;
  peaks: number[];
  duration: number;
  bpm?: number;
};
export type BeatAssetInfo = Omit<BeatAsset, "blob">;
export type BeatMarker = { id: string; name: string; beat: number };
export type BeatAutomation = {
  id: string;
  trackId?: string;
  target: string;
  points: { beat: number; value: number }[];
};
export type BeatProject = {
  version: 1;
  id: string;
  name: string;
  bpm: number;
  timeSignature: [number, number];
  bars: number;
  tracks: BeatTrack[];
  clips: BeatClip[];
  patterns: Record<string, BeatPattern>;
  assets: Record<string, BeatAssetInfo>;
  markers: BeatMarker[];
  loopRegion: { start: number; end: number; enabled: boolean };
  master: { volume: number; effects: BeatEffect[] };
  automation: BeatAutomation[];
  updatedAt: number;
};
export type BeatLibraryItem = {
  id: string;
  title: string;
  category: string;
  kind: "audio" | "midi";
  generated: boolean;
  peaks: number[];
  duration: number;
  bpm?: number;
  midi?: MidiClip;
  favorite?: boolean;
};
export type BeatMaterial = { item: BeatLibraryItem; midi?: MidiClip; asset?: BeatAsset };
export type BeatEngineState = "stopped" | "playing" | "paused" | "preparing";
