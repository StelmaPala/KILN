export type MidiTrainingEvent = {
  step: number;
  semitones: number;
  duration: number;
  velocity: number;
};

export type MidiTrainingPattern = {
  steps: number;
  events: MidiTrainingEvent[];
};

export type MidiTrainingSource = {
  id: string;
  name: string;
  importedAt: number;
  patterns: MidiTrainingPattern[];
};

const DATABASE_NAME = "kiln-midi-training";
const STORE_NAME = "sources";
const DATABASE_VERSION = 1;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PATTERNS_PER_SOURCE = 64;
const MIDI_STEPS_PER_BAR = 16;
const MIDI_STEPS_PER_PATTERN = MIDI_STEPS_PER_BAR * 4;

type MidiNote = {
  pitch: number;
  velocity: number;
  start: number;
  end: number;
};

let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Ta przeglądarka nie obsługuje lokalnego zapisu MIDI."));
  }

  if (!databasePromise) {
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Nie udało się otworzyć lokalnej biblioteki MIDI."));
      request.onblocked = () =>
        reject(new Error("Aktualizacja lokalnej biblioteki MIDI jest zablokowana w innej karcie."));
    }).catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }

  return databasePromise;
}

function readText(view: DataView, offset: number, length: number): string {
  let text = "";
  for (let index = 0; index < length; index++) {
    text += String.fromCharCode(view.getUint8(offset + index));
  }
  return text;
}

function readVariableLength(view: DataView, cursor: { value: number }, end: number): number {
  let value = 0;
  for (let index = 0; index < 4; index++) {
    if (cursor.value >= end) throw new Error("Plik MIDI jest niekompletny.");
    const byte = view.getUint8(cursor.value++);
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  throw new Error("Plik MIDI zawiera nieprawidłową długość zdarzenia.");
}

function parseTrack(view: DataView, start: number, end: number): MidiNote[] {
  const cursor = { value: start };
  const notes: MidiNote[] = [];
  const activeNotes = new Map<string, MidiNote[]>();
  let tick = 0;
  let runningStatus = 0;
  let lastTick = 0;

  while (cursor.value < end) {
    tick += readVariableLength(view, cursor, end);
    lastTick = tick;

    let status = view.getUint8(cursor.value++);
    let firstDataByte: number | undefined;
    if (status < 0x80) {
      if (runningStatus < 0x80 || runningStatus >= 0xf0) {
        throw new Error("Plik MIDI zawiera nieprawidłowy running status.");
      }
      firstDataByte = status;
      status = runningStatus;
    } else if (status < 0xf0) {
      runningStatus = status;
    }

    if (status === 0xff) {
      if (cursor.value >= end) throw new Error("Plik MIDI jest niekompletny.");
      cursor.value += 1;
      const length = readVariableLength(view, cursor, end);
      cursor.value += length;
      if (cursor.value > end) throw new Error("Plik MIDI zawiera niekompletne zdarzenie.");
      runningStatus = 0;
      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      const length = readVariableLength(view, cursor, end);
      cursor.value += length;
      if (cursor.value > end) throw new Error("Plik MIDI zawiera niekompletne zdarzenie.");
      runningStatus = 0;
      continue;
    }

    if (status >= 0xf0) {
      throw new Error("Plik MIDI zawiera nieobsługiwane zdarzenie systemowe.");
    }

    const eventType = status & 0xf0;
    const channel = status & 0x0f;
    const dataLength = eventType === 0xc0 || eventType === 0xd0 ? 1 : 2;
    const data1 = firstDataByte ?? view.getUint8(cursor.value++);
    const data2 = dataLength === 2 ? view.getUint8(cursor.value++) : 0;
    if (cursor.value > end) throw new Error("Plik MIDI zawiera niekompletne zdarzenie.");

    if (channel === 9) continue;
    if (eventType === 0x90 && data2 > 0) {
      const key = `${channel}:${data1}`;
      const active = activeNotes.get(key) ?? [];
      active.push({ pitch: data1, velocity: data2, start: tick, end: tick });
      activeNotes.set(key, active);
    } else if (eventType === 0x80 || (eventType === 0x90 && data2 === 0)) {
      const key = `${channel}:${data1}`;
      const active = activeNotes.get(key);
      const note = active?.shift();
      if (note) {
        note.end = tick;
        notes.push(note);
        if (active?.length === 0) activeNotes.delete(key);
      }
    }
  }

  for (const active of activeNotes.values()) {
    for (const note of active) {
      note.end = Math.max(lastTick, note.start + 1);
      notes.push(note);
    }
  }

  return notes;
}

function patternsFromTrack(notes: MidiNote[], ticksPerQuarter: number): MidiTrainingPattern[] {
  const inMelodicRange = notes.filter((note) => note.pitch >= 48 && note.pitch <= 96);
  const selectedNotes = inMelodicRange.length >= 4 ? inMelodicRange : notes;
  if (selectedNotes.length < 4) return [];

  const ticksPerStep = ticksPerQuarter / 4;
  const quantized = selectedNotes.map((note) => ({
    pitch: note.pitch,
    velocity: note.velocity / 127,
    step: Math.max(0, Math.round(note.start / ticksPerStep)),
    duration: Math.max(1, Math.round((note.end - note.start) / ticksPerStep)),
  }));
  const byStep = new Map<number, (typeof quantized)[number]>();
  for (const note of quantized) {
    const current = byStep.get(note.step);
    if (!current || note.pitch > current.pitch) byStep.set(note.step, note);
  }

  const events = [...byStep.values()].sort((a, b) => a.step - b.step);
  if (events.length < 4) return [];

  const firstStep = events[0]!.step;
  const medianPitch = [...events].sort((a, b) => a.pitch - b.pitch)[Math.floor(events.length / 2)]!
    .pitch;
  const lastStep = events[events.length - 1]!.step - firstStep;
  const patternCount = Math.ceil((lastStep + 1) / MIDI_STEPS_PER_PATTERN);
  const patterns: MidiTrainingPattern[] = [];

  for (let patternIndex = 0; patternIndex < patternCount; patternIndex++) {
    const patternStart = firstStep + patternIndex * MIDI_STEPS_PER_PATTERN;
    const patternEvents = events
      .filter(
        (event) => event.step >= patternStart && event.step < patternStart + MIDI_STEPS_PER_PATTERN,
      )
      .map((event) => ({
        step: event.step - patternStart,
        semitones: Math.max(-24, Math.min(24, event.pitch - medianPitch)),
        duration: Math.max(1, Math.min(16, event.duration)),
        velocity: Math.max(0.35, Math.min(1, event.velocity)),
      }));

    if (patternEvents.length >= 3) {
      const lastEventStep = patternEvents[patternEvents.length - 1]!.step;
      const steps = Math.min(
        MIDI_STEPS_PER_PATTERN,
        Math.max(MIDI_STEPS_PER_BAR, Math.ceil((lastEventStep + 1) / MIDI_STEPS_PER_BAR) * 16),
      );
      patterns.push({ steps, events: patternEvents });
    }
  }

  return patterns;
}

export function parseMidiPatterns(buffer: ArrayBuffer): MidiTrainingPattern[] {
  const view = new DataView(buffer);
  if (view.byteLength < 14 || readText(view, 0, 4) !== "MThd") {
    throw new Error("To nie jest prawidłowy plik Standard MIDI (.mid / .midi).");
  }

  const headerLength = view.getUint32(4);
  if (headerLength < 6 || 8 + headerLength > view.byteLength) {
    throw new Error("Nagłówek pliku MIDI jest niekompletny.");
  }
  const format = view.getUint16(8);
  const trackCount = view.getUint16(10);
  const division = view.getUint16(12);
  if (format > 1)
    throw new Error("Format MIDI 2 nie jest obsługiwany; użyj pliku MIDI typu 0 lub 1.");
  if ((division & 0x8000) !== 0 || division === 0) {
    throw new Error("Plik MIDI musi używać standardowego podziału na uderzenia (PPQ).");
  }

  let offset = 8 + headerLength;
  const tracks: MidiNote[][] = [];
  for (let track = 0; track < trackCount; track++) {
    if (offset + 8 > view.byteLength || readText(view, offset, 4) !== "MTrk") {
      throw new Error("Plik MIDI zawiera uszkodzoną ścieżkę.");
    }
    const length = view.getUint32(offset + 4);
    const start = offset + 8;
    const end = start + length;
    if (end > view.byteLength) throw new Error("Ścieżka MIDI jest niekompletna.");
    tracks.push(parseTrack(view, start, end));
    offset = end;
  }

  const candidateTracks = tracks
    .map((notes) => ({ notes, patterns: patternsFromTrack(notes, division) }))
    .filter((track) => track.patterns.length > 0)
    .sort((a, b) => b.notes.length - a.notes.length);
  const patterns = candidateTracks.flatMap((track) => track.patterns);
  if (patterns.length === 0) {
    throw new Error("Nie znaleziono wystarczającej liczby nut melodycznych w pliku MIDI.");
  }
  return patterns.slice(0, MAX_PATTERNS_PER_SOURCE);
}

export async function importMidiSource(file: File): Promise<MidiTrainingSource> {
  if (!/\.(mid|midi)$/i.test(file.name)) {
    throw new Error("Wybierz plik z rozszerzeniem .mid lub .midi.");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("Plik MIDI przekracza limit 10 MB.");
  }

  const patterns = parseMidiPatterns(await file.arrayBuffer());
  const source: MidiTrainingSource = {
    id: crypto.randomUUID(),
    name: file.name,
    importedAt: Date.now(),
    patterns,
  };
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(source);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Nie udało się zapisać wzorca MIDI."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Zapis wzorca MIDI został przerwany."));
  });
  return source;
}

export async function getMidiTrainingSources(): Promise<MidiTrainingSource[]> {
  const database = await openDatabase();
  const sources = await new Promise<MidiTrainingSource[]>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll() as IDBRequest<
      MidiTrainingSource[]
    >;
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Nie udało się odczytać zapisanych wzorców MIDI."));
  });
  return sources.sort((a, b) => b.importedAt - a.importedAt);
}

export async function deleteMidiTrainingSource(id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Nie udało się usunąć wzorca MIDI."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Usuwanie wzorca MIDI zostało przerwane."));
  });
}
