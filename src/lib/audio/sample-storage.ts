import { audioBufferToWav, type RenderedSample } from "./engine";
import type { MidiClip } from "./midi-file";

const DATABASE_NAME = "kiln-sample-storage";
const STORE_NAME = "samples";
const DATABASE_VERSION = 1;

export const SAMPLE_FOLDERS = [
  "kick",
  "808",
  "snare",
  "clap",
  "perc",
  "tom",
  "hihat",
  "crash",
  "openhat",
  "zap",
  "rim",
  "cowbell",
  "bass",
  "pluck",
  "bells",
  "keys",
  "synth",
  "loops",
  "combine",
  "other",
] as const;

export type SampleFolder = (typeof SAMPLE_FOLDERS)[number];

export const SAMPLE_FOLDER_LABELS: Record<SampleFolder, string> = {
  kick: "Kick",
  "808": "808",
  snare: "Snare",
  clap: "Clap",
  perc: "Perc",
  tom: "Tom",
  hihat: "Hi-hat",
  crash: "Crash",
  openhat: "Open hat",
  zap: "Zap",
  rim: "Rim shot",
  cowbell: "Cowbell",
  bass: "Bass",
  pluck: "Pluck",
  bells: "Bells",
  keys: "Keys",
  synth: "Synth",
  loops: "Loops",
  combine: "Łączenie",
  other: "Inne",
};

export function getSampleFolder(category: string, title = "", filename = ""): SampleFolder {
  const normalized = `${category} ${title} ${filename}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");

  if (/\b(loop|loops|petla|petle)\b/.test(normalized)) return "loops";
  if (/\b(combine|laczenie|combined)\b/.test(normalized)) return "combine";
  if (/\b808\b/.test(normalized)) return "808";
  if (/\bperc\b/.test(normalized)) return "perc";
  if (/\btom\b/.test(normalized)) return "tom";
  if (/\b(openhat|open hat|open hihat|open hi hat)\b/.test(normalized)) return "openhat";
  if (/\b(hihat|hi hat|closed hat|closed hihat)\b/.test(normalized)) return "hihat";
  if (/\bkick\b/.test(normalized)) return "kick";
  if (/\bsnare\b/.test(normalized)) return "snare";
  if (/\bclap\b/.test(normalized)) return "clap";
  if (/\bcrash\b/.test(normalized)) return "crash";
  if (/\brim\b/.test(normalized)) return "rim";
  if (/\bcowbell\b/.test(normalized)) return "cowbell";
  if (/\bzap\b/.test(normalized)) return "zap";
  if (/\b(bell|bells|dzwon|kalimba|xylo)\b/.test(normalized)) return "bells";
  if (/\b(bass|sub)\b/.test(normalized)) return "bass";
  if (/\b(pluck|harp|guitar|gitara)\b/.test(normalized)) return "pluck";
  if (/\b(keys|key|piano|klawisze)\b/.test(normalized)) return "keys";
  if (/\b(synth|pad|growl|reese)\b/.test(normalized)) return "synth";
  return "other";
}

export type StoredSampleRecord = {
  id: string;
  category: string;
  createdAt: number;
  title: string;
  filename: string;
  subtitle?: string;
  bpm?: number;
  scale?: string;
  bars?: number;
  midi?: MidiClip;
  audio: Blob;
};

let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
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
      request.onerror = () => reject(request.error ?? new Error("Unable to open sample storage."));
      request.onblocked = () =>
        reject(new Error("Sample storage upgrade is blocked by another tab."));
    }).catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }

  return databasePromise;
}

export async function saveStoredSample(
  id: string,
  category: string,
  sample: RenderedSample,
): Promise<StoredSampleRecord> {
  const record: StoredSampleRecord = {
    id,
    category,
    createdAt: Date.now(),
    title: sample.title,
    filename: sample.filename,
    subtitle: sample.subtitle,
    bpm: sample.bpm,
    scale: sample.scale,
    bars: sample.bars,
    midi: sample.midi,
    audio: audioBufferToWav(sample.buffer),
  };
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(record);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Unable to save sample."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Sample storage transaction was aborted."));
  });
  return record;
}

export async function updateStoredSample(
  id: string,
  sample: RenderedSample,
): Promise<StoredSampleRecord> {
  const database = await openDatabase();
  return new Promise<StoredSampleRecord>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id) as IDBRequest<StoredSampleRecord | undefined>;
    let updated: StoredSampleRecord | undefined;
    request.onsuccess = () => {
      const current = request.result;
      if (!current) {
        transaction.abort();
        reject(new Error(`Stored sample "${id}" was not found.`));
        return;
      }
      updated = {
        ...current,
        title: sample.title,
        filename: sample.filename,
        subtitle: sample.subtitle,
        bpm: sample.bpm,
        scale: sample.scale,
        bars: sample.bars,
        audio: audioBufferToWav(sample.buffer),
      };
      store.put(updated);
    };
    request.onerror = () =>
      reject(request.error ?? new Error("Unable to read sample before editing."));
    transaction.oncomplete = () => {
      if (updated) resolve(updated);
      else reject(new Error(`Stored sample "${id}" could not be updated.`));
    };
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Unable to save the edited sample."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Sample edit transaction was aborted."));
  });
}

export async function updateStoredMidi(id: string, midi: MidiClip): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id) as IDBRequest<StoredSampleRecord | undefined>;
    request.onsuccess = () => {
      if (!request.result) {
        transaction.abort();
        reject(new Error(`Stored sample "${id}" was not found.`));
        return;
      }
      store.put({ ...request.result, midi, bpm: midi.bpm, bars: midi.bars });
    };
    request.onerror = () =>
      reject(request.error ?? new Error("Unable to read the stored MIDI sample."));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Unable to save the edited MIDI."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("MIDI edit transaction was aborted."));
  });
}

export async function getStoredSamples(): Promise<StoredSampleRecord[]> {
  const database = await openDatabase();
  const records = await new Promise<StoredSampleRecord[]>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request: IDBRequest<StoredSampleRecord[]> = transaction.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Unable to read stored samples."));
  });
  return records.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getStoredSample(id: string): Promise<StoredSampleRecord | undefined> {
  const database = await openDatabase();
  return new Promise<StoredSampleRecord | undefined>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(id) as IDBRequest<
      StoredSampleRecord | undefined
    >;
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Unable to read stored sample."));
  });
}

export async function deleteStoredSample(id: string): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Unable to delete stored sample."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Sample deletion was aborted."));
  });
}

export async function deleteAllStoredSamples(): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Unable to clear sample storage."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Sample storage clear was aborted."));
  });
}
