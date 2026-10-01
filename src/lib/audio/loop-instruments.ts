import { getAudioContext } from "./engine";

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
    group: "Syntezatory Cymatics",
    filename: "synth-dunes.wav",
    rootMidi: 72,
  },
  {
    id: "synth-funk",
    label: "Funk",
    group: "Syntezatory Cymatics",
    filename: "synth-funk.wav",
    rootMidi: 60,
  },
  {
    id: "synth-gold",
    label: "Gold",
    group: "Syntezatory Cymatics",
    filename: "synth-gold.wav",
    rootMidi: 60,
  },
  {
    id: "synth-snow-low",
    label: "Snow Low",
    group: "Syntezatory Cymatics",
    filename: "synth-snow-low.wav",
    rootMidi: 48,
  },
  {
    id: "synth-wind",
    label: "Wind",
    group: "Syntezatory Cymatics",
    filename: "synth-wind.wav",
    rootMidi: 72,
  },
] as const;

export type LoopInstrument = (typeof LOOP_INSTRUMENTS)[number]["id"];
export type LoopInstrumentSample = { buffer: AudioBuffer; rootMidi: number };

const decodedSamples = new Map<string, Promise<AudioBuffer>>();

export function getLoopInstrumentLabel(instrument: LoopInstrument): string {
  const preset = LOOP_INSTRUMENTS.find((item) => item.id === instrument);
  if (!preset) throw new Error(`Unknown loop instrument: ${instrument}`);
  return preset.label;
}

export async function loadLoopInstrument(
  instrument: LoopInstrument,
): Promise<LoopInstrumentSample | null> {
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
