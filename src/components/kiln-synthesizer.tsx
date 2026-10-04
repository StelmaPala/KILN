import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  AudioLines,
  Circle,
  Download,
  Library,
  Pause,
  Play,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Waves,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  audioBufferToWav,
  getAnalyser,
  getAudioContext,
  resumeAudio,
  type RenderedSample,
} from "@/lib/audio/engine";
import { extractPeaks } from "@/lib/audio/dsp";
import {
  KilnSynthEngine,
  sampleWavetable,
  SYNTH_WAVETABLES,
  type SynthClassicWaveform,
  type SynthFilterType,
  type SynthLfoTarget,
  type SynthNoiseProfile,
  type SynthOscillatorMode,
  type SynthParams,
  type SynthUnison,
  SYNTH_NOISE_PROFILES,
  sampleNoise,
  type SynthWavetableId,
} from "@/lib/audio/synth";
import {
  decodeMidiMessage,
  isWebMidiAvailable,
  listMidiInputs,
  requestWebMidiAccess,
  type MidiDecodedMessage,
  type MidiInputSummary,
} from "@/lib/audio/midi-controller";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

type KilnSynthesizerProps = {
  onSaveRecording?: (sample: RenderedSample) => Promise<boolean>;
  onAddToBeatmaker?: (sample: RenderedSample) => Promise<void>;
};

const DEFAULT_SYNTH_PARAMS: SynthParams = {
  wavetableA: "neon",
  wavetableB: "warm",
  oscillatorModeA: "wavetable",
  oscillatorModeB: "wavetable",
  classicWaveA: "saw",
  classicWaveB: "square",
  noiseA: "white",
  noiseB: "pink",
  oscBEnabled: true,
  filterEnabled: true,
  lfoEnabled: true,
  distortionEnabled: false,
  distortionAmount: 28,
  chorusEnabled: false,
  chorusRate: 0.8,
  chorusDepth: 0.35,
  phaserEnabled: false,
  phaserRate: 0.35,
  phaserDepth: 0.35,
  distortionMix: 0.5,
  chorusMix: 0.35,
  phaserMix: 0.45,
  delayEnabled: true,
  delayTone: 0.68,
  reverbEnabled: true,
  reverbDecay: 2.2,
  reverbTone: 0.72,
  reverbPreDelay: 0.025,
  morphA: 0.32,
  morphB: 0.62,
  oscMix: 0.58,
  oscADetune: 0,
  phaseA: 0,
  phaseB: 0,
  oscBTranspose: 0,
  oscBDetune: 7,
  unison: 2,
  unisonDetune: 12,
  filterType: "lowpass",
  cutoff: 2800,
  resonance: 6,
  filterEnv: 0.42,
  attack: 0.012,
  decay: 0.42,
  sustain: 0.66,
  release: 0.72,
  attackA: 0.012,
  decayA: 0.48,
  sustainA: 0.74,
  releaseA: 0.8,
  attackB: 0.018,
  decayB: 0.36,
  sustainB: 0.58,
  releaseB: 0.94,
  lfoRate: 5.2,
  lfoDepth: 0.08,
  lfoTarget: "filter",
  delay: 0.18,
  delayTime: 0.34,
  delayFeedback: 0.32,
  space: 0.14,
  master: 0.9,
};

const CLASSIC_WAVES: readonly { value: SynthClassicWaveform; label: string }[] = [
  { value: "saw", label: "SAW" },
  { value: "square", label: "SQUARE" },
  { value: "triangle", label: "TRIANGLE" },
  { value: "sine", label: "SIN" },
];

type SynthPreset = {
  label: string;
  detail: string;
  params: Partial<SynthParams>;
};

type UserSynthPreset = {
  id: string;
  name: string;
  params: SynthParams;
};

const USER_PRESETS_STORAGE_KEY = "kiln:user-synth-presets:v1";
const NUMERIC_SYNTH_PARAMS = [
  "morphA",
  "morphB",
  "oscMix",
  "oscADetune",
  "phaseA",
  "phaseB",
  "oscBTranspose",
  "oscBDetune",
  "unisonDetune",
  "cutoff",
  "resonance",
  "filterEnv",
  "attack",
  "decay",
  "sustain",
  "release",
  "attackA",
  "decayA",
  "sustainA",
  "releaseA",
  "attackB",
  "decayB",
  "sustainB",
  "releaseB",
  "lfoRate",
  "lfoDepth",
  "distortionAmount",
  "distortionMix",
  "chorusRate",
  "chorusDepth",
  "chorusMix",
  "phaserRate",
  "phaserDepth",
  "phaserMix",
  "delayTone",
  "reverbDecay",
  "reverbTone",
  "reverbPreDelay",
  "delay",
  "delayTime",
  "delayFeedback",
  "space",
  "master",
] as const satisfies readonly (keyof SynthParams)[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSynthParams(value: unknown): value is SynthParams {
  if (!isRecord(value)) return false;
  return (
    SYNTH_WAVETABLES.some(({ id }) => id === value.wavetableA) &&
    SYNTH_WAVETABLES.some(({ id }) => id === value.wavetableB) &&
    ["classic", "wavetable", "noise"].includes(String(value.oscillatorModeA)) &&
    ["classic", "wavetable", "noise"].includes(String(value.oscillatorModeB)) &&
    CLASSIC_WAVES.some(({ value: wave }) => wave === value.classicWaveA) &&
    CLASSIC_WAVES.some(({ value: wave }) => wave === value.classicWaveB) &&
    SYNTH_NOISE_PROFILES.some(({ id }) => id === value.noiseA) &&
    SYNTH_NOISE_PROFILES.some(({ id }) => id === value.noiseB) &&
    typeof value.oscBEnabled === "boolean" &&
    typeof value.filterEnabled === "boolean" &&
    typeof value.lfoEnabled === "boolean" &&
    typeof value.distortionEnabled === "boolean" &&
    typeof value.chorusEnabled === "boolean" &&
    typeof value.phaserEnabled === "boolean" &&
    typeof value.delayEnabled === "boolean" &&
    typeof value.reverbEnabled === "boolean" &&
    NUMERIC_SYNTH_PARAMS.every(
      (key) => typeof value[key] === "number" && Number.isFinite(value[key]),
    ) &&
    [1, 2, 4, 6].includes(Number(value.unison)) &&
    ["lowpass", "ladder", "highpass", "bandpass"].includes(String(value.filterType)) &&
    ["pitch", "filter", "both"].includes(String(value.lfoTarget))
  );
}

function isUserSynthPreset(value: unknown): value is UserSynthPreset {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.name === "string" &&
    value.name.trim().length > 0 &&
    value.name.length <= 48 &&
    isSynthParams(value.params)
  );
}

const SYNTH_PRESETS: Record<string, SynthPreset> = {
  init: {
    label: "Init Patch",
    detail: "Czysty punkt startowy",
    params: DEFAULT_SYNTH_PARAMS,
  },
  glassline: {
    label: "Glassline",
    detail: "Jasny pluck z przestrzenią",
    params: {
      wavetableA: "glass",
      wavetableB: "vocal",
      morphA: 0.72,
      morphB: 0.38,
      oscMix: 0.68,
      unison: 2,
      unisonDetune: 9,
      cutoff: 5200,
      resonance: 5,
      filterEnv: 0.72,
      attack: 0.004,
      decay: 0.28,
      sustain: 0.22,
      release: 0.48,
      attackA: 0.006,
      decayA: 0.24,
      sustainA: 0.24,
      releaseA: 0.5,
      attackB: 0.012,
      decayB: 0.34,
      sustainB: 0.2,
      releaseB: 0.62,
      lfoRate: 6.2,
      lfoDepth: 0.035,
      lfoTarget: "pitch",
      chorusEnabled: true,
      chorusRate: 0.7,
      chorusDepth: 0.36,
      delay: 0.24,
      delayTime: 0.28,
      space: 0.28,
    },
  },
  loworbit: {
    label: "Low Orbit",
    detail: "Szeroki, miękki bas",
    params: {
      wavetableA: "warm",
      wavetableB: "hollow",
      morphA: 0.2,
      morphB: 0.52,
      oscMix: 0.34,
      oscBTranspose: -1,
      oscBDetune: -4,
      unison: 1,
      cutoff: 680,
      resonance: 8,
      filterEnv: 0.3,
      attack: 0.012,
      decay: 0.36,
      sustain: 0.72,
      release: 0.32,
      attackA: 0.018,
      decayA: 0.42,
      sustainA: 0.78,
      releaseA: 0.5,
      attackB: 0.024,
      decayB: 0.36,
      sustainB: 0.7,
      releaseB: 0.46,
      lfoRate: 0.8,
      lfoDepth: 0.055,
      lfoTarget: "filter",
      delay: 0.06,
      space: 0.04,
    },
  },
  afterimage: {
    label: "Afterimage",
    detail: "Ruchomy pad z wolnym LFO",
    params: {
      wavetableA: "vocal",
      wavetableB: "glass",
      morphA: 0.52,
      morphB: 0.76,
      oscMix: 0.48,
      unison: 6,
      unisonDetune: 27,
      cutoff: 3400,
      resonance: 3,
      filterEnv: 0.24,
      attack: 0.72,
      decay: 1.4,
      sustain: 0.78,
      release: 2.2,
      attackA: 0.82,
      decayA: 1.2,
      sustainA: 0.86,
      releaseA: 2.4,
      attackB: 0.66,
      decayB: 1.7,
      sustainB: 0.76,
      releaseB: 2.1,
      lfoRate: 0.32,
      lfoDepth: 0.18,
      lfoTarget: "both",
      chorusEnabled: true,
      chorusRate: 0.42,
      chorusDepth: 0.62,
      phaserEnabled: true,
      phaserRate: 0.24,
      phaserDepth: 0.48,
      delay: 0.2,
      delayTime: 0.56,
      delayFeedback: 0.42,
      space: 0.42,
    },
  },
  pulsecode: {
    label: "Pulsecode",
    detail: "Sprężysty lead z cyfrowym charakterem",
    params: {
      wavetableA: "hollow",
      wavetableB: "neon",
      morphA: 0.86,
      morphB: 0.22,
      oscMix: 0.64,
      oscBDetune: 14,
      unison: 4,
      unisonDetune: 18,
      cutoff: 4100,
      resonance: 10,
      filterEnv: 0.5,
      attack: 0.006,
      decay: 0.54,
      sustain: 0.55,
      release: 0.58,
      attackA: 0.008,
      decayA: 0.42,
      sustainA: 0.6,
      releaseA: 0.64,
      attackB: 0.01,
      decayB: 0.58,
      sustainB: 0.48,
      releaseB: 0.72,
      lfoRate: 4.8,
      lfoDepth: 0.07,
      lfoTarget: "both",
      delay: 0.16,
      delayTime: 0.21,
      space: 0.1,
    },
  },
  sawlead: {
    label: "Saw Lead",
    detail: "Klasyczny, szeroki lead z lekkim rozstrojeniem",
    params: {
      oscillatorModeA: "classic",
      oscillatorModeB: "classic",
      classicWaveA: "saw",
      classicWaveB: "saw",
      distortionEnabled: true,
      distortionAmount: 22,
      oscADetune: -4,
      oscBDetune: 7,
      phaseA: 0,
      phaseB: 35,
      oscMix: 0.44,
      unison: 2,
      unisonDetune: 8,
      cutoff: 5200,
      resonance: 4,
      attackA: 0.008,
      decayA: 0.32,
      sustainA: 0.68,
      releaseA: 0.36,
      attackB: 0.014,
      decayB: 0.42,
      sustainB: 0.56,
      releaseB: 0.48,
      delay: 0.12,
      space: 0.16,
    },
  },
  squarebass: {
    label: "Square Bass",
    detail: "Zwarty bas z kwadratowym rdzeniem i oktawą w dół",
    params: {
      oscillatorModeA: "classic",
      oscillatorModeB: "classic",
      classicWaveA: "square",
      classicWaveB: "square",
      oscADetune: 0,
      oscBDetune: -3,
      oscBTranspose: -1,
      phaseA: 0,
      phaseB: 180,
      oscMix: 0.28,
      unison: 1,
      cutoff: 760,
      resonance: 7,
      filterEnv: 0.35,
      attackA: 0.004,
      decayA: 0.24,
      sustainA: 0.72,
      releaseA: 0.18,
      attackB: 0.006,
      decayB: 0.3,
      sustainB: 0.62,
      releaseB: 0.22,
      delay: 0.02,
      space: 0.02,
    },
  },
  sinepad: {
    label: "Sine Pad",
    detail: "Miękki pad z czystą sinusoidą i trójkątną górą",
    params: {
      oscillatorModeA: "classic",
      oscillatorModeB: "classic",
      classicWaveA: "sine",
      classicWaveB: "triangle",
      oscADetune: -2,
      oscBDetune: 3,
      oscBTranspose: 1,
      phaseA: 0,
      phaseB: 90,
      oscMix: 0.38,
      unison: 2,
      unisonDetune: 6,
      cutoff: 4200,
      attackA: 0.72,
      decayA: 1.2,
      sustainA: 0.82,
      releaseA: 2.2,
      attackB: 0.9,
      decayB: 1.5,
      sustainB: 0.7,
      releaseB: 2.6,
      delay: 0.18,
      delayTime: 0.48,
      space: 0.4,
    },
  },
  tonewheel: {
    label: "Tonewheel",
    detail: "Organowe akordy z miękkim atakiem i subtelnym ruchem",
    params: {
      oscillatorModeA: "wavetable",
      oscillatorModeB: "wavetable",
      wavetableA: "organ",
      wavetableB: "warm",
      morphA: 0.45,
      morphB: 0.64,
      oscBEnabled: true,
      oscBTranspose: 1,
      oscBDetune: 4,
      phaseB: 90,
      oscMix: 0.38,
      unison: 2,
      unisonDetune: 4,
      cutoff: 4200,
      attackA: 0.08,
      decayA: 0.28,
      sustainA: 0.84,
      releaseA: 0.32,
      attackB: 0.12,
      decayB: 0.36,
      sustainB: 0.72,
      releaseB: 0.5,
      lfoRate: 0.45,
      lfoDepth: 0.025,
      delay: 0.08,
      space: 0.22,
    },
  },
  reedcall: {
    label: "Reed Call",
    detail: "Nosowy, ekspresyjny lead z modulowanym filtrem",
    params: {
      wavetableA: "reed",
      wavetableB: "vocal",
      morphA: 0.58,
      morphB: 0.68,
      oscBEnabled: true,
      oscBTranspose: 0,
      oscBDetune: 9,
      phaseA: 18,
      phaseB: 42,
      oscMix: 0.5,
      unison: 2,
      unisonDetune: 7,
      cutoff: 3100,
      resonance: 6,
      filterEnv: 0.44,
      attackA: 0.035,
      decayA: 0.52,
      sustainA: 0.66,
      releaseA: 0.42,
      attackB: 0.055,
      decayB: 0.64,
      sustainB: 0.48,
      releaseB: 0.56,
      lfoRate: 4.4,
      lfoDepth: 0.045,
      lfoTarget: "filter",
      delay: 0.14,
      space: 0.12,
    },
  },
  bellarc: {
    label: "Bell Arc",
    detail: "Dzwonkowe, metaliczne tony z długim wybrzmieniem",
    params: {
      wavetableA: "bell",
      wavetableB: "metal",
      morphA: 0.32,
      morphB: 0.76,
      oscBEnabled: true,
      oscBTranspose: 1,
      oscBDetune: -6,
      phaseA: 0,
      phaseB: 120,
      oscMix: 0.46,
      unison: 2,
      unisonDetune: 5,
      cutoff: 7600,
      resonance: 2,
      attackA: 0.003,
      decayA: 1.5,
      sustainA: 0.18,
      releaseA: 2.8,
      attackB: 0.006,
      decayB: 1.9,
      sustainB: 0.12,
      releaseB: 3.2,
      delay: 0.22,
      delayTime: 0.42,
      delayFeedback: 0.36,
      space: 0.48,
    },
  },
  noiselead: {
    label: "Noise Lead",
    detail: "Chropowaty cyfrowy lead o gęstym widmie",
    params: {
      wavetableA: "noise",
      wavetableB: "brass",
      morphA: 0.76,
      morphB: 0.5,
      oscBEnabled: true,
      oscBDetune: 5,
      phaseA: 28,
      phaseB: 8,
      oscMix: 0.32,
      unison: 2,
      unisonDetune: 11,
      cutoff: 5400,
      resonance: 7,
      attackA: 0.012,
      decayA: 0.42,
      sustainA: 0.52,
      releaseA: 0.44,
      attackB: 0.016,
      decayB: 0.5,
      sustainB: 0.42,
      releaseB: 0.58,
      lfoRate: 5.6,
      lfoDepth: 0.06,
      lfoTarget: "both",
      delay: 0.12,
      space: 0.1,
    },
  },
};

const SYNTH_PRESET_DETAILS_EN: Record<string, string> = {
  init: "A clean starting point",
  glassline: "A bright pluck with spacious ambience",
  loworbit: "A wide, soft bass",
  afterimage: "A moving pad with a slow LFO",
  pulsecode: "A bouncy lead with a digital character",
  sawlead: "A classic, wide lead with subtle detuning",
  squarebass: "A tight bass with a square core and a lower octave",
  sinepad: "A soft pad with a pure sine and a triangle on top",
  tonewheel: "Organ chords with a soft attack and subtle movement",
  reedcall: "A nasal, expressive lead with a modulated filter",
  bellarc: "Bell-like, metallic tones with a long decay",
  noiselead: "A gritty digital lead with a dense spectrum",
};

const SYNTH_PRESET_LABELS_PL: Record<string, string> = {
  init: "Preset początkowy",
  glassline: "Szklana linia",
  loworbit: "Niska orbita",
  afterimage: "Powidok",
  pulsecode: "Kod impulsu",
  sawlead: "Lead piłowy",
  squarebass: "Bas kwadratowy",
  sinepad: "Pad sinusoidalny",
  tonewheel: "Koło tonowe",
  reedcall: "Głos stroika",
  bellarc: "Łuk dzwonu",
  noiselead: "Lead szumowy",
};

const KEYBOARD_NOTES = Array.from({ length: 25 }, (_, index) => 48 + index);
const WHITE_NOTE_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);
const BLACK_AFTER_CLASSES = new Set([0, 2, 5, 7, 9]);
const COMPUTER_KEY_MAP: Record<string, number> = {
  KeyA: 48,
  KeyW: 49,
  KeyS: 50,
  KeyE: 51,
  KeyD: 52,
  KeyF: 53,
  KeyT: 54,
  KeyG: 55,
  KeyY: 56,
  KeyH: 57,
  KeyU: 58,
  KeyJ: 59,
  KeyK: 60,
  KeyO: 61,
  KeyL: 62,
  KeyP: 63,
  Semicolon: 64,
};

type MidiStatus = "unsupported" | "idle" | "requesting" | "ready" | "error";

function noteName(midi: number): string {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return `${names[midi % 12] ?? "C"}${Math.floor(midi / 12) - 1}`;
}

function midiMessageLabel(
  message: MidiDecodedMessage,
  t: (polish: string, english: string) => string,
): string {
  if (message.type === "noteon")
    return t(
      `Nuta ${noteName(message.note)} · ${message.velocity}`,
      `Note ${noteName(message.note)} · ${message.velocity}`,
    );
  if (message.type === "noteoff")
    return t(`Zwolnienie ${noteName(message.note)}`, `Release ${noteName(message.note)}`);
  if (message.type === "pitchbend")
    return t(
      `Pitch bend ${message.value >= 0 ? "+" : ""}${Math.round(message.value * 100)}%`,
      `Pitch bend ${message.value >= 0 ? "+" : ""}${Math.round(message.value * 100)}%`,
    );
  return `CC${message.controller} · ${message.value}`;
}

function localizedErrorMessage(
  error: unknown,
  polish: string,
  english: string,
  t: (polish: string, english: string) => string,
): string {
  if (!(error instanceof Error)) return t(polish, english);
  if (error.message === polish || error.message === english) return t(polish, english);
  return `${t(polish, english)} (${error.message})`;
}

function isWhiteNote(midi: number): boolean {
  return WHITE_NOTE_CLASSES.has(midi % 12);
}

function hasBlackAfter(midi: number): boolean {
  return BLACK_AFTER_CLASSES.has(midi % 12) && midi + 1 <= KEYBOARD_NOTES.at(-1)!;
}

function formatHz(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} kHz`;
  return `${Math.round(value)} Hz`;
}

function formatSeconds(value: number): string {
  if (value < 1) return `${Math.round(value * 1000)} ms`;
  return `${value.toFixed(1)} s`;
}

function formatPlaybackTime(value: number): string {
  const seconds = Math.max(0, Math.floor(value));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function hzToSlider(value: number): number {
  return Math.log(value / 30) / Math.log(18000 / 30);
}

function sliderToHz(value: number): number {
  return 30 * Math.pow(18000 / 30, value);
}

function waveformPath(values: number[]): string {
  const last = Math.max(1, values.length - 1);
  return values
    .map((value, index) => `${index === 0 ? "M" : "L"} ${(index / last) * 100} ${50 - value * 38}`)
    .join(" ");
}

function envelopePath(attack: number, decay: number, sustain: number, release: number): string {
  const hold = 0.5;
  const total = attack + decay + hold + release;
  const attackX = (attack / total) * 100;
  const decayX = ((attack + decay) / total) * 100;
  const releaseX = ((attack + decay + hold) / total) * 100;
  const sustainY = 88 - sustain * 72;
  return `M 0 88 L ${attackX} 14 L ${decayX} ${sustainY} L ${releaseX} ${sustainY} L 100 88`;
}

function WavetableDisplay({ params }: { params: SynthParams }) {
  const { t } = useI18n();
  const [motionPhase, setMotionPhase] = useState(0);
  const moving =
    params.lfoEnabled &&
    params.lfoDepth > 0 &&
    (params.lfoTarget === "pitch" || params.lfoTarget === "both");
  const movingA = moving && params.oscillatorModeA !== "noise";
  const movingB = moving && params.oscillatorModeB !== "noise";
  const hasNoise =
    params.oscillatorModeA === "noise" ||
    (params.oscBEnabled && params.oscillatorModeB === "noise");
  const animateDisplay = moving || hasNoise;
  useEffect(() => {
    if (!animateDisplay || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMotionPhase(0);
      return;
    }
    let frame = 0;
    let lastUpdate = 0;
    let phase = 0;
    let previousTime = 0;
    const animate = (time: number) => {
      if (previousTime > 0) {
        phase = (phase + ((time - previousTime) * (moving ? params.lfoRate : 3)) / 1000) % 1;
      }
      if (time - lastUpdate >= 32) {
        setMotionPhase(phase);
        lastUpdate = time;
      }
      previousTime = time;
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [animateDisplay, moving, params.lfoRate]);

  const tableA = params.oscillatorModeA === "classic" ? params.classicWaveA : params.wavetableA;
  const tableB = params.oscillatorModeB === "classic" ? params.classicWaveB : params.wavetableB;
  const positionA = params.oscillatorModeA === "classic" ? 0.5 : params.morphA;
  const positionB = params.oscillatorModeB === "classic" ? 0.5 : params.morphB;
  const phaseA = movingA ? ((params.phaseA / 360 + motionPhase) % 1) * 360 : params.phaseA;
  const phaseB = movingB ? ((params.phaseB / 360 + motionPhase) % 1) * 360 : params.phaseB;
  const waveA = useMemo(
    () =>
      params.oscillatorModeA === "noise"
        ? sampleNoise(
            params.noiseA,
            128,
            4096,
            0x4b494c4e +
              SYNTH_NOISE_PROFILES.findIndex(({ id }) => id === params.noiseA) +
              Math.floor(motionPhase * 1_000_000),
          )
        : sampleWavetable(tableA, positionA, 128, phaseA),
    [motionPhase, params.noiseA, params.oscillatorModeA, phaseA, positionA, tableA],
  );
  const waveB = useMemo(
    () =>
      params.oscillatorModeB === "noise"
        ? sampleNoise(
            params.noiseB,
            128,
            4096,
            0x4b494c4e +
              SYNTH_NOISE_PROFILES.findIndex(({ id }) => id === params.noiseB) +
              Math.floor(motionPhase * 1_000_000),
          )
        : sampleWavetable(tableB, positionB, 128, phaseB),
    [motionPhase, params.noiseB, params.oscillatorModeB, phaseB, positionB, tableB],
  );
  const waveLabelA =
    params.oscillatorModeA === "noise"
      ? `${SYNTH_NOISE_PROFILES.find(({ id }) => id === params.noiseA)?.label ?? "Noise"} Noise`
      : (SYNTH_WAVETABLES.find((item) => item.id === tableA)?.label ?? "Custom");
  const waveLabelB =
    params.oscillatorModeB === "noise"
      ? `${SYNTH_NOISE_PROFILES.find(({ id }) => id === params.noiseB)?.label ?? "Noise"} Noise`
      : (SYNTH_WAVETABLES.find((item) => item.id === tableB)?.label ?? "Custom");

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="relative overflow-hidden rounded-lg border border-border bg-well p-3">
        <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
          <span>
            OSC A ·{" "}
            {params.oscillatorModeA === "classic"
              ? t("Klasyczny", "Classic")
              : params.oscillatorModeA === "noise"
                ? t("Szum", "Noise")
                : t("Tablica fal", "Wavetable")}
          </span>
          <span>
            {params.oscillatorModeA === "noise"
              ? t("Szum nie śledzi nut", "Noise is not pitch-tracked")
              : movingA
                ? `LFO ${params.lfoRate.toFixed(1)} Hz · ${t("RUCH", "MOTION")}`
                : params.oscillatorModeA === "classic"
                  ? `${t("Faza", "Phase")} ${Math.round(params.phaseA)}°`
                  : `${t("Pozycja", "Position")} ${Math.round(params.morphA * 100)}%`}
          </span>
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-28 w-full">
          <path
            d="M 0 50 L 100 50"
            className="stroke-border"
            strokeWidth="0.35"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={waveformPath(waveA)}
            className="stroke-foreground"
            fill="none"
            strokeWidth="1.2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <i className="size-1.5 rounded-full bg-foreground" /> {waveLabelA}
          </span>
          <span>
            {params.oscillatorModeA === "noise"
              ? t("bez strojenia", "no pitch")
              : `${params.oscADetune > 0 ? "+" : ""}${Math.round(params.oscADetune)} ct`}
          </span>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-lg border border-border bg-well p-3">
        <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
          <span>
            OSC B ·{" "}
            {params.oscBEnabled
              ? params.oscillatorModeB === "classic"
                ? t("Klasyczny", "Classic")
                : params.oscillatorModeB === "noise"
                  ? t("Szum", "Noise")
                  : t("Tablica fal", "Wavetable")
              : t("WYŁ.", "OFF")}
          </span>
          <span>
            {params.oscillatorModeB === "noise"
              ? t("Szum nie śledzi nut", "Noise is not pitch-tracked")
              : movingB
                ? `LFO ${params.lfoRate.toFixed(1)} Hz · ${t("RUCH", "MOTION")}`
                : params.oscillatorModeB === "classic"
                  ? `${t("Faza", "Phase")} ${Math.round(params.phaseB)}°`
                  : `${t("Pozycja", "Position")} ${Math.round(params.morphB * 100)}%`}
          </span>
        </div>
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className={cn("h-28 w-full transition-opacity", !params.oscBEnabled && "opacity-35")}
        >
          <path
            d="M 0 50 L 100 50"
            className="stroke-border"
            strokeWidth="0.35"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={waveformPath(waveB)}
            className="stroke-muted-foreground"
            fill="none"
            strokeWidth="1.2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <i className="size-1.5 rounded-full bg-muted-foreground" /> {waveLabelB}
          </span>
          <span>
            {params.oscillatorModeB === "noise"
              ? t("bez strojenia", "no pitch")
              : `${params.oscBDetune > 0 ? "+" : ""}${Math.round(params.oscBDetune)} ct`}
          </span>
        </div>
      </div>
    </div>
  );
}

function EnvelopeDisplay({
  label,
  attack,
  decay,
  sustain,
  release,
}: {
  label: string;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}) {
  const { t } = useI18n();
  return (
    <div className="rounded-md border border-border bg-well px-3 pt-3">
      <div className="flex items-center justify-between">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {t(`Obwiednia ${label}`, `${label} envelope`)}
        </p>
        <span className="font-mono text-[10px] text-muted-foreground">ADSR</span>
      </div>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="mt-1 h-20 w-full"
        role="img"
        aria-label={t(`Obwiednia ADSR ${label}`, `${label} ADSR envelope`)}
      >
        <path
          d="M 0 88 H 100"
          className="stroke-border"
          strokeWidth="0.6"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={envelopePath(attack, decay, sustain, release)}
          className="stroke-foreground"
          fill="none"
          strokeWidth="1.7"
          vectorEffect="non-scaling-stroke"
        />
        <text x="7" y="98" className="fill-muted-foreground" fontSize="6">
          A
        </text>
        <text x="30" y="98" className="fill-muted-foreground" fontSize="6">
          D
        </text>
        <text x="57" y="98" className="fill-muted-foreground" fontSize="6">
          S
        </text>
        <text x="88" y="98" className="fill-muted-foreground" fontSize="6">
          R
        </text>
      </svg>
    </div>
  );
}

function filterResponsePath(params: SynthParams): string {
  const resonance = params.resonance / 7;
  const samples = Array.from({ length: 100 }, (_, index) => {
    const x = index / 99;
    const frequency = 30 * Math.pow(18000 / 30, x);
    const ratio = frequency / params.cutoff;
    const squared = ratio * ratio;
    const denominator = Math.sqrt(1 + squared * squared);
    let magnitude = 1;

    if (params.filterType === "highpass") {
      magnitude = squared / denominator;
    } else if (params.filterType === "bandpass") {
      magnitude =
        ratio / Math.sqrt(Math.pow(1 - squared, 2) + Math.pow(ratio / (0.7 + resonance), 2));
      magnitude /= 1 + resonance;
    } else {
      magnitude = 1 / denominator;
    }

    const resonancePeak =
      1 + resonance * Math.exp(-Math.pow(Math.log2(Math.max(ratio, 0.001)) / 0.32, 2));
    const decibels = Math.max(
      -36,
      Math.min(6, 20 * Math.log10(Math.max(0.0001, magnitude * resonancePeak))),
    );
    const y = 92 - ((decibels + 36) / 42) * 82;
    return `${index === 0 ? "M" : "L"} ${x * 100} ${y}`;
  });
  return samples.join(" ");
}

function FilterResponsePreview({ params }: { params: SynthParams }) {
  const { t } = useI18n();
  const cutoffX = hzToSlider(params.cutoff) * 100;
  const filterTypeLabel =
    params.filterType === "ladder"
      ? t("DRABINKOWY / DP", "LADDER / LP")
      : params.filterType === "lowpass"
        ? t("DOLNOPRZEPUSTOWY", "LOW-PASS")
        : params.filterType === "highpass"
          ? t("GÓRNOPRZEPUSTOWY", "HIGH-PASS")
          : t("PASMOWOPRZEPUSTOWY", "BAND-PASS");
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-well p-3 transition-opacity",
        !params.filterEnabled && "opacity-60",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {t("Charakterystyka filtra", "Filter response")}
        </p>
        <span className="font-mono text-[10px] uppercase text-foreground">
          {params.filterEnabled ? filterTypeLabel : t("POMINIĘTY", "BYPASSED")}
        </span>
      </div>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="mt-2 h-24 w-full"
        role="img"
        aria-label={t(
          `Filtr ${params.filterEnabled ? `— charakterystyka ${filterTypeLabel}` : "pominięty"}, odcięcie ${formatHz(params.cutoff)}, rezonans ${params.resonance.toFixed(1)}`,
          `Filter ${params.filterEnabled ? `response ${filterTypeLabel}` : "bypassed"}, cutoff ${formatHz(params.cutoff)}, resonance ${params.resonance.toFixed(1)}`,
        )}
      >
        {[18, 48, 78].map((y) => (
          <path
            key={y}
            d={`M 0 ${y} H 100`}
            className="stroke-border"
            strokeWidth="0.45"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {params.filterEnabled && (
          <>
            <path
              d={`M ${cutoffX} 8 V 94`}
              className="stroke-muted-foreground"
              strokeWidth="0.7"
              strokeDasharray="2 2"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={filterResponsePath(params)}
              className="stroke-foreground"
              fill="none"
              strokeWidth="1.7"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
        {!params.filterEnabled && (
          <path
            d="M 0 50 H 100"
            className="stroke-foreground"
            strokeWidth="1.7"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
        <span>30 Hz</span>
        <span>
          {formatHz(params.cutoff)} · Q {params.resonance.toFixed(1)}
        </span>
        <span>18 kHz</span>
      </div>
    </div>
  );
}

function UnisonPreview({ params }: { params: SynthParams }) {
  const { t } = useI18n();
  const count = params.unison;
  const halfSpread = params.unisonDetune / 2;
  const bPitchOffset = params.oscBTranspose * 100 + params.oscBDetune;
  const maxCents = Math.max(
    24,
    Math.abs(params.oscADetune) + halfSpread,
    params.oscBEnabled ? Math.abs(bPitchOffset) + halfSpread : 0,
  );
  const xFor = (cents: number) => 50 + (cents / maxCents) * 44;
  const yFor = (index: number) => (count === 1 ? 50 : 12 + (index / (count - 1)) * 76);

  return (
    <div className="rounded-lg border border-border bg-well p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {t("Rozstrojenie unisonu", "Unison spread")}
        </p>
        <span className="font-mono text-[10px] uppercase text-foreground">
          {count} {count === 1 ? t("GŁOS", "VOICE") : t("GŁOSY", "VOICES")}
        </span>
      </div>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="mt-2 h-24 w-full"
        role="img"
        aria-label={t(
          `${count} głosów unisonu, rozstrojenie ${Math.round(params.unisonDetune)} centów${params.oscBEnabled ? `, przesunięcie oscylatora B ${Math.round(bPitchOffset)} centów` : ", oscylator B wyłączony"}`,
          `${count} unison voices, spread ${Math.round(params.unisonDetune)} cents${params.oscBEnabled ? `, oscillator B offset ${Math.round(bPitchOffset)} cents` : ", oscillator B off"}`,
        )}
      >
        <path
          d="M 50 8 V 92"
          className="stroke-border"
          strokeWidth="0.7"
          strokeDasharray="2 2"
          vectorEffect="non-scaling-stroke"
        />
        {Array.from({ length: count }, (_, index) => {
          const spread = count === 1 ? 0 : (index / (count - 1) - 0.5) * params.unisonDetune;
          const y = yFor(index);
          const xA = xFor(params.oscADetune + spread);
          const xB = xFor(bPitchOffset + spread);
          return (
            <g key={index}>
              {params.oscBEnabled && (
                <path
                  d={`M ${xA} ${y} H ${xB}`}
                  className="stroke-border"
                  strokeWidth="0.6"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <circle cx={xA} cy={y} r="2.2" className="fill-foreground" />
              {params.oscBEnabled && (
                <circle
                  cx={xB}
                  cy={y}
                  r="2.2"
                  className="fill-muted stroke-muted-foreground"
                  strokeWidth="1.2"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
        <span>
          {t(
            `Rozstrojenie ${Math.round(params.unisonDetune)} ct`,
            `${Math.round(params.unisonDetune)} ct spread`,
          )}
        </span>
        <span className="flex items-center gap-3 uppercase">
          <span className="flex items-center gap-1">
            <i className="size-1.5 rounded-full bg-foreground" /> A
          </span>
          {params.oscBEnabled && (
            <span className="flex items-center gap-1">
              <i className="size-1.5 rounded-full bg-muted-foreground" /> B
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function LfoPreview({ params }: { params: SynthParams }) {
  const { t } = useI18n();
  const values = Array.from({ length: 128 }, (_, index) => Math.sin((index / 127) * Math.PI * 2));
  const targetLabel =
    params.lfoTarget === "both"
      ? t("WYSOKOŚĆ + FILTR", "PITCH + FILTER")
      : params.lfoTarget === "pitch"
        ? t("WYSOKOŚĆ", "PITCH")
        : t("FILTR", "FILTER");
  const depthLabel =
    params.lfoTarget === "pitch"
      ? `±${Math.round(params.lfoDepth * 38)} ct`
      : params.lfoTarget === "filter"
        ? `±${Math.round(params.lfoDepth * 4200)} Hz`
        : `±${Math.round(params.lfoDepth * 38)} ct / ${Math.round(params.lfoDepth * 4200)} Hz`;

  return (
    <div className="rounded-lg border border-border bg-well p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {t("Modulacja LFO", "LFO modulation")}
        </p>
        <span className="font-mono text-[10px] uppercase text-foreground">
          {params.lfoEnabled ? targetLabel : t("WYŁ.", "OFF")}
        </span>
      </div>
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="mt-2 h-24 w-full"
        role="img"
        aria-label={
          params.lfoEnabled
            ? t(
                `Sinusoidalne LFO: ${params.lfoRate.toFixed(1)} Hz, głębokość ${depthLabel}, cel ${targetLabel}`,
                `Sine LFO at ${params.lfoRate.toFixed(1)} hertz, depth ${depthLabel}, target ${targetLabel}`,
              )
            : t("Modulacja LFO wyłączona", "LFO modulation disabled")
        }
      >
        <path
          d="M 0 50 H 100"
          className="stroke-border"
          strokeWidth="0.6"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={params.lfoEnabled ? waveformPath(values) : "M 0 50 H 100"}
          className="stroke-foreground"
          fill="none"
          strokeWidth="1.7"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
        <span>
          {params.lfoEnabled
            ? `${params.lfoRate.toFixed(1)} Hz`
            : t("Modulacja wyłączona", "Modulation off")}
        </span>
        <span>{params.lfoEnabled ? depthLabel : "—"}</span>
      </div>
    </div>
  );
}

function SynthSlider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{label}</span>
        <output className="font-mono tabular-nums text-[10px] text-foreground">{display}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full"
      />
    </label>
  );
}

function SynthSelect<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const option = options.find((item) => String(item.value) === event.target.value);
          if (option) onChange(option.value);
        }}
        className="h-10 w-full rounded-sm border border-border bg-background px-3 text-sm text-foreground outline-none transition-[border-color,box-shadow] focus:border-ring focus:ring-2 focus:ring-ring/30"
      >
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ControlPanel({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="font-display text-sm font-semibold tracking-tight">{title}</h3>
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          {eyebrow}
        </span>
      </div>
      {children}
    </section>
  );
}

function SynthKeyboard({
  activeNotes,
  onPress,
  onRelease,
}: {
  activeNotes: Set<number>;
  onPress: (midi: number) => void;
  onRelease: (midi: number) => void;
}) {
  const { t } = useI18n();
  const whiteNotes = KEYBOARD_NOTES.filter(isWhiteNote);
  const press = (event: ReactPointerEvent<HTMLButtonElement>, midi: number) => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events and a few embedded browsers have no active pointer to capture.
    }
    onPress(midi);
  };
  const release = (midi: number) => onRelease(midi);
  return (
    <div className="relative flex h-36 min-w-[640px] gap-0.5 rounded-lg bg-well p-2 sm:h-44">
      {whiteNotes.map((midi) => (
        <div key={midi} className="relative min-w-0 flex-1">
          <button
            type="button"
            aria-label={t(`Zagraj ${noteName(midi)}`, `Play ${noteName(midi)}`)}
            aria-pressed={activeNotes.has(midi)}
            onPointerDown={(event) => press(event, midi)}
            onPointerUp={() => release(midi)}
            onPointerCancel={() => release(midi)}
            onPointerLeave={() => {
              if (activeNotes.has(midi)) release(midi);
            }}
            onKeyDown={(event) => {
              if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
                event.preventDefault();
                onPress(midi);
              }
            }}
            onKeyUp={(event) => {
              if (event.key === "Enter" || event.key === " ") release(midi);
            }}
            className={cn(
              "absolute inset-0 rounded-b-md border border-border bg-foreground/95 text-background shadow-[0_3px_0_rgba(0,0,0,0.35)] transition-[background-color,transform] duration-100 active:translate-y-0.5",
              activeNotes.has(midi) && "bg-primary text-primary-foreground translate-y-0.5",
            )}
          >
            <span className="absolute bottom-2 left-0 right-0 text-center font-mono text-[10px] text-background/60">
              {noteName(midi)}
            </span>
          </button>
          {hasBlackAfter(midi) && (
            <button
              type="button"
              aria-label={t(`Zagraj ${noteName(midi + 1)}`, `Play ${noteName(midi + 1)}`)}
              aria-pressed={activeNotes.has(midi + 1)}
              onPointerDown={(event) => press(event, midi + 1)}
              onPointerUp={() => release(midi + 1)}
              onPointerCancel={() => release(midi + 1)}
              onPointerLeave={() => {
                if (activeNotes.has(midi + 1)) release(midi + 1);
              }}
              className={cn(
                "absolute -right-2 top-0 z-10 h-[62%] w-4 rounded-b border border-background bg-background shadow-[0_3px_0_rgba(0,0,0,0.5)] transition-[background-color,transform] duration-100 active:translate-y-0.5 sm:-right-3 sm:w-6",
                activeNotes.has(midi + 1) && "bg-muted-foreground translate-y-0.5",
              )}
            />
          )}
        </div>
      ))}
    </div>
  );
}

export function KilnSynthesizer({ onSaveRecording, onAddToBeatmaker }: KilnSynthesizerProps) {
  const { t } = useI18n();
  const classicWaveOptions = CLASSIC_WAVES.map(({ value }) => ({
    value,
    label:
      value === "saw"
        ? t("PIŁA", "SAW")
        : value === "square"
          ? t("KWADRAT", "SQUARE")
          : value === "triangle"
            ? t("TRÓJKĄT", "TRIANGLE")
            : t("SINUS", "SINE"),
  }));
  const oscillatorModes: { value: SynthOscillatorMode; label: string }[] = [
    { value: "classic", label: t("Klasyczne", "Classic") },
    { value: "wavetable", label: t("Tablica fal", "Wavetable") },
    { value: "noise", label: t("Szum", "Noise") },
  ];
  const noiseOptions: { value: SynthNoiseProfile; label: string }[] = [
    { value: "white", label: t("White · płaskie widmo", "White · flat spectrum") },
    { value: "pink", label: t("Pink · naturalny balans", "Pink · balanced spectrum") },
    { value: "brown", label: t("Brown · głęboki", "Brown · deep") },
    { value: "blue", label: t("Blue · jasny", "Blue · bright") },
    { value: "organ", label: t("Organ · miękki filtr", "Organ · mellow low-pass") },
    { value: "arp", label: t("ARP · wyrazisty", "ARP · crisp vintage") },
    { value: "jp", label: t("JP · przewiewny", "JP · airy, bright") },
    { value: "juno", label: t("Juno · gładki", "Juno · smooth") },
  ];
  const [params, setParams] = useState<SynthParams>(DEFAULT_SYNTH_PARAMS);
  const [preset, setPreset] = useState("init");
  const [userPresets, setUserPresets] = useState<UserSynthPreset[]>([]);
  const [newPresetName, setNewPresetName] = useState("");
  const [presetMessage, setPresetMessage] = useState<string | null>(null);
  const [activeNotes, setActiveNotes] = useState<Set<number>>(() => new Set());
  const [ready, setReady] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedAudio, setRecordedAudio] = useState<Blob | null>(null);
  const [recordedBuffer, setRecordedBuffer] = useState<AudioBuffer | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordingWaveform, setRecordingWaveform] = useState<number[]>([]);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [recordingCurrentTime, setRecordingCurrentTime] = useState(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [isSavingRecording, setIsSavingRecording] = useState(false);
  const [recordingSaved, setRecordingSaved] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [midiStatus, setMidiStatus] = useState<MidiStatus>(() =>
    isWebMidiAvailable() ? "idle" : "unsupported",
  );
  const [midiAccess, setMidiAccess] = useState<MIDIAccess | null>(null);
  const [midiInputs, setMidiInputs] = useState<MidiInputSummary[]>([]);
  const [midiInputId, setMidiInputId] = useState("all");
  const [midiChannel, setMidiChannel] = useState<number | "omni">("omni");
  const [midiError, setMidiError] = useState<string | null>(null);
  const [lastMidiMessage, setLastMidiMessage] = useState<MidiDecodedMessage | null>(null);
  const engineRef = useRef<KilnSynthEngine | null>(null);
  const recordingPlaybackRef = useRef<HTMLAudioElement | null>(null);
  const recordingPlaybackSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const pressedNotesRef = useRef(new Set<number>());

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(USER_PRESETS_STORAGE_KEY);
      if (!stored) return;
      const parsed: unknown = JSON.parse(stored);
      if (!Array.isArray(parsed)) {
        throw new Error(
          t("Zapisane presety mają nieprawidłowy format.", "Saved presets have an invalid format."),
        );
      }
      const migrated = parsed.map((item) => {
        if (!isRecord(item) || !isRecord(item.params)) return item;
        return {
          ...item,
          params: {
            filterEnabled: true,
            lfoEnabled: true,
            noiseA: DEFAULT_SYNTH_PARAMS.noiseA,
            noiseB: DEFAULT_SYNTH_PARAMS.noiseB,
            distortionEnabled: false,
            distortionAmount: DEFAULT_SYNTH_PARAMS.distortionAmount,
            chorusEnabled: false,
            chorusRate: DEFAULT_SYNTH_PARAMS.chorusRate,
            chorusDepth: DEFAULT_SYNTH_PARAMS.chorusDepth,
            phaserEnabled: false,
            phaserRate: DEFAULT_SYNTH_PARAMS.phaserRate,
            phaserDepth: DEFAULT_SYNTH_PARAMS.phaserDepth,
            distortionMix: DEFAULT_SYNTH_PARAMS.distortionMix,
            chorusMix: DEFAULT_SYNTH_PARAMS.chorusMix,
            phaserMix: DEFAULT_SYNTH_PARAMS.phaserMix,
            delayEnabled: true,
            delayTone: DEFAULT_SYNTH_PARAMS.delayTone,
            reverbEnabled: true,
            reverbDecay: DEFAULT_SYNTH_PARAMS.reverbDecay,
            reverbTone: DEFAULT_SYNTH_PARAMS.reverbTone,
            reverbPreDelay: DEFAULT_SYNTH_PARAMS.reverbPreDelay,
            ...item.params,
          },
        };
      });
      if (!migrated.every(isUserSynthPreset)) {
        throw new Error(
          t("Zapisane presety mają nieprawidłowy format.", "Saved presets have an invalid format."),
        );
      }
      const ids = migrated.map((item) => item.id);
      if (new Set(ids).size !== ids.length) {
        throw new Error(
          t(
            "Zapisane presety zawierają powtórzone identyfikatory.",
            "Saved presets contain duplicate IDs.",
          ),
        );
      }
      setUserPresets(migrated);
    } catch (error) {
      setPresetMessage(
        localizedErrorMessage(
          error,
          "Nie udało się wczytać zapisanych presetów.",
          "Could not load saved presets.",
          t,
        ),
      );
    }
  }, [t]);

  useEffect(() => {
    const engine = new KilnSynthEngine(getAudioContext(), DEFAULT_SYNTH_PARAMS);
    const pressedNotes = pressedNotesRef.current;
    engineRef.current = engine;
    setReady(true);
    return () => {
      pressedNotes.clear();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setParams(params);
  }, [params]);

  useEffect(() => {
    if (!recordedAudio) {
      setRecordedAudioUrl(null);
      return;
    }
    const url = URL.createObjectURL(recordedAudio);
    setRecordedAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recordedAudio]);

  useEffect(() => {
    if (!recordedAudioUrl || !recordingPlaybackRef.current) return;
    const source = getAudioContext().createMediaElementSource(recordingPlaybackRef.current);
    source.connect(getAnalyser());
    recordingPlaybackSourceRef.current = source;
    return () => {
      source.disconnect();
      recordingPlaybackSourceRef.current = null;
    };
  }, [recordedAudioUrl]);

  useEffect(() => {
    if (!isRecording && !isPreviewPlaying) return;
    const analyser = getAnalyser();
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    let requestId = 0;
    const draw = () => {
      requestId = window.requestAnimationFrame(draw);
      frame += 1;
      if (frame % 2 !== 0) return;
      analyser.getByteTimeDomainData(samples);
      const waveform = Array.from({ length: 72 }, (_, index) => {
        const sample = samples[Math.floor((index * samples.length) / 72)] ?? 128;
        return (sample - 128) / 128;
      });
      setRecordingWaveform(waveform);
      const audio = recordingPlaybackRef.current;
      if (audio && isPreviewPlaying) setRecordingCurrentTime(audio.currentTime);
    };
    draw();
    return () => window.cancelAnimationFrame(requestId);
  }, [isPreviewPlaying, isRecording]);

  const releaseNote = useCallback((midi: number) => {
    pressedNotesRef.current.delete(midi);
    engineRef.current?.noteOff(midi);
    setActiveNotes((previous) => {
      if (!previous.has(midi)) return previous;
      const next = new Set(previous);
      next.delete(midi);
      return next;
    });
  }, []);

  const pressNote = useCallback((midi: number, velocity = 0.82) => {
    pressedNotesRef.current.add(midi);
    setActiveNotes((previous) => {
      if (previous.has(midi)) return previous;
      const next = new Set(previous);
      next.add(midi);
      return next;
    });
    void resumeAudio().then(() => {
      if (pressedNotesRef.current.has(midi)) engineRef.current?.noteOn(midi, velocity);
    });
  }, []);

  const releaseAll = useCallback(() => {
    for (const midi of pressedNotesRef.current) engineRef.current?.noteOff(midi, 0.03);
    pressedNotesRef.current.clear();
    setActiveNotes(new Set());
  }, []);

  const startRecording = useCallback(async () => {
    setRecordingError(null);
    setRecordedAudio(null);
    setRecordedBuffer(null);
    setRecordingWaveform([]);
    setRecordingDuration(0);
    setRecordingCurrentTime(0);
    setRecordingSaved(false);
    try {
      await resumeAudio();
      const engine = engineRef.current;
      if (!engine)
        throw new Error(
          t("Silnik syntezatora nie jest gotowy.", "The synthesizer engine is not ready."),
        );
      await engine.startRecording();
      setIsRecording(true);
    } catch (error) {
      setRecordingError(
        localizedErrorMessage(
          error,
          "Nie udało się rozpocząć nagrywania.",
          "Could not start recording.",
          t,
        ),
      );
    }
  }, [t]);

  const stopRecording = useCallback(async () => {
    try {
      const buffer = await engineRef.current?.stopRecording();
      if (!buffer)
        throw new Error(
          t("Silnik syntezatora nie jest gotowy.", "The synthesizer engine is not ready."),
        );
      const channel = buffer.getChannelData(0);
      const waveform = Array.from({ length: 96 }, (_, index) => {
        const start = Math.floor((index * channel.length) / 96);
        const end = Math.max(start + 1, Math.floor(((index + 1) * channel.length) / 96));
        let peak = 0;
        for (let sample = start; sample < end && sample < channel.length; sample += 1) {
          peak = Math.max(peak, Math.abs(channel[sample] ?? 0));
        }
        return peak;
      });
      setRecordedAudio(audioBufferToWav(buffer));
      setRecordedBuffer(buffer);
      setRecordingWaveform(waveform);
      setRecordingDuration(buffer.duration);
      setRecordingCurrentTime(0);
      setRecordingError(null);
    } catch (error) {
      setRecordingError(
        localizedErrorMessage(
          error,
          "Nie udało się zakończyć nagrywania WAV.",
          "Could not finish the WAV recording.",
          t,
        ),
      );
      setRecordedAudio(null);
      setRecordedBuffer(null);
    } finally {
      setIsRecording(false);
    }
  }, [t]);

  const toggleRecordingPreview = useCallback(async () => {
    const audio = recordingPlaybackRef.current;
    if (!audio || !recordedAudioUrl) return;
    if (isPreviewPlaying) {
      audio.pause();
      setIsPreviewPlaying(false);
      return;
    }
    if (audio.currentTime >= audio.duration) audio.currentTime = 0;
    try {
      await resumeAudio();
      await audio.play();
      setIsPreviewPlaying(true);
      setRecordingError(null);
    } catch (error) {
      setRecordingError(
        localizedErrorMessage(
          error,
          "Nie udało się odtworzyć nagrania.",
          "Could not play the recording.",
          t,
        ),
      );
    }
  }, [isPreviewPlaying, recordedAudioUrl, t]);

  const saveRecordingToLibrary = useCallback(async () => {
    if (!recordedBuffer || !onSaveRecording || isSavingRecording || recordingSaved) return;
    setIsSavingRecording(true);
    try {
      const saved = await onSaveRecording({
        buffer: recordedBuffer,
        peaks: extractPeaks(recordedBuffer),
        duration: recordedBuffer.duration,
        filename: `kiln-synth-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`,
        title: t("Nagranie syntezatora", "Synthesizer recording"),
        subtitle: t("Własne nagranie z KILN Synthesizer", "A recording made with KILN Synthesizer"),
      });
      if (saved) setRecordingSaved(true);
      else
        setRecordingError(
          t(
            "Nie udało się dodać nagrania do biblioteki.",
            "Could not add the recording to the library.",
          ),
        );
    } catch (error) {
      setRecordingError(
        localizedErrorMessage(
          error,
          "Nie udało się dodać nagrania do biblioteki.",
          "Could not add the recording to the library.",
          t,
        ),
      );
    } finally {
      setIsSavingRecording(false);
    }
  }, [isSavingRecording, onSaveRecording, recordedBuffer, recordingSaved, t]);

  const downloadRecording = useCallback(() => {
    if (!recordedAudio) return;
    const url = URL.createObjectURL(recordedAudio);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kiln-synth-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [recordedAudio]);

  const connectMidi = useCallback(async () => {
    if (!isWebMidiAvailable()) {
      setMidiStatus("unsupported");
      setMidiError(
        t("Ta przeglądarka nie udostępnia Web MIDI.", "Web MIDI is not available in this browser."),
      );
      return;
    }
    setMidiStatus("requesting");
    setMidiError(null);
    try {
      const access = await requestWebMidiAccess();
      setMidiAccess(access);
      setMidiInputs(listMidiInputs(access));
      setMidiStatus("ready");
    } catch (error) {
      setMidiStatus("error");
      setMidiError(
        localizedErrorMessage(
          error,
          "Nie udało się uzyskać dostępu do MIDI.",
          "Could not access MIDI.",
          t,
        ),
      );
    }
  }, [t]);

  useEffect(() => {
    if (!midiAccess) return;
    const refreshInputs = () => {
      const next = listMidiInputs(midiAccess);
      setMidiInputs(next);
      setMidiInputId((current) =>
        current === "all" || next.some((input) => input.id === current) ? current : "all",
      );
    };
    refreshInputs();
    midiAccess.addEventListener("statechange", refreshInputs);
    return () => midiAccess.removeEventListener("statechange", refreshInputs);
  }, [midiAccess]);

  const handleMidiMessage = useCallback(
    (event: MIDIMessageEvent) => {
      if (!event.data) return;
      const message = decodeMidiMessage(event.data);
      if (!message) return;
      if (midiChannel !== "omni" && message.channel !== midiChannel) return;
      setLastMidiMessage(message);

      if (message.type === "noteon") {
        pressNote(message.note, message.velocity / 127);
        return;
      }
      if (message.type === "noteoff") {
        releaseNote(message.note);
        return;
      }
      if (message.type === "pitchbend") {
        engineRef.current?.setPitchBend(message.value);
        return;
      }
      if (message.controller === 64) {
        engineRef.current?.setSustain(message.value >= 64);
        return;
      }

      const normalized = message.value / 127;
      const mapped: Partial<SynthParams> = {};
      switch (message.controller) {
        case 1:
          mapped.lfoDepth = normalized * 0.3;
          break;
        case 7:
          mapped.master = normalized;
          break;
        case 16:
          mapped.morphA = normalized;
          break;
        case 17:
          mapped.morphB = normalized;
          break;
        case 18:
          mapped.oscMix = normalized;
          break;
        case 71:
          mapped.resonance = normalized * 18;
          break;
        case 72: {
          const releaseValue = 0.03 + normalized * 4;
          mapped.release = releaseValue;
          mapped.releaseA = releaseValue;
          mapped.releaseB = releaseValue;
          break;
        }
        case 73: {
          const attackValue = 0.001 + normalized * 2.5;
          mapped.attack = attackValue;
          mapped.attackA = attackValue;
          mapped.attackB = attackValue;
          break;
        }
        case 74:
          mapped.cutoff = sliderToHz(normalized);
          break;
        case 91:
          mapped.space = normalized * 0.8;
          break;
        case 93:
          mapped.delay = normalized * 0.8;
          break;
      }
      if (Object.keys(mapped).length > 0) {
        setParams((previous) => ({ ...previous, ...mapped }));
        setPreset("custom");
      }
    },
    [midiChannel, pressNote, releaseNote],
  );

  useEffect(() => {
    if (!midiAccess) return;
    const inputs = Array.from(midiAccess.inputs.values()).filter(
      (input) => midiInputId === "all" || input.id === midiInputId,
    );
    const handlers = inputs.map((input) => {
      const handler = (event: MIDIMessageEvent) => handleMidiMessage(event);
      input.onmidimessage = handler;
      return { input, handler };
    });
    return () => {
      for (const { input, handler } of handlers) {
        if (input.onmidimessage === handler) input.onmidimessage = null;
      }
    };
  }, [handleMidiMessage, midiAccess, midiInputId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, button")) return;
      const midi = COMPUTER_KEY_MAP[event.code];
      if (midi == null || event.repeat) return;
      event.preventDefault();
      pressNote(midi);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const midi = COMPUTER_KEY_MAP[event.code];
      if (midi == null) return;
      event.preventDefault();
      releaseNote(midi);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseAll);
    };
  }, [pressNote, releaseAll, releaseNote]);

  const update = useCallback(<K extends keyof SynthParams>(key: K, value: SynthParams[K]) => {
    setParams((previous) => ({ ...previous, [key]: value }));
    setPreset("custom");
  }, []);

  const persistUserPresets = (next: UserSynthPreset[]): boolean => {
    try {
      window.localStorage.setItem(USER_PRESETS_STORAGE_KEY, JSON.stringify(next));
      setUserPresets(next);
      setPresetMessage(null);
      return true;
    } catch (error) {
      setPresetMessage(
        error instanceof Error
          ? t(
              `Nie udało się zapisać presetów: ${error.message}`,
              `Could not save presets: ${error.message}`,
            )
          : t("Nie udało się zapisać presetów.", "Could not save presets."),
      );
      return false;
    }
  };

  const saveUserPreset = () => {
    const name = newPresetName.trim();
    if (!name) {
      setPresetMessage(
        t("Wpisz nazwę presetu przed zapisaniem.", "Enter a preset name before saving."),
      );
      return;
    }
    if (name.length > 48) {
      setPresetMessage(
        t(
          "Nazwa presetu może mieć maksymalnie 48 znaków.",
          "Preset names can be up to 48 characters long.",
        ),
      );
      return;
    }

    const existing = userPresets.find(
      (item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (!existing && userPresets.length >= 50) {
      setPresetMessage(
        t(
          "Osiągnięto limit 50 własnych presetów. Usuń jeden, aby zapisać kolejny.",
          "You have reached the limit of 50 custom presets. Delete one to save another.",
        ),
      );
      return;
    }
    const savedPreset: UserSynthPreset = {
      id:
        existing?.id ??
        (typeof globalThis.crypto?.randomUUID === "function"
          ? globalThis.crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`),
      name,
      params: { ...params },
    };
    const next = existing
      ? userPresets.map((item) => (item.id === existing.id ? savedPreset : item))
      : [...userPresets, savedPreset];
    if (!persistUserPresets(next)) return;
    setPreset(`user:${savedPreset.id}`);
    setNewPresetName("");
    setPresetMessage(
      existing
        ? t(`Zaktualizowano preset „${name}”.`, `Updated preset “${name}”.`)
        : t(`Zapisano preset „${name}”.`, `Saved preset “${name}”.`),
    );
  };

  const deleteSelectedUserPreset = () => {
    const selected = userPresets.find((item) => `user:${item.id}` === preset);
    if (!selected) return;
    if (!persistUserPresets(userPresets.filter((item) => item.id !== selected.id))) return;
    setPreset("init");
    setParams(DEFAULT_SYNTH_PARAMS);
    setPresetMessage(
      t(`Usunięto preset „${selected.name}”.`, `Deleted preset “${selected.name}”.`),
    );
  };

  const applyPreset = (id: string) => {
    if (id === "custom") {
      setPreset("custom");
      return;
    }
    if (id.startsWith("user:")) {
      const selected = userPresets.find((item) => `user:${item.id}` === id);
      if (!selected) {
        setPresetMessage(
          t("Nie znaleziono wybranego presetu.", "The selected preset could not be found."),
        );
        return;
      }
      setPreset(id);
      setParams({ ...selected.params });
      setPresetMessage(null);
      return;
    }
    const next = SYNTH_PRESETS[id];
    if (!next) return;
    setPreset(id);
    setParams((previous) => ({
      ...previous,
      ...next.params,
      oscillatorModeA: next.params.oscillatorModeA ?? "wavetable",
      oscillatorModeB: next.params.oscillatorModeB ?? "wavetable",
      oscBEnabled: next.params.oscBEnabled ?? true,
      filterEnabled: next.params.filterEnabled ?? true,
      lfoEnabled: next.params.lfoEnabled ?? true,
      distortionEnabled: next.params.distortionEnabled ?? false,
      distortionAmount: next.params.distortionAmount ?? DEFAULT_SYNTH_PARAMS.distortionAmount,
      chorusEnabled: next.params.chorusEnabled ?? false,
      chorusRate: next.params.chorusRate ?? DEFAULT_SYNTH_PARAMS.chorusRate,
      chorusDepth: next.params.chorusDepth ?? DEFAULT_SYNTH_PARAMS.chorusDepth,
      phaserEnabled: next.params.phaserEnabled ?? false,
      phaserRate: next.params.phaserRate ?? DEFAULT_SYNTH_PARAMS.phaserRate,
      phaserDepth: next.params.phaserDepth ?? DEFAULT_SYNTH_PARAMS.phaserDepth,
      distortionMix: next.params.distortionMix ?? DEFAULT_SYNTH_PARAMS.distortionMix,
      chorusMix: next.params.chorusMix ?? DEFAULT_SYNTH_PARAMS.chorusMix,
      phaserMix: next.params.phaserMix ?? DEFAULT_SYNTH_PARAMS.phaserMix,
      delayEnabled: next.params.delayEnabled ?? true,
      delayTone: next.params.delayTone ?? DEFAULT_SYNTH_PARAMS.delayTone,
      reverbEnabled: next.params.reverbEnabled ?? true,
      reverbDecay: next.params.reverbDecay ?? DEFAULT_SYNTH_PARAMS.reverbDecay,
      reverbTone: next.params.reverbTone ?? DEFAULT_SYNTH_PARAMS.reverbTone,
      reverbPreDelay: next.params.reverbPreDelay ?? DEFAULT_SYNTH_PARAMS.reverbPreDelay,
      oscADetune: next.params.oscADetune ?? DEFAULT_SYNTH_PARAMS.oscADetune,
      oscBDetune: next.params.oscBDetune ?? DEFAULT_SYNTH_PARAMS.oscBDetune,
      phaseA: next.params.phaseA ?? DEFAULT_SYNTH_PARAMS.phaseA,
      phaseB: next.params.phaseB ?? DEFAULT_SYNTH_PARAMS.phaseB,
    }));
  };

  const randomize = () => {
    const tables: SynthWavetableId[] = SYNTH_WAVETABLES.filter(
      ({ id }) => !CLASSIC_WAVES.some((wave) => wave.value === id),
    ).map((table) => table.id);
    const classicWaves = CLASSIC_WAVES.map(({ value }) => value);
    const noiseProfiles = SYNTH_NOISE_PROFILES.map(({ id }) => id);
    const filters: SynthFilterType[] = ["lowpass", "highpass", "bandpass"];
    const targets: SynthLfoTarget[] = ["pitch", "filter", "both"];
    const unisons: SynthUnison[] = [1, 2, 4, 6];
    const pick = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)]!;
    setParams((previous) => ({
      ...previous,
      oscillatorModeA: pick(["classic", "wavetable", "noise"]),
      oscillatorModeB: pick(["classic", "wavetable", "noise"]),
      oscBEnabled: true,
      classicWaveA: pick(classicWaves),
      classicWaveB: pick(classicWaves),
      noiseA: pick(noiseProfiles),
      noiseB: pick(noiseProfiles),
      wavetableA: pick(tables),
      wavetableB: pick(tables),
      distortionEnabled: Math.random() < 0.5,
      distortionAmount: Math.random() * 85,
      chorusEnabled: Math.random() < 0.5,
      chorusRate: 0.15 + Math.random() * 3.5,
      chorusDepth: 0.15 + Math.random() * 0.75,
      phaserEnabled: Math.random() < 0.5,
      phaserRate: 0.1 + Math.random() * 2.5,
      phaserDepth: 0.15 + Math.random() * 0.75,
      distortionMix: 0.25 + Math.random() * 0.65,
      chorusMix: 0.2 + Math.random() * 0.6,
      phaserMix: 0.2 + Math.random() * 0.65,
      delayEnabled: Math.random() < 0.75,
      delayTone: Math.random(),
      reverbEnabled: Math.random() < 0.75,
      reverbDecay: 0.6 + Math.random() * 4.4,
      reverbTone: 0.15 + Math.random() * 0.85,
      reverbPreDelay: Math.random() * 0.12,
      filterEnabled: Math.random() < 0.5,
      lfoEnabled: Math.random() < 0.5,
      morphA: Math.random(),
      morphB: Math.random(),
      oscMix: 0.22 + Math.random() * 0.62,
      oscADetune: -24 + Math.random() * 48,
      phaseA: Math.round(Math.random() * 360),
      phaseB: Math.round(Math.random() * 360),
      oscBTranspose: pick([-1, 0, 0, 1]),
      oscBDetune: -18 + Math.random() * 36,
      unison: pick(unisons),
      unisonDetune: 4 + Math.random() * 26,
      filterType: pick(filters),
      cutoff: sliderToHz(0.18 + Math.random() * 0.68),
      resonance: 2 + Math.random() * 11,
      filterEnv: Math.random() * 0.72,
      attack: 0.005 + Math.random() * 0.8,
      decay: 0.16 + Math.random() * 1.1,
      sustain: 0.24 + Math.random() * 0.7,
      release: 0.18 + Math.random() * 1.7,
      attackA: 0.004 + Math.random() * 0.7,
      decayA: 0.12 + Math.random() * 1.2,
      sustainA: 0.2 + Math.random() * 0.7,
      releaseA: 0.16 + Math.random() * 1.9,
      attackB: 0.005 + Math.random() * 0.8,
      decayB: 0.14 + Math.random() * 1.3,
      sustainB: 0.18 + Math.random() * 0.72,
      releaseB: 0.2 + Math.random() * 2.1,
      lfoRate: 0.2 + Math.random() * 8,
      lfoDepth: Math.random() * 0.15,
      lfoTarget: pick(targets),
      delay: Math.random() * 0.3,
      delayTime: 0.14 + Math.random() * 0.54,
      delayFeedback: 0.16 + Math.random() * 0.4,
      space: Math.random() * 0.38,
    }));
    setPreset("custom");
  };

  const selectedUserPreset = userPresets.find((item) => `user:${item.id}` === preset);
  const lastMidiMessageLabel = lastMidiMessage
    ? midiMessageLabel(lastMidiMessage, t)
    : t("Brak komunikatów", "No messages");

  return (
    <div className="mt-6 space-y-4">
      <header className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div className="max-w-2xl">
          <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            <Waves className="size-3.5" /> {t("Instrument / WT-01", "Instrument / WT-01")}
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
            KILN SYNTHESIZER
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {t(
              "Polifoniczny syntezator wavetable do szkicowania basów, leadów i padów. Graj na klawiaturze komputera lub dotykaj klawiszy poniżej.",
              "A polyphonic wavetable synth for sketching basses, leads, and pads. Play with your computer keyboard or tap the keys below.",
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-background px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <span
              className={cn(
                "size-1.5 rounded-full",
                ready ? "bg-foreground" : "bg-muted-foreground animate-pulse",
              )}
            />
            {ready ? t("Web Audio gotowe", "Web Audio ready") : t("Uruchamianie", "Starting")}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              releaseAll();
              setParams(DEFAULT_SYNTH_PARAMS);
              setPreset("init");
            }}
          >
            <RotateCcw /> {t("Resetuj", "Reset")}
          </Button>
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.8fr)]">
        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                  {t("Wizualizacja oscylatora", "Oscillator visualization")}
                </p>
                <h3 className="mt-1 font-display text-base font-semibold tracking-tight">
                  {t("Podgląd fali", "Waveform scope")}
                </h3>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                <AudioLines className="size-3.5" /> {t("32 harmoniczne", "32 harmonics")}
              </div>
            </div>
            <WavetableDisplay params={params} />
          </section>

          <section
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            aria-label={t("Podgląd filtra, unisonu i LFO", "Filter, unison, and LFO previews")}
          >
            <FilterResponsePreview params={params} />
            <UnisonPreview params={params} />
            <LfoPreview params={params} />
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <ControlPanel title={t("Oscylator A", "Oscillator A")} eyebrow={t("Główny", "Primary")}>
              <div className="space-y-4">
                <div
                  className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1"
                  aria-label={t("Tryb fali oscylatora A", "Oscillator A waveform mode")}
                >
                  {oscillatorModes.map(({ value: mode, label }) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={params.oscillatorModeA === mode}
                      onClick={() => update("oscillatorModeA", mode)}
                      className={cn(
                        "rounded-sm px-3 py-2 text-xs capitalize transition-colors",
                        params.oscillatorModeA === mode
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {params.oscillatorModeA === "classic" ? (
                  <SynthSelect<SynthClassicWaveform>
                    label={t("Kształt fali", "Classic shape")}
                    value={params.classicWaveA}
                    options={classicWaveOptions}
                    onChange={(value) => update("classicWaveA", value)}
                  />
                ) : params.oscillatorModeA === "noise" ? (
                  <SynthSelect<SynthNoiseProfile>
                    label={t("Profil szumu", "Noise profile")}
                    value={params.noiseA}
                    options={noiseOptions}
                    onChange={(value) => update("noiseA", value)}
                  />
                ) : (
                  <>
                    <SynthSelect
                      label={t("Tablica fal", "Wavetable")}
                      value={params.wavetableA}
                      options={SYNTH_WAVETABLES.filter(
                        ({ id }) => !CLASSIC_WAVES.some((wave) => wave.value === id),
                      ).map(({ id, label }) => ({ value: id, label }))}
                      onChange={(value) => update("wavetableA", value)}
                    />
                    <SynthSlider
                      label={t("Pozycja", "Position")}
                      value={params.morphA}
                      min={0}
                      max={1}
                      step={0.01}
                      display={`${Math.round(params.morphA * 100)}%`}
                      onChange={(value) => update("morphA", value)}
                    />
                  </>
                )}
                {params.oscillatorModeA !== "noise" && (
                  <>
                    <SynthSlider
                      label={t("Faza", "Phase")}
                      value={params.phaseA}
                      min={0}
                      max={360}
                      step={1}
                      display={`${Math.round(params.phaseA)}°`}
                      onChange={(value) => update("phaseA", value)}
                    />
                    <SynthSlider
                      label={t("Rozstrojenie", "Detune")}
                      value={params.oscADetune}
                      min={-100}
                      max={100}
                      step={1}
                      display={`${params.oscADetune > 0 ? "+" : ""}${Math.round(params.oscADetune)} ct`}
                      onChange={(value) => update("oscADetune", value)}
                    />
                  </>
                )}
              </div>
            </ControlPanel>
            <ControlPanel title={t("Oscylator B", "Oscillator B")} eyebrow={t("Warstwa", "Layer")}>
              <div className="space-y-4">
                <button
                  type="button"
                  aria-pressed={params.oscBEnabled}
                  onClick={() => update("oscBEnabled", !params.oscBEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.oscBEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>{t("Oscylator B", "Oscillator B")}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.oscBEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.oscBEnabled}
                  className={cn(
                    "min-w-0 space-y-4 transition-opacity",
                    !params.oscBEnabled && "opacity-40",
                  )}
                >
                  <div
                    className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1"
                    aria-label={t("Tryb fali oscylatora B", "Oscillator B waveform mode")}
                  >
                    {oscillatorModes.map(({ value: mode, label }) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={params.oscillatorModeB === mode}
                        onClick={() => update("oscillatorModeB", mode)}
                        className={cn(
                          "rounded-sm px-3 py-2 text-xs capitalize transition-colors",
                          params.oscillatorModeB === mode
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {params.oscillatorModeB === "classic" ? (
                    <SynthSelect<SynthClassicWaveform>
                      label={t("Kształt fali", "Classic shape")}
                      value={params.classicWaveB}
                      options={classicWaveOptions}
                      onChange={(value) => update("classicWaveB", value)}
                    />
                  ) : params.oscillatorModeB === "noise" ? (
                    <SynthSelect<SynthNoiseProfile>
                      label={t("Profil szumu", "Noise profile")}
                      value={params.noiseB}
                      options={noiseOptions}
                      onChange={(value) => update("noiseB", value)}
                    />
                  ) : (
                    <>
                      <SynthSelect
                        label={t("Tablica fal", "Wavetable")}
                        value={params.wavetableB}
                        options={SYNTH_WAVETABLES.filter(
                          ({ id }) => !CLASSIC_WAVES.some((wave) => wave.value === id),
                        ).map(({ id, label }) => ({ value: id, label }))}
                        onChange={(value) => update("wavetableB", value)}
                      />
                      <SynthSlider
                        label={t("Pozycja", "Position")}
                        value={params.morphB}
                        min={0}
                        max={1}
                        step={0.01}
                        display={`${Math.round(params.morphB * 100)}%`}
                        onChange={(value) => update("morphB", value)}
                      />
                    </>
                  )}
                  {params.oscillatorModeB !== "noise" && (
                    <>
                      <SynthSlider
                        label={t("Faza", "Phase")}
                        value={params.phaseB}
                        min={0}
                        max={360}
                        step={1}
                        display={`${Math.round(params.phaseB)}°`}
                        onChange={(value) => update("phaseB", value)}
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <SynthSlider
                          label={t("Oktawa", "Octave")}
                          value={params.oscBTranspose}
                          min={-2}
                          max={2}
                          step={1}
                          display={`${params.oscBTranspose > 0 ? "+" : ""}${params.oscBTranspose}`}
                          onChange={(value) => update("oscBTranspose", value)}
                        />
                        <SynthSlider
                          label={t("Dostrojenie", "Fine")}
                          value={params.oscBDetune}
                          min={-100}
                          max={100}
                          step={1}
                          display={`${params.oscBDetune > 0 ? "+" : ""}${Math.round(params.oscBDetune)} ct`}
                          onChange={(value) => update("oscBDetune", value)}
                        />
                      </div>
                    </>
                  )}
                  <SynthSlider
                    label={t("Balans A / B", "Blend A / B")}
                    value={params.oscMix}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.oscMix * 100)}% B`}
                    onChange={(value) => update("oscMix", value)}
                  />
                </fieldset>
              </div>
            </ControlPanel>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <ControlPanel title={t("Filtr", "Filter")} eyebrow={t("Barwa", "Contour")}>
              <div className="space-y-4">
                <button
                  type="button"
                  aria-pressed={params.filterEnabled}
                  onClick={() => update("filterEnabled", !params.filterEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.filterEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>{t("Filtr", "Filter")}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.filterEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.filterEnabled}
                  className={cn(
                    "min-w-0 space-y-4 transition-opacity",
                    !params.filterEnabled && "opacity-40",
                  )}
                >
                  <SynthSelect<SynthFilterType>
                    label={t("Typ", "Type")}
                    value={params.filterType}
                    options={[
                      { value: "lowpass", label: t("Dolnoprzepustowy 24 dB", "Low-pass 24 dB") },
                      { value: "ladder", label: t("Drabinkowy", "Ladder") },
                      { value: "highpass", label: t("Górnoprzepustowy", "High-pass") },
                      { value: "bandpass", label: t("Pasmowoprzepustowy", "Band-pass") },
                    ]}
                    onChange={(value) => update("filterType", value)}
                  />
                  <SynthSlider
                    label={t("Odcięcie", "Cutoff")}
                    value={hzToSlider(params.cutoff)}
                    min={0}
                    max={1}
                    step={0.001}
                    display={formatHz(params.cutoff)}
                    onChange={(value) => update("cutoff", sliderToHz(value))}
                  />
                  <SynthSlider
                    label={t("Rezonans", "Resonance")}
                    value={params.resonance}
                    min={0}
                    max={18}
                    step={0.1}
                    display={`${params.resonance.toFixed(1)} dB`}
                    onChange={(value) => update("resonance", value)}
                  />
                  <SynthSlider
                    label={t("Wpływ obwiedni", "Envelope amount")}
                    value={params.filterEnv}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.filterEnv * 100)}%`}
                    onChange={(value) => update("filterEnv", value)}
                  />
                </fieldset>
              </div>
            </ControlPanel>
            <ControlPanel title={t("Obwiednia amplitudy", "Amp envelope")} eyebrow="A / B">
              <div className="space-y-5">
                <div className="rounded-md border border-border bg-background p-3">
                  <EnvelopeDisplay
                    label="OSC A"
                    attack={params.attackA}
                    decay={params.decayA}
                    sustain={params.sustainA}
                    release={params.releaseA}
                  />
                  <div className="space-y-3">
                    <SynthSlider
                      label={t("Atak", "Attack")}
                      value={params.attackA}
                      min={0.001}
                      max={2.5}
                      step={0.001}
                      display={formatSeconds(params.attackA)}
                      onChange={(value) => update("attackA", value)}
                    />
                    <SynthSlider
                      label={t("Opadanie", "Decay")}
                      value={params.decayA}
                      min={0.01}
                      max={3}
                      step={0.01}
                      display={formatSeconds(params.decayA)}
                      onChange={(value) => update("decayA", value)}
                    />
                    <SynthSlider
                      label={t("Podtrzymanie", "Sustain")}
                      value={params.sustainA}
                      min={0}
                      max={1}
                      step={0.01}
                      display={`${Math.round(params.sustainA * 100)}%`}
                      onChange={(value) => update("sustainA", value)}
                    />
                    <SynthSlider
                      label={t("Zwolnienie", "Release")}
                      value={params.releaseA}
                      min={0.03}
                      max={4}
                      step={0.01}
                      display={formatSeconds(params.releaseA)}
                      onChange={(value) => update("releaseA", value)}
                    />
                  </div>
                </div>
                <div className="rounded-md border border-border bg-background p-3">
                  <fieldset
                    disabled={!params.oscBEnabled}
                    className={cn(
                      "min-w-0 space-y-3 transition-opacity",
                      !params.oscBEnabled && "opacity-40",
                    )}
                  >
                    <EnvelopeDisplay
                      label="OSC B"
                      attack={params.attackB}
                      decay={params.decayB}
                      sustain={params.sustainB}
                      release={params.releaseB}
                    />
                    <div className="space-y-3">
                      <SynthSlider
                        label={t("Atak", "Attack")}
                        value={params.attackB}
                        min={0.001}
                        max={2.5}
                        step={0.001}
                        display={formatSeconds(params.attackB)}
                        onChange={(value) => update("attackB", value)}
                      />
                      <SynthSlider
                        label={t("Opadanie", "Decay")}
                        value={params.decayB}
                        min={0.01}
                        max={3}
                        step={0.01}
                        display={formatSeconds(params.decayB)}
                        onChange={(value) => update("decayB", value)}
                      />
                      <SynthSlider
                        label={t("Podtrzymanie", "Sustain")}
                        value={params.sustainB}
                        min={0}
                        max={1}
                        step={0.01}
                        display={`${Math.round(params.sustainB * 100)}%`}
                        onChange={(value) => update("sustainB", value)}
                      />
                      <SynthSlider
                        label={t("Zwolnienie", "Release")}
                        value={params.releaseB}
                        min={0.03}
                        max={4}
                        step={0.01}
                        display={formatSeconds(params.releaseB)}
                        onChange={(value) => update("releaseB", value)}
                      />
                    </div>
                  </fieldset>
                </div>
              </div>
            </ControlPanel>
          </div>
        </div>

        <aside className="space-y-4">
          <ControlPanel title={t("Kontroler MIDI", "MIDI controller")} eyebrow="Web MIDI">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      midiStatus === "ready" && midiInputs.length > 0
                        ? "bg-foreground"
                        : midiStatus === "error"
                          ? "bg-destructive"
                          : "bg-muted-foreground",
                    )}
                  />
                  {midiStatus === "unsupported"
                    ? t("Niedostępne", "Unavailable")
                    : midiStatus === "requesting"
                      ? t("Skanowanie", "Scanning")
                      : midiStatus === "error"
                        ? t("Błąd dostępu", "Access error")
                        : midiInputs.length > 0
                          ? t(`${midiInputs.length} urządzeń`, `${midiInputs.length} devices`)
                          : t("Brak urządzeń", "No devices")}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void connectMidi()}
                  disabled={midiStatus === "requesting" || midiStatus === "unsupported"}
                >
                  <AudioLines />
                  {midiStatus === "requesting"
                    ? t("Skanuję…", "Scanning…")
                    : midiStatus === "ready"
                      ? t("Odśwież", "Refresh")
                      : t("Połącz MIDI", "Connect MIDI")}
                </Button>
              </div>
              {midiStatus === "unsupported" ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t(
                    "Web MIDI nie jest dostępne w tej przeglądarce. Użyj Chromium/Edge w bezpiecznym kontekście.",
                    "Web MIDI is not available in this browser. Use Chromium/Edge in a secure context.",
                  )}
                </p>
              ) : (
                <>
                  <SynthSelect
                    label={t("Wejście", "Input")}
                    value={midiInputId}
                    options={[
                      { value: "all", label: t("Wszystkie wejścia", "All inputs") },
                      ...midiInputs.map((input) => ({
                        value: input.id,
                        label: input.name,
                      })),
                    ]}
                    disabled={midiStatus !== "ready" || midiInputs.length === 0}
                    onChange={setMidiInputId}
                  />
                  <SynthSelect
                    label={t("Kanał", "Channel")}
                    value={String(midiChannel)}
                    options={[
                      { value: "omni", label: t("Wszystkie kanały", "All channels") },
                      ...Array.from({ length: 16 }, (_, index) => ({
                        value: String(index),
                        label: t(`Kanał ${index + 1}`, `Channel ${index + 1}`),
                      })),
                    ]}
                    disabled={midiStatus !== "ready"}
                    onChange={(value) => setMidiChannel(value === "omni" ? "omni" : Number(value))}
                  />
                  <div className="rounded-md border border-border bg-background p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                        {t("Ostatni komunikat", "Last message")}
                      </span>
                      <span
                        className="max-w-[12rem] truncate font-mono text-[10px] tabular-nums text-foreground"
                        title={lastMidiMessageLabel}
                      >
                        {lastMidiMessageLabel}
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                      {t(
                        "Nuty, sustain i pitch bend działają od razu. CC1: modulacja · CC74: odcięcie · CC71: rezonans · CC91: przestrzeń.",
                        "Notes, sustain, and pitch bend work immediately. CC1: modulation · CC74: cutoff · CC71: resonance · CC91: space.",
                      )}
                    </p>
                  </div>
                </>
              )}
              {midiError && <p className="text-xs leading-relaxed text-destructive">{midiError}</p>}
            </div>
          </ControlPanel>

          <ControlPanel
            title={t("Przeglądarka presetów", "Preset browser")}
            eyebrow={t("Bank KILN", "KILN core bank")}
          >
            <div className="space-y-3">
              <select
                value={preset}
                onChange={(event) => applyPreset(event.target.value)}
                className="h-11 w-full rounded-sm border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
              >
                {Object.entries(SYNTH_PRESETS).map(([id, item]) => (
                  <option key={id} value={id}>
                    {t(SYNTH_PRESET_LABELS_PL[id] ?? item.label, item.label)}
                  </option>
                ))}
                {userPresets.length > 0 && (
                  <optgroup label={t("Moje presety", "My presets")}>
                    {userPresets.map((item) => (
                      <option key={item.id} value={`user:${item.id}`}>
                        {item.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="custom">{t("Własna barwa", "Custom patch")}</option>
              </select>
              <p className="min-h-5 text-xs leading-relaxed text-muted-foreground">
                {SYNTH_PRESETS[preset]
                  ? t(
                      SYNTH_PRESETS[preset].detail,
                      SYNTH_PRESET_DETAILS_EN[preset] ?? SYNTH_PRESETS[preset].detail,
                    )
                  : selectedUserPreset
                    ? t(
                        "Własny preset zapisany w tej przeglądarce",
                        "Custom preset saved in this browser",
                      )
                    : t("Parametry zmienione ręcznie", "Parameters changed manually")}
              </p>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <input
                  aria-label={t("Nazwa własnego presetu", "Custom preset name")}
                  value={newPresetName}
                  onChange={(event) => setNewPresetName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") saveUserPreset();
                  }}
                  maxLength={48}
                  placeholder={t("Nazwa nowego presetu", "New preset name")}
                  className="h-11 min-w-0 rounded-sm border border-border bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30"
                />
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={saveUserPreset}
                  aria-label={t("Zapisz własny preset", "Save custom preset")}
                >
                  <Save /> {t("Zapisz", "Save")}
                </Button>
              </div>
              {selectedUserPreset && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={deleteSelectedUserPreset}
                  className="w-full"
                >
                  <Trash2 /> {t("Usuń wybrany preset", "Delete selected preset")}
                </Button>
              )}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t(
                  "Własne presety są zapisywane lokalnie w tej przeglądarce. Zapis o tej samej nazwie aktualizuje istniejący preset.",
                  "Custom presets are saved locally in this browser. Saving with the same name updates the existing preset.",
                )}
              </p>
              {presetMessage && (
                <p role="status" className="text-xs leading-relaxed text-muted-foreground">
                  {presetMessage}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={randomize}>
                  <Sparkles /> {t("Losuj", "Randomize")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    releaseAll();
                    setParams(DEFAULT_SYNTH_PARAMS);
                    setPreset("init");
                  }}
                >
                  <RotateCcw /> {t("Początkowa", "Init")}
                </Button>
              </div>
            </div>
          </ControlPanel>

          <ControlPanel
            title={t("Unison i ruch", "Unison & motion")}
            eyebrow={t("Silnik głosów", "Voice engine")}
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <SynthSelect<SynthUnison>
                  label={t("Głosy", "Voices")}
                  value={params.unison}
                  options={[1, 2, 4, 6].map((value) => ({
                    value: value as SynthUnison,
                    label: `${value} ${value === 1 ? t("głos", "voice") : t("głosy", "voices")}`,
                  }))}
                  onChange={(value) => update("unison", value)}
                />
                <SynthSlider
                  label={t("Rozstaw", "Spread")}
                  value={params.unisonDetune}
                  min={0}
                  max={36}
                  step={1}
                  display={`${Math.round(params.unisonDetune)} ct`}
                  onChange={(value) => update("unisonDetune", value)}
                />
              </div>
              <button
                type="button"
                aria-pressed={params.lfoEnabled}
                onClick={() => update("lfoEnabled", !params.lfoEnabled)}
                className={cn(
                  "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                  params.lfoEnabled
                    ? "border-border bg-background text-foreground"
                    : "border-border bg-well text-muted-foreground",
                )}
              >
                <span>LFO</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                  {params.lfoEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                </span>
              </button>
              <fieldset
                disabled={!params.lfoEnabled}
                className={cn(
                  "min-w-0 space-y-4 transition-opacity",
                  !params.lfoEnabled && "opacity-40",
                )}
              >
                <SynthSelect<SynthLfoTarget>
                  label={t("Cel LFO", "LFO target")}
                  value={params.lfoTarget}
                  options={[
                    { value: "filter", label: t("Filtr", "Filter") },
                    { value: "pitch", label: t("Wysokość", "Pitch") },
                    { value: "both", label: t("Wysokość + filtr", "Pitch + filter") },
                  ]}
                  onChange={(value) => update("lfoTarget", value)}
                />
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t(
                    "Wybierz Wysokość, aby LFO poruszało podglądem fal i modulowało dźwięk.",
                    "Select Pitch to animate the wave displays and modulate the sound.",
                  )}
                </p>
                <SynthSlider
                  label={t("Szybkość LFO", "LFO rate")}
                  value={params.lfoRate}
                  min={0.1}
                  max={15}
                  step={0.1}
                  display={`${params.lfoRate.toFixed(1)} Hz`}
                  onChange={(value) => update("lfoRate", value)}
                />
                <SynthSlider
                  label={t("Głębokość LFO", "LFO depth")}
                  value={params.lfoDepth}
                  min={0}
                  max={0.3}
                  step={0.005}
                  display={`${Math.round(params.lfoDepth * 100)}%`}
                  onChange={(value) => update("lfoDepth", value)}
                />
              </fieldset>
            </div>
          </ControlPanel>

          <ControlPanel
            title={t("Sekcja efektów", "FX rack")}
            eyebrow={t("Multiefekty", "Multi-effects")}
          >
            <div className="space-y-5">
              <div className="space-y-3">
                <button
                  type="button"
                  aria-label={t("Przester", "Distortion")}
                  aria-pressed={params.distortionEnabled}
                  onClick={() => update("distortionEnabled", !params.distortionEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.distortionEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>{t("Przester", "Distortion")}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.distortionEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.distortionEnabled}
                  className={cn(
                    "space-y-3 transition-opacity",
                    !params.distortionEnabled && "opacity-40",
                  )}
                >
                  <SynthSlider
                    label={t("Wysterowanie", "Drive")}
                    value={params.distortionAmount}
                    min={0}
                    max={100}
                    step={1}
                    display={`${Math.round(params.distortionAmount)}%`}
                    onChange={(value) => update("distortionAmount", value)}
                  />
                  <SynthSlider
                    label={t("Miks", "Mix")}
                    value={params.distortionMix}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.distortionMix * 100)}%`}
                    onChange={(value) => update("distortionMix", value)}
                  />
                </fieldset>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <button
                  type="button"
                  aria-label={t("Chorus", "Chorus")}
                  aria-pressed={params.chorusEnabled}
                  onClick={() => update("chorusEnabled", !params.chorusEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.chorusEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>Chorus</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.chorusEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.chorusEnabled}
                  className={cn(
                    "grid grid-cols-2 gap-3 transition-opacity",
                    !params.chorusEnabled && "opacity-40",
                  )}
                >
                  <SynthSlider
                    label={t("Szybkość", "Rate")}
                    value={params.chorusRate}
                    min={0.1}
                    max={8}
                    step={0.1}
                    display={`${params.chorusRate.toFixed(1)} Hz`}
                    onChange={(value) => update("chorusRate", value)}
                  />
                  <SynthSlider
                    label={t("Głębokość", "Depth")}
                    value={params.chorusDepth}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.chorusDepth * 100)}%`}
                    onChange={(value) => update("chorusDepth", value)}
                  />
                </fieldset>
                <fieldset
                  disabled={!params.chorusEnabled}
                  className={cn("transition-opacity", !params.chorusEnabled && "opacity-40")}
                >
                  <SynthSlider
                    label={t("Miks", "Mix")}
                    value={params.chorusMix}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.chorusMix * 100)}%`}
                    onChange={(value) => update("chorusMix", value)}
                  />
                </fieldset>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <button
                  type="button"
                  aria-label={t("Phaser", "Phaser")}
                  aria-pressed={params.phaserEnabled}
                  onClick={() => update("phaserEnabled", !params.phaserEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.phaserEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>Phaser</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.phaserEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.phaserEnabled}
                  className={cn(
                    "grid grid-cols-2 gap-3 transition-opacity",
                    !params.phaserEnabled && "opacity-40",
                  )}
                >
                  <SynthSlider
                    label={t("Szybkość", "Rate")}
                    value={params.phaserRate}
                    min={0.1}
                    max={8}
                    step={0.1}
                    display={`${params.phaserRate.toFixed(1)} Hz`}
                    onChange={(value) => update("phaserRate", value)}
                  />
                  <SynthSlider
                    label={t("Głębokość", "Depth")}
                    value={params.phaserDepth}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.phaserDepth * 100)}%`}
                    onChange={(value) => update("phaserDepth", value)}
                  />
                </fieldset>
                <fieldset
                  disabled={!params.phaserEnabled}
                  className={cn("transition-opacity", !params.phaserEnabled && "opacity-40")}
                >
                  <SynthSlider
                    label={t("Miks", "Mix")}
                    value={params.phaserMix}
                    min={0}
                    max={1}
                    step={0.01}
                    display={`${Math.round(params.phaserMix * 100)}%`}
                    onChange={(value) => update("phaserMix", value)}
                  />
                </fieldset>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <button
                  type="button"
                  aria-label={t("Echo", "Delay")}
                  aria-pressed={params.delayEnabled}
                  onClick={() => update("delayEnabled", !params.delayEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.delayEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>{t("Echo", "Delay")}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.delayEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.delayEnabled}
                  className={cn(
                    "space-y-3 transition-opacity",
                    !params.delayEnabled && "opacity-40",
                  )}
                >
                  <div className="grid grid-cols-2 gap-3">
                    <SynthSlider
                      label={t("Czas", "Time")}
                      value={params.delayTime}
                      min={0.03}
                      max={1.1}
                      step={0.01}
                      display={formatSeconds(params.delayTime)}
                      onChange={(value) => update("delayTime", value)}
                    />
                    <SynthSlider
                      label={t("Sprzężenie", "Feedback")}
                      value={params.delayFeedback}
                      min={0}
                      max={0.8}
                      step={0.01}
                      display={`${Math.round(params.delayFeedback * 100)}%`}
                      onChange={(value) => update("delayFeedback", value)}
                    />
                  </div>
                  <SynthSlider
                    label={t("Miks", "Mix")}
                    value={params.delay}
                    min={0}
                    max={0.8}
                    step={0.01}
                    display={`${Math.round(params.delay * 100)}%`}
                    onChange={(value) => update("delay", value)}
                  />
                  <SynthSlider
                    label={t("Barwa echa", "Echo tone")}
                    value={params.delayTone}
                    min={0}
                    max={1}
                    step={0.01}
                    display={formatHz(600 + params.delayTone * 17400)}
                    onChange={(value) => update("delayTone", value)}
                  />
                </fieldset>
              </div>
              <div className="space-y-3 border-t border-border pt-4">
                <button
                  type="button"
                  aria-label={t("Pogłos", "Reverb")}
                  aria-pressed={params.reverbEnabled}
                  onClick={() => update("reverbEnabled", !params.reverbEnabled)}
                  className={cn(
                    "flex h-10 w-full items-center justify-between rounded-sm border px-3 text-xs transition-colors",
                    params.reverbEnabled
                      ? "border-border bg-background text-foreground"
                      : "border-border bg-well text-muted-foreground",
                  )}
                >
                  <span>{t("Pogłos", "Reverb")}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                    {params.reverbEnabled ? t("Wł.", "On") : t("Wył.", "Off")}
                  </span>
                </button>
                <fieldset
                  disabled={!params.reverbEnabled}
                  className={cn(
                    "space-y-3 transition-opacity",
                    !params.reverbEnabled && "opacity-40",
                  )}
                >
                  <div className="grid grid-cols-2 gap-3">
                    <SynthSlider
                      label={t("Zanik", "Decay")}
                      value={params.reverbDecay}
                      min={0.5}
                      max={7}
                      step={0.1}
                      display={formatSeconds(params.reverbDecay)}
                      onChange={(value) => update("reverbDecay", value)}
                    />
                    <SynthSlider
                      label={t("Miks", "Mix")}
                      value={params.space}
                      min={0}
                      max={0.8}
                      step={0.01}
                      display={`${Math.round(params.space * 100)}%`}
                      onChange={(value) => update("space", value)}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <SynthSlider
                      label={t("Barwa", "Tone")}
                      value={params.reverbTone}
                      min={0}
                      max={1}
                      step={0.01}
                      display={formatHz(700 + params.reverbTone * 17300)}
                      onChange={(value) => update("reverbTone", value)}
                    />
                    <SynthSlider
                      label={t("Wstępne opóźnienie", "Pre-delay")}
                      value={params.reverbPreDelay}
                      min={0}
                      max={0.25}
                      step={0.005}
                      display={`${Math.round(params.reverbPreDelay * 1000)} ms`}
                      onChange={(value) => update("reverbPreDelay", value)}
                    />
                  </div>
                </fieldset>
              </div>
            </div>
          </ControlPanel>

          <ControlPanel
            title={t("Wyjście i nagrywanie", "Output & recording")}
            eyebrow={t("Tor główny", "Master chain")}
          >
            <div className="space-y-4">
              <SynthSlider
                label={t("Głośność główna", "Master")}
                value={params.master}
                min={0}
                max={1}
                step={0.01}
                display={`${Math.round(params.master * 100)}%`}
                onChange={(value) => update("master", value)}
              />
              <div className="space-y-2 border-t border-border pt-4">
                <div className="grid grid-cols-2 gap-2">
                  {isRecording ? (
                    <Button type="button" variant="destructive" size="sm" onClick={stopRecording}>
                      <Square /> {t("Zatrzymaj", "Stop")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void startRecording()}
                      disabled={!ready}
                    >
                      <Circle className="fill-current" /> {t("Nagraj", "Record")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={downloadRecording}
                    disabled={!recordedAudio || isRecording}
                  >
                    <Download /> {t("Pobierz", "Download")}
                  </Button>
                </div>
                <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
                  {isRecording
                    ? t("Nagrywanie wyjścia syntezatora…", "Recording the synthesizer output…")
                    : recordedAudio
                      ? t("Nagranie gotowe do pobrania.", "Recording ready to download.")
                      : t(
                          "Nagraj grę na klawiaturze lub wejście MIDI.",
                          "Record your keyboard or MIDI performance.",
                        )}
                </p>
                <svg
                  viewBox="0 0 100 52"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={
                    isRecording
                      ? t("Podgląd fali nagrywanego dźwięku", "Waveform preview of the recording")
                      : isPreviewPlaying
                        ? t(
                            "Podgląd fali odtwarzanego nagrania",
                            "Waveform preview of the playing recording",
                          )
                        : recordedAudio
                          ? t(
                              `Podgląd fali nagrania, ${recordingDuration.toFixed(1)} s`,
                              `Recording waveform, ${recordingDuration.toFixed(1)} s`,
                            )
                          : t("Podgląd nagrywanego dźwięku", "Recording waveform preview")
                  }
                  className="h-20 w-full rounded-sm border border-border bg-background p-1"
                >
                  <path
                    d="M 0 26 H 100"
                    className="stroke-border"
                    strokeWidth="0.6"
                    vectorEffect="non-scaling-stroke"
                  />
                  {recordingWaveform.length > 1 && (
                    <polyline
                      points={recordingWaveform
                        .map(
                          (sample, index) =>
                            `${(index / (recordingWaveform.length - 1)) * 100},${isRecording || isPreviewPlaying ? 26 - sample * 23 : 26 - Math.abs(sample) * 23}`,
                        )
                        .join(" ")}
                      fill="none"
                      className="stroke-primary"
                      strokeWidth="1.6"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  {recordedAudio && !isRecording && (
                    <path
                      d={`M ${(recordingCurrentTime / Math.max(recordingDuration, 0.001)) * 100} 2 V 50`}
                      className="stroke-primary"
                      strokeWidth="0.7"
                      strokeDasharray="1.5 1.5"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </svg>
                {recordedAudioUrl && (
                  <div className="rounded-md border border-border bg-background p-3">
                    <audio
                      ref={recordingPlaybackRef}
                      src={recordedAudioUrl}
                      preload="metadata"
                      className="hidden"
                      onPause={() => setIsPreviewPlaying(false)}
                      onEnded={() => {
                        setIsPreviewPlaying(false);
                        setRecordingCurrentTime(recordingDuration);
                      }}
                      onLoadedMetadata={(event) =>
                        setRecordingDuration(event.currentTarget.duration || recordingDuration)
                      }
                    />
                    <div className="flex items-center gap-3">
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        onClick={() => void toggleRecordingPreview()}
                        aria-label={
                          isPreviewPlaying
                            ? t("Wstrzymaj odsłuch nagrania", "Pause recording preview")
                            : t("Odtwórz nagranie", "Play recording")
                        }
                      >
                        {isPreviewPlaying ? <Pause /> : <Play />}
                      </Button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3 font-mono text-[10px] tabular-nums text-muted-foreground">
                          <span>
                            {isPreviewPlaying
                              ? t("ODTWARZANIE WAV", "PLAYING WAV")
                              : t("NAGRANIE WAV", "WAV RECORDING")}
                          </span>
                          <span>
                            {formatPlaybackTime(recordingCurrentTime)} /{" "}
                            {formatPlaybackTime(recordingDuration)}
                          </span>
                        </div>
                        <input
                          aria-label={t("Pozycja odsłuchu nagrania", "Recording playback position")}
                          type="range"
                          min={0}
                          max={Math.max(recordingDuration, 0.01)}
                          step={0.01}
                          value={Math.min(recordingCurrentTime, recordingDuration)}
                          onChange={(event) => {
                            const currentTime = Number(event.currentTarget.value);
                            if (recordingPlaybackRef.current)
                              recordingPlaybackRef.current.currentTime = currentTime;
                            setRecordingCurrentTime(currentTime);
                          }}
                          className="mt-2 w-full"
                        />
                      </div>
                    </div>
                    {onAddToBeatmaker && recordedBuffer && (
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-3 w-full"
                        disabled={isSavingRecording}
                        onClick={async () => {
                          setIsSavingRecording(true);
                          try {
                            await onAddToBeatmaker({
                              buffer: recordedBuffer,
                              peaks: extractPeaks(recordedBuffer),
                              duration: recordedBuffer.duration,
                              filename: "kiln-synth-recording.wav",
                              title: "KILN Synth recording",
                            });
                          } catch (error) {
                            setRecordingError(
                              error instanceof Error
                                ? error.message
                                : "Could not add recording to Beatmaker.",
                            );
                          } finally {
                            setIsSavingRecording(false);
                          }
                        }}
                      >
                        Add to Beatmaker
                      </Button>
                    )}
                    {onSaveRecording && (
                      <Button
                        type="button"
                        variant={recordingSaved ? "secondary" : "outline"}
                        size="sm"
                        onClick={() => void saveRecordingToLibrary()}
                        disabled={recordingSaved || isSavingRecording}
                        className="mt-3 w-full"
                      >
                        <Library />{" "}
                        {recordingSaved
                          ? t("Zapisano w bibliotece", "Saved to library")
                          : isSavingRecording
                            ? t("Zapisywanie…", "Saving…")
                            : t("Dodaj do biblioteki", "Add to library")}
                      </Button>
                    )}
                  </div>
                )}
                {recordingError && (
                  <p role="alert" className="text-xs text-destructive">
                    {recordingError}
                  </p>
                )}
              </div>
            </div>
          </ControlPanel>

          <div className="rounded-xl border border-border bg-well p-4">
            <div className="flex items-start gap-3">
              <div className="rounded-md border border-border bg-card p-2">
                <Zap className="size-4" />
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  {t("Gra", "Performance")}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-foreground">
                  {t(
                    "A–L grają chromatycznie. W–U to czarne klawisze. Przytrzymaj klawisz, aby sterować obwiednią.",
                    "A–L play chromatically. W–U are the black keys. Hold a key to control the envelope.",
                  )}
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <section className="overflow-x-auto rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Volume2 className="size-4" />
            <h3 className="font-display text-sm font-semibold tracking-tight">
              {t("Klawiatura", "Performance keyboard")}
            </h3>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <SlidersHorizontal className="size-3.5" />{" "}
            {t(`${activeNotes.size} aktywne`, `${activeNotes.size} active`)}
          </div>
        </div>
        <SynthKeyboard activeNotes={activeNotes} onPress={pressNote} onRelease={releaseNote} />
      </section>
    </div>
  );
}
