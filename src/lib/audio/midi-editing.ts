import type { MidiClip, MidiClipNote } from "./midi-file.ts";

export const SNAP_OPTIONS: { label: string; value: number }[] = [
  { label: "None", value: 0 },
  { label: "Bar", value: 16 },
  ...[2, 4, 8, 16, 32, 64].flatMap((n) => [
    { label: `1/${n}`, value: 16 / n },
    { label: `1/${n} triplet`, value: 32 / (3 * n) },
  ]),
];
export const EDITOR_SCALES: Record<string, readonly number[]> = {
  Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  "Natural Minor": [0, 2, 3, 5, 7, 8, 10],
  "Harmonic Minor": [0, 2, 3, 5, 7, 8, 11],
  "Melodic Minor": [0, 2, 3, 5, 7, 9, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  Locrian: [0, 1, 3, 5, 6, 8, 10],
  "Major Pentatonic": [0, 2, 4, 7, 9],
  "Minor Pentatonic": [0, 3, 5, 7, 10],
  Blues: [0, 3, 5, 6, 7, 10],
  "Whole Tone": [0, 2, 4, 6, 8, 10],
};
export const CHORD_SHAPES: Record<string, number[]> = {
  Single: [0],
  Major: [0, 4, 7],
  Minor: [0, 3, 7],
  Diminished: [0, 3, 6],
  Augmented: [0, 4, 8],
  Sus2: [0, 2, 7],
  Sus4: [0, 5, 7],
  Power: [0, 7],
  "Major 7": [0, 4, 7, 11],
  "Minor 7": [0, 3, 7, 10],
  "Dominant 7": [0, 4, 7, 10],
  "Diminished 7": [0, 3, 6, 9],
  "Half Diminished 7": [0, 3, 6, 10],
  "Minor Major 7": [0, 3, 7, 11],
  "Major 6": [0, 4, 7, 9],
  "Minor 6": [0, 3, 7, 9],
  "Major 9": [0, 4, 7, 11, 14],
  "Minor 9": [0, 3, 7, 10, 14],
  "Dominant 9": [0, 4, 7, 10, 14],
  Add9: [0, 4, 7, 14],
};

let nextId = 0;
export function createNoteId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `note-${Date.now().toString(36)}-${(nextId++).toString(36)}`
  );
}
export function ensureNoteIds(clip: MidiClip): MidiClip {
  const reserved = new Set(clip.notes.map((n) => n.id).filter(Boolean));
  const seen = new Set<string>();
  return {
    ...clip,
    notes: clip.notes.map((n) => {
      let id = n.id;
      if (!id || seen.has(id)) {
        do {
          id = createNoteId();
        } while (reserved.has(id));
        reserved.add(id);
      }
      seen.add(id);
      return { ...n, id };
    }),
  };
}
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const finite = (x: number | undefined, fallback: number) =>
  x !== undefined && Number.isFinite(x) ? x : fallback;
const pc = (n: number) => ((n % 12) + 12) % 12;
export function scalePitches(key: string, scale: string): number[] {
  const match = /^([a-g])([#b♯♭]?)$/i.exec(key.trim());
  const root = match
    ? ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1]!.toUpperCase()] ?? 0) +
      (/[#♯]/.test(match[2]!) ? 1 : /[b♭]/.test(match[2]!) ? -1 : 0)
    : 0;
  const name = Object.keys(EDITOR_SCALES).find((s) => s.toLowerCase() === scale.toLowerCase());
  return EDITOR_SCALES[name ?? "Chromatic"]!.map((n) => pc(n + root));
}
/** Nearest legal MIDI pitch; equidistant ties choose the lower pitch. */
export function snapPitch(pitch: number, pitchClasses: readonly number[]): number {
  const target = clamp(finite(pitch, 60), 0, 127);
  const allowed = new Set(pitchClasses.filter(Number.isFinite).map(pc));
  let best = Math.round(target),
    distance = Infinity;
  for (let p = 0; p <= 127; p++)
    if (allowed.has(p % 12) && Math.abs(p - target) < distance) {
      best = p;
      distance = Math.abs(p - target);
    }
  return best;
}

type Options = {
  amount?: number;
  grid?: number;
  strength?: number;
  length?: boolean;
  timing?: number;
  velocity?: number;
  pitch?: number;
  octave?: number;
  seed?: number;
  direction?: "up" | "down";
  factor?: number;
};
const MIN_LENGTH = 1 / 64;

/** Selection only. Group operations constrain the whole group, never drop notes.
 * Unknown operations and empty selections are no-ops. Random amounts are symmetric
 * maximum deviations; length uses amount as a relative deviation. Strum timing is
 * the total spread of each same-track chord, with a linear velocity falloff.
 */
export function transformNotes(
  clip: MidiClip,
  ids: Set<string>,
  operation: string,
  options: Options = {},
): MidiClip {
  const selected = clip.notes.filter((n) => n.id !== undefined && ids.has(n.id));
  if (!selected.length) return clip;
  const supported = [
    "transpose",
    "reverse",
    "flip",
    "invert",
    "stretch",
    "velocity",
    "quantize",
    "legato",
    "humanize",
    "randomize",
    "strum",
  ];
  if (!supported.includes(operation)) return clip;
  // Identity edits must preserve imported sub-grid/quiet notes exactly.
  const amount = finite(options.amount, 0);
  const positive = (value: number | undefined) => finite(value, 0) > 0;
  if (
    (operation === "transpose" && Math.round(amount) === 0) ||
    (["stretch", "velocity"].includes(operation) && finite(options.factor, 1) === 1) ||
    (operation === "quantize" &&
      (finite(options.grid, 1) <= 0 || finite(options.strength, 1) <= 0)) ||
    (["humanize", "randomize", "strum"].includes(operation) &&
      !positive(options.timing) &&
      !positive(options.velocity) &&
      (operation === "strum" || !options.length || amount === 0) &&
      (operation !== "randomize" || (!positive(options.pitch) && !positive(options.octave))))
  )
    return clip;
  const end = clip.bars * 16;
  const start = Math.min(...selected.map((n) => n.step));
  const last = Math.max(...selected.map((n) => n.step + n.durationSteps));
  const low = Math.min(...selected.map((n) => n.pitch));
  const high = Math.max(...selected.map((n) => n.pitch));
  const shift = clamp(Math.round(amount), -low, 127 - high);
  const minFactor = Math.max(
    0,
    ...selected.map((n) => (n.durationSteps > 0 ? MIN_LENGTH / n.durationSteps : 0)),
  );
  const maxFactor = last > start ? (end - start) / (last - start) : Infinity;
  const factor = clamp(finite(options.factor, 1), minFactor, Math.max(minFactor, maxFactor));
  let state = finite(options.seed, 123456789) >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const jitter = (max: number | undefined) => (random() * 2 - 1) * Math.max(0, finite(max, 0));
  const classes = scalePitches(
    clip.key ?? clip.generation?.key ?? "C",
    clip.scale ?? clip.generation?.mode ?? "Chromatic",
  );
  const scale = Array.from({ length: 128 }, (_, i) => i).filter((p) => classes.includes(p % 12));
  const changes = new Map<MidiClipNote, MidiClipNote>();
  for (const original of selected) {
    const n = { ...original };
    switch (operation) {
      case "transpose":
        n.pitch += shift;
        break;
      case "reverse":
      case "flip":
        n.step = start + last - n.step - n.durationSteps;
        break;
      case "invert":
        n.pitch = low + high - n.pitch;
        break;
      case "stretch":
        n.step = start + (n.step - start) * factor;
        n.durationSteps *= factor;
        break;
      case "velocity":
        n.velocity *= finite(options.factor, 1);
        break;
      case "quantize": {
        const grid = finite(options.grid, 1),
          strength = clamp(finite(options.strength, 1), 0, 1);
        if (grid > 0) {
          n.step += (Math.round(n.step / grid) * grid - n.step) * strength;
          if (options.length)
            n.durationSteps +=
              (Math.round(n.durationSteps / grid) * grid - n.durationSteps) * strength;
        }
        break;
      }
      case "legato": {
        const next = Math.min(
          end,
          ...selected
            .filter((other) => other.track === n.track && other.step > n.step)
            .map((other) => other.step),
        );
        n.durationSteps = next - n.step;
        break;
      }
      case "humanize":
      case "randomize": {
        n.step += jitter(options.timing);
        n.velocity += jitter(options.velocity);
        if (options.length) n.durationSteps *= 1 + jitter(Math.abs(amount));
        if (operation === "randomize") {
          const degrees = Math.max(0, Math.round(finite(options.pitch, 0)));
          if (degrees) {
            const index = scale.indexOf(snapPitch(n.pitch, classes));
            n.pitch =
              scale[
                clamp(
                  index + Math.floor(random() * (degrees * 2 + 1)) - degrees,
                  0,
                  scale.length - 1,
                )
              ]!;
          }
          if (random() < clamp(finite(options.octave, 0), 0, 1))
            n.pitch += random() < 0.5 ? -12 : 12;
        }
        break;
      }
      case "strum": {
        const chord = selected
          .filter((other) => other.step === original.step && other.track === original.track)
          .sort((a, b) => (options.direction === "down" ? b.pitch - a.pitch : a.pitch - b.pitch));
        const ratio = chord.length > 1 ? chord.indexOf(original) / (chord.length - 1) : 0;
        const room = Math.min(...chord.map((other) => end - other.step - other.durationSteps));
        n.step += ratio * Math.min(Math.max(0, finite(options.timing, 0)), Math.max(0, room));
        n.velocity -= ratio * Math.max(0, finite(options.velocity, 0));
        break;
      }
    }
    // Only bound changed dimensions: velocity edits must not quantize imported
    // micro-notes, and timing edits must not increase imported quiet velocities.
    if (n.pitch !== original.pitch) n.pitch = clamp(Math.round(n.pitch), 0, 127);
    if (n.velocity !== original.velocity) n.velocity = clamp(n.velocity, 0.01, 1);
    if (n.durationSteps !== original.durationSteps)
      n.durationSteps = clamp(n.durationSteps, MIN_LENGTH, Math.max(MIN_LENGTH, end));
    // Move overflowing notes back intact instead of deleting or shortening them.
    if (n.step !== original.step || n.durationSteps !== original.durationSteps)
      n.step = clamp(n.step, 0, Math.max(0, end - n.durationSteps));
    changes.set(original, n);
  }
  return { ...clip, notes: clip.notes.map((n) => changes.get(n) ?? n) };
}
