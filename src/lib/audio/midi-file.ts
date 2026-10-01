import type { LoopInstrument } from "./loop-instruments";

export type MidiTrackName = "melody" | "bass" | "chords";

export type MidiClipNote = {
  step: number;
  durationSteps: number;
  pitch: number;
  velocity: number;
  track: MidiTrackName;
  voice?: "lead" | "pluck" | "bells";
};

export type MidiClip = {
  bpm: number;
  bars: number;
  swing: number;
  notes: MidiClipNote[];
  instrument?: LoopInstrument;
};

const TICKS_PER_QUARTER = 480;

function writeUint16(bytes: number[], value: number): void {
  bytes.push((value >>> 8) & 0xff, value & 0xff);
}

function writeUint32(bytes: number[], value: number): void {
  bytes.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}

function variableLength(value: number): number[] {
  let remaining = Math.max(0, Math.round(value));
  const bytes = [remaining & 0x7f];
  while ((remaining >>>= 7) > 0) bytes.unshift((remaining & 0x7f) | 0x80);
  return bytes;
}

function stepToTicks(step: number, swing: number): number {
  const sixteenthTicks = TICKS_PER_QUARTER / 4;
  return Math.round(step * sixteenthTicks + (step % 2 === 1 ? sixteenthTicks * swing : 0));
}

function makeTrack(events: number[]): number[] {
  return [0x4d, 0x54, 0x72, 0x6b, ...uint32Bytes(events.length), ...events];
}

function uint32Bytes(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function makeTempoTrack(bpm: number): number[] {
  const microsecondsPerQuarter = Math.round(60_000_000 / bpm);
  const events = [
    0x00,
    0xff,
    0x51,
    0x03,
    (microsecondsPerQuarter >>> 16) & 0xff,
    (microsecondsPerQuarter >>> 8) & 0xff,
    microsecondsPerQuarter & 0xff,
    0x00,
    0xff,
    0x58,
    0x04,
    0x04,
    0x02,
    0x18,
    0x08,
    0x00,
    0xff,
    0x2f,
    0x00,
  ];
  return makeTrack(events);
}

function makeNoteTrack(notes: MidiClipNote[], channel: number, swing: number): number[] {
  const events: Array<{ tick: number; priority: number; bytes: number[] }> = [];
  for (const note of notes) {
    const start = stepToTicks(note.step, swing);
    const end = Math.max(start + 1, stepToTicks(note.step + note.durationSteps, swing));
    const pitch = Math.max(0, Math.min(127, Math.round(note.pitch)));
    const velocity = Math.max(1, Math.min(127, Math.round(note.velocity * 127)));
    events.push({
      tick: start,
      priority: 1,
      bytes: [0x90 | channel, pitch, velocity],
    });
    events.push({
      tick: end,
      priority: 0,
      bytes: [0x80 | channel, pitch, 0],
    });
  }
  events.sort((a, b) => a.tick - b.tick || a.priority - b.priority);

  const bytes: number[] = [];
  let previousTick = 0;
  for (const event of events) {
    bytes.push(...variableLength(event.tick - previousTick), ...event.bytes);
    previousTick = event.tick;
  }
  bytes.push(...variableLength(0), 0xff, 0x2f, 0x00);
  return makeTrack(bytes);
}

export function serializeMidiClip(clip: MidiClip): Uint8Array {
  const tracks = [
    makeTempoTrack(clip.bpm),
    makeNoteTrack(
      clip.notes.filter((note) => note.track === "melody"),
      0,
      clip.swing,
    ),
    makeNoteTrack(
      clip.notes.filter((note) => note.track === "bass"),
      1,
      clip.swing,
    ),
    makeNoteTrack(
      clip.notes.filter((note) => note.track === "chords"),
      2,
      clip.swing,
    ),
  ];
  const header: number[] = [0x4d, 0x54, 0x68, 0x64];
  writeUint32(header, 6);
  writeUint16(header, 1);
  writeUint16(header, tracks.length);
  writeUint16(header, TICKS_PER_QUARTER);
  return new Uint8Array([...header, ...tracks.flat()]);
}

export function downloadMidiClip(clip: MidiClip, filename: string): void {
  const bytes = serializeMidiClip(clip);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: "audio/midi" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
