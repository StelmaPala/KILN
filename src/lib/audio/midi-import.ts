import type { MidiClip, MidiClipNote, MidiTrackName } from "./midi-file.ts";
import { createNoteId } from "./midi-editing.ts";

// Bound work and allocations independently of bytes (running-status events can
// be only two bytes). Reject the whole file rather than silently dropping notes.
const MAX_EVENTS = 250_000;
const MAX_NOTES = 50_000;
const MAX_TRACKS = 1024;
const MAX_BARS = 4096;

/** Lossless PPQ timing import (sixteenth-note units), without training quantization.
 * Recognized track names retain identity; unnamed nonempty tracks map in file
 * order to melody, bass, then chords. All further
 * tracks join chords, including percussion. First tempo by tick wins; default 120.
 * Sustain/controllers are not baked into note lengths. Unclosed notes are invalid.
 */
export function parseMidiClip(buffer: ArrayBuffer): MidiClip {
  if (buffer.byteLength > 10 * 1024 * 1024) throw new Error("MIDI file exceeds 10 MB limit.");
  const view = new DataView(buffer);
  let pos = 0,
    limit = view.byteLength;
  const fail = (message: string): never => {
    throw new Error(`Invalid MIDI: ${message}`);
  };
  const need = (n: number) => {
    if (pos + n > limit) fail("truncated data");
  };
  const byte = () => {
    need(1);
    return view.getUint8(pos++);
  };
  const u16 = () => byte() * 256 + byte();
  const u32 = () => byte() * 16777216 + byte() * 65536 + byte() * 256 + byte();
  const text = () => String.fromCharCode(byte(), byte(), byte(), byte());
  const vlq = () => {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = byte();
      value = value * 128 + (b & 127);
      if (!(b & 128)) return value;
    }
    return fail("variable length quantity exceeds four bytes");
  };
  const data = () => {
    const b = byte();
    if (b > 127) fail("invalid channel data byte");
    return b;
  };
  if (text() !== "MThd") fail("missing header");
  const headerLength = u32();
  if (headerLength < 6) fail("short header");
  need(headerLength);
  const format = u16(),
    trackCount = u16(),
    division = u16();
  if (format > 1) fail("only formats 0 and 1 are supported");
  if (!trackCount || (format === 0 && trackCount !== 1)) fail("invalid track count");
  if (trackCount > MAX_TRACKS) fail("track limit exceeded (1024)");
  if (!division || division & 0x8000) fail("SMPTE/zero division is unsupported; use PPQ");
  pos = 8 + headerLength;
  const notes: MidiClipNote[] = [];
  let noteTrack = 0,
    firstTempoTick = Infinity,
    bpm = 120,
    lastEnd = 0;
  let eventCount = 0,
    noteCount = 0;
  for (let t = 0; t < trackCount; t++) {
    limit = view.byteLength;
    if (text() !== "MTrk") fail("missing track chunk");
    const length = u32();
    need(length);
    limit = pos + length;
    let tick = 0,
      running = 0,
      ended = false;
    let namedTrack: MidiTrackName | undefined;
    const trackNotes: MidiClipNote[] = [];
    const active = new Map<number, { items: { tick: number; velocity: number }[]; head: number }>();
    while (pos < limit) {
      if (++eventCount > MAX_EVENTS) fail("event limit exceeded (250000)");
      tick += vlq();
      if (tick > MAX_BARS * 4 * division)
        fail("clip exceeds 4096 bars; trim or split the MIDI before importing");
      let status = byte(),
        first: number | undefined;
      if (status < 128) {
        first = status;
        status = running;
        if (!running) fail("missing running status");
      } else if (status < 240) running = status;
      if (status === 255) {
        running = 0;
        const type = byte(),
          size = vlq();
        need(size);
        if (type > 127) fail("invalid meta type");
        if (type === 3 && size <= 64) {
          const name = new TextDecoder()
            .decode(new Uint8Array(buffer, pos, size))
            .trim()
            .toLowerCase();
          if (name === "melody" || name === "bass" || name === "chords") namedTrack = name;
        }
        if (type === 81) {
          if (size !== 3) fail("invalid tempo length");
          const tempo =
            view.getUint8(pos) * 65536 + view.getUint8(pos + 1) * 256 + view.getUint8(pos + 2);
          if (!tempo) fail("zero tempo");
          if (tick < firstTempoTick) {
            bpm = 60_000_000 / tempo;
            firstTempoTick = tick;
          }
        }
        pos += size;
        if (type === 47) {
          if (size !== 0 || pos !== limit) fail("invalid end-of-track");
          lastEnd = Math.max(lastEnd, (tick * 4) / division);
          ended = true;
          break;
        }
        continue;
      }
      if (status === 240 || status === 247) {
        running = 0;
        const size = vlq();
        need(size);
        pos += size;
        continue;
      }
      if (status >= 240 || status < 128) fail("unsupported system event");
      const kind = status & 240,
        channel = status & 15;
      const a = first ?? data(),
        b = kind === 192 || kind === 208 ? 0 : data();
      const key = channel * 128 + a;
      if (kind === 144 && b > 0) {
        if (++noteCount > MAX_NOTES)
          fail("note limit exceeded (50000); split the MIDI into smaller clips before importing");
        const queue = active.get(key) ?? { items: [], head: 0 };
        queue.items.push({ tick, velocity: b });
        active.set(key, queue);
      } else if (kind === 128 || kind === 144) {
        const queue = active.get(key),
          on = queue?.items[queue.head++];
        if (on) {
          if (queue!.head === queue!.items.length) active.delete(key);
          const step = (on.tick * 4) / division,
            durationSteps = ((tick - on.tick) * 4) / division;
          trackNotes.push({
            id: createNoteId(),
            step,
            durationSteps,
            pitch: a,
            velocity: on.velocity / 127,
            track: "melody",
          });
          lastEnd = Math.max(lastEnd, step + durationSteps);
        }
      }
    }
    if (!ended) fail("missing end-of-track");
    if (active.size) fail("unclosed note");
    if (trackNotes.length) {
      const track: MidiTrackName =
        namedTrack ?? (noteTrack === 0 ? "melody" : noteTrack === 1 ? "bass" : "chords");
      noteTrack++;
      for (const note of trackNotes) {
        note.track = track;
        notes.push(note);
      }
    }
  }
  if (pos !== view.byteLength) fail("unexpected trailing data");
  notes.sort((a, b) => a.step - b.step || a.pitch - b.pitch);
  return { bpm, bars: Math.max(1, Math.ceil(lastEnd / 16)), swing: 0, notes };
}
