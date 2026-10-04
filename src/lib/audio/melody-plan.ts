export const LOOP_STYLES = [
  "melodic",
  "dark",
  "sad",
  "arp",
  "melody",
  "bells",
  "trap",
  "rnb",
  "ambient",
  "cinematic",
  "game",
  "experimental",
  "pop",
  "hiphop",
  "reggaeton",
  "drill",
  "afrobeats",
  "house",
  "lofi",
  "synthwave",
] as const;
export type LoopStyle = (typeof LOOP_STYLES)[number];
export type LoopStyleSelection = LoopStyle | "random";

export const LOOP_STYLE_LABELS: Record<LoopStyle, string> = {
  melodic: "Melodic",
  dark: "Dark",
  sad: "Sad",
  arp: "Arpeggio",
  melody: "Melodia",
  bells: "Bells",
  trap: "Trap",
  rnb: "R&B",
  ambient: "Ambient",
  cinematic: "Cinematic",
  game: "Game",
  experimental: "Experimental",
  pop: "Pop",
  hiphop: "Hip-hop",
  reggaeton: "Reggaeton",
  drill: "Drill",
  afrobeats: "Afrobeats",
  house: "House",
  lofi: "Lo-fi",
  synthwave: "Synthwave",
};

export type MelodyPlan = {
  title: string;
  bpm: number;
  key: string;
  mode: "Major" | "Minor";
  style: LoopStyle;
  lead: number[];
  bass: number[];
};

export function tileSequence(motif: number[], steps: number): number[] {
  if (motif.length === 0) return new Array<number>(steps).fill(0);
  const out = new Array<number>(steps);
  for (let i = 0; i < steps; i++) out[i] = motif[i % motif.length] ?? 0;
  return out;
}

export function runLength(seq: number[], index: number): number {
  const value = seq[index] ?? 0;
  if (value === 0) return 1;
  let n = 1;
  while (index + n < seq.length && seq[index + n] === value) n += 1;
  return Math.min(n, 8);
}
