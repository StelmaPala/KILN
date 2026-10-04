import { getAudioContext } from "./engine";
import { getStoredSample } from "./sample-storage";

export const LOOP_INSTRUMENTS = [
  {
    id: "synth",
    label: "Syntezator KILN",
    group: "Syntezator KILN",
    filename: null,
    rootMidi: 60,
  },
  {
    id: "keys-clean",
    label: "Clean Keys",
    group: "Piano i klawisze",
    filename: "keys-clean.wav",
    rootMidi: 60,
  },
  {
    id: "keys-cozy",
    label: "Cozy Keys",
    group: "Piano i klawisze",
    filename: "keys-cozy.wav",
    rootMidi: 36,
  },
  {
    id: "piano-deep",
    label: "Deep Piano",
    group: "Piano i klawisze",
    filename: "piano-deep.wav",
    rootMidi: 36,
  },
  {
    id: "keys-dusty",
    label: "Dusty Keys",
    group: "Piano i klawisze",
    filename: "keys-dusty.wav",
    rootMidi: 48,
  },
  {
    id: "keys-evolution",
    label: "Evolution Keys",
    group: "Piano i klawisze",
    filename: "keys-evolution.wav",
    rootMidi: 60,
  },
  {
    id: "keys-shark",
    label: "Shark Keys",
    group: "Piano i klawisze",
    filename: "keys-shark.wav",
    rootMidi: 60,
  },
  {
    id: "keys-whirling",
    label: "Whirling Keys",
    group: "Piano i klawisze",
    filename: "keys-whirling.wav",
    rootMidi: 60,
  },
  {
    id: "guitar-nylon",
    label: "Gitara nylonowa",
    group: "Strunowe i szarpane",
    filename: "guitar-nylon.wav",
    rootMidi: 60,
  },
  {
    id: "violin-tremolo",
    label: "Skrzypce tremolo",
    group: "Strunowe i szarpane",
    filename: "violin-tremolo.wav",
    rootMidi: 72,
  },
  {
    id: "dulcimer",
    label: "Cymbałki",
    group: "Strunowe i szarpane",
    filename: "dulcimer.wav",
    rootMidi: 72,
  },
  {
    id: "harp-sharp",
    label: "Harfa",
    group: "Strunowe i szarpane",
    filename: "harp-sharp.wav",
    rootMidi: 36,
  },
  {
    id: "accordion",
    label: "Akordeon",
    group: "Dęte i stroikowe",
    filename: "accordion.wav",
    rootMidi: 60,
  },
  {
    id: "trumpet-tape",
    label: "Trąbka taśmowa",
    group: "Dęte i stroikowe",
    filename: "trumpet-tape.wav",
    rootMidi: 60,
  },
  {
    id: "brass-stab",
    label: "Brass Stab",
    group: "Dęte i stroikowe",
    filename: "brass-stab.wav",
    rootMidi: 60,
  },
  {
    id: "brass-wonky",
    label: "Wonky Brass",
    group: "Dęte i stroikowe",
    filename: "brass-wonky.wav",
    rootMidi: 60,
  },
  {
    id: "bell-flam",
    label: "Bell Flam",
    group: "Dzwonki i perkusyjne",
    filename: "bell-flam.wav",
    rootMidi: 60,
  },
  {
    id: "bell-kalimba",
    label: "Kalimba",
    group: "Dzwonki i perkusyjne",
    filename: "bell-kalimba.wav",
    rootMidi: 48,
  },
  {
    id: "bell-sixties",
    label: "Bell Sixties",
    group: "Dzwonki i perkusyjne",
    filename: "bell-sixties.wav",
    rootMidi: 60,
  },
  {
    id: "xylo",
    label: "Ksylofon",
    group: "Dzwonki i perkusyjne",
    filename: "xylo.wav",
    rootMidi: 72,
  },
  {
    id: "pluck-decadence",
    label: "Decadence",
    group: "Pluck",
    filename: "pluck-decadence.wav",
    rootMidi: 72,
  },
  {
    id: "pluck-dunes-low",
    label: "Dunes Low",
    group: "Pluck",
    filename: "pluck-dunes-low.wav",
    rootMidi: 60,
  },
  {
    id: "pluck-lunar",
    label: "Lunar",
    group: "Pluck",
    filename: "pluck-lunar.wav",
    rootMidi: 36,
  },
  {
    id: "pluck-peacock",
    label: "Peacock High",
    group: "Pluck",
    filename: "pluck-peacock.wav",
    rootMidi: 72,
  },
  {
    id: "pluck-tapes",
    label: "Tapes",
    group: "Pluck",
    filename: "pluck-tapes.wav",
    rootMidi: 60,
  },
  {
    id: "pluck-water",
    label: "Water High",
    group: "Pluck",
    filename: "pluck-water.wav",
    rootMidi: 72,
  },
  {
    id: "synth-dunes",
    label: "Dunes",
    group: "Syntezatory",
    filename: "synth-dunes.wav",
    rootMidi: 72,
  },
  {
    id: "synth-funk",
    label: "Funk",
    group: "Syntezatory",
    filename: "synth-funk.wav",
    rootMidi: 60,
  },
  {
    id: "synth-gold",
    label: "Gold",
    group: "Syntezatory",
    filename: "synth-gold.wav",
    rootMidi: 60,
  },
  {
    id: "synth-snow-low",
    label: "Snow Low",
    group: "Syntezatory",
    filename: "synth-snow-low.wav",
    rootMidi: 48,
  },
  {
    id: "synth-wind",
    label: "Wind",
    group: "Syntezatory",
    filename: "synth-wind.wav",
    rootMidi: 72,
  },
  {
    id: "cymatics-bell-box",
    label: "Bell Box",
    group: "Dzwonki i perkusyjne",
    filename: "cymatics-bell-box.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-bell-convex",
    label: "Bell Convex",
    group: "Dzwonki i perkusyjne",
    filename: "cymatics-bell-convex.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-clean-guitar",
    label: "Clean Guitar",
    group: "Strunowe i szarpane",
    filename: "cymatics-instr-clean-guitar.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-crushed-nylon",
    label: "Crushed Nylon",
    group: "Strunowe i szarpane",
    filename: "cymatics-instr-crushed-nylon.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-desert",
    label: "Desert",
    group: "Strunowe i szarpane",
    filename: "cymatics-instr-desert.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-flute-1",
    label: "Flute 1",
    group: "Dęte i stroikowe",
    filename: "cymatics-instr-flute-1.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-flute-2",
    label: "Flute 2",
    group: "Dęte i stroikowe",
    filename: "cymatics-instr-flute-2.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-irritated-woodwind",
    label: "Irritated Woodwind",
    group: "Dęte i stroikowe",
    filename: "cymatics-instr-irritated-woodwind.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-koto",
    label: "Koto",
    group: "Strunowe i szarpane",
    filename: "cymatics-instr-koto.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-instr-leslie-guitar",
    label: "Leslie Guitar",
    group: "Strunowe i szarpane",
    filename: "cymatics-instr-leslie-guitar.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-keys-glass-piano",
    label: "Glass Piano",
    group: "Piano i klawisze",
    filename: "cymatics-keys-glass-piano.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-keys-hypercompressed-piano",
    label: "Hypercompressed Piano",
    group: "Piano i klawisze",
    filename: "cymatics-keys-hypercompressed-piano.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-keys-old-upright",
    label: "Old Upright",
    group: "Piano i klawisze",
    filename: "cymatics-keys-old-upright.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-keys-romance",
    label: "Romance",
    group: "Piano i klawisze",
    filename: "cymatics-keys-romance.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-keys-tone",
    label: "Tone",
    group: "Piano i klawisze",
    filename: "cymatics-keys-tone.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-lead-midnight-blue",
    label: "Midnight Blue",
    group: "Syntezatory",
    filename: "cymatics-lead-midnight-blue.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-lead-soaring",
    label: "Soaring",
    group: "Syntezatory",
    filename: "cymatics-lead-soaring.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-lead-submarine",
    label: "Submarine",
    group: "Syntezatory",
    filename: "cymatics-lead-submarine.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-pad-swarm",
    label: "Swarm",
    group: "Syntezatory",
    filename: "cymatics-pad-swarm.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-pluck-angelic",
    label: "Angelic",
    group: "Pluck",
    filename: "cymatics-pluck-angelic.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-pluck-soft-simplicity",
    label: "Soft Simplicity",
    group: "Pluck",
    filename: "cymatics-pluck-soft-simplicity.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-pluck-water",
    label: "Water",
    group: "Pluck",
    filename: "cymatics-pluck-water.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-pluck-weird",
    label: "Weird",
    group: "Pluck",
    filename: "cymatics-pluck-weird.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-synth-sonar",
    label: "Sonar",
    group: "Syntezatory",
    filename: "cymatics-synth-sonar.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-synth-washington-dc",
    label: "Washington DC",
    group: "Syntezatory",
    filename: "cymatics-synth-washington-dc.wav",
    rootMidi: 60,
  },
  {
    id: "cymatics-synth-wonky-tail",
    label: "Wonky Tail",
    group: "Syntezatory",
    filename: "cymatics-synth-wonky-tail.wav",
    rootMidi: 60,
  },
] as const;

export const MIDI_SELECTABLE_INSTRUMENTS = LOOP_INSTRUMENTS.filter(
  (instrument) => instrument.id !== "synth",
);

export type LoopInstrument = (typeof LOOP_INSTRUMENTS)[number]["id"] | `library:${string}`;
export type LoopInstrumentSample = { buffer: AudioBuffer; rootMidi: number };

const decodedSamples = new Map<string, Promise<AudioBuffer>>();

export function getLoopInstrumentLabel(instrument: LoopInstrument): string {
  if (instrument.startsWith("library:")) return "Własna próbka z biblioteki";
  const preset = LOOP_INSTRUMENTS.find((item) => item.id === instrument);
  if (!preset) throw new Error(`Unknown loop instrument: ${instrument}`);
  return preset.label;
}

export async function loadLoopInstrument(
  instrument: LoopInstrument,
): Promise<LoopInstrumentSample | null> {
  if (instrument.startsWith("library:")) {
    const sampleId = instrument.slice("library:".length);
    if (!sampleId) throw new Error("Library instrument ID is missing.");
    const record = await getStoredSample(sampleId);
    if (!record) throw new Error(`Library instrument "${sampleId}" was not found.`);
    const buffer = await getAudioContext().decodeAudioData(await record.audio.arrayBuffer());
    return { buffer, rootMidi: 60 };
  }

  const preset = LOOP_INSTRUMENTS.find((item) => item.id === instrument);
  if (!preset) throw new Error(`Unknown loop instrument: ${instrument}`);
  if (!preset.filename) return null;

  const filename = preset.filename;
  let decoded = decodedSamples.get(instrument);
  if (!decoded) {
    decoded = (async () => {
      const response = await fetch(`/instruments/${encodeURIComponent(filename)}`);
      if (!response.ok) {
        throw new Error(`Unable to load instrument sample "${filename}": ${response.status}`);
      }
      return getAudioContext().decodeAudioData(await response.arrayBuffer());
    })();
    decodedSamples.set(instrument, decoded);
  }

  try {
    return { buffer: await decoded, rootMidi: preset.rootMidi };
  } catch (error) {
    decodedSamples.delete(instrument);
    throw error;
  }
}
