import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  AudioLines,
  Combine,
  Flame,
  HardDrive,
  Languages,
  LoaderCircle,
  Moon,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Waves,
  X,
} from "lucide-react";
import { toast, Toaster } from "sonner";
import { KilnMark } from "@/components/kiln-mark";
import { LiveScope } from "@/components/live-scope";
import { KilnSynthesizer } from "@/components/kiln-synthesizer";
import { SampleCard, type SampleCardModel } from "@/components/sample-card";
import { SampleEditor } from "@/components/sample-editor";
import { MidiTrainingPanel } from "@/components/midi-training-panel";
import { Waveform } from "@/components/waveform";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DRUM_TYPES, generateDrum, type DrumType } from "@/lib/audio/drums";
import {
  downloadWav,
  playBuffer,
  stopPlayback,
  type RenderedSample,
  wrapSample,
  getAudioContext,
  resumeAudio,
} from "@/lib/audio/engine";
import { generateMidiLoop, renderMidiPreview } from "@/lib/audio/loops";
import { downloadMidiClip, type MidiClip } from "@/lib/audio/midi-file";
import {
  getLoopInstrumentLabel,
  loadLoopInstrument,
  MIDI_SELECTABLE_INSTRUMENTS,
  type LoopInstrument,
} from "@/lib/audio/loop-instruments";
import {
  LOOP_STYLES,
  LOOP_STYLE_LABELS,
  type LoopStyleSelection,
  type MelodyPlan,
} from "@/lib/audio/melody-plan";
import { extractPeaks, NOTE_NAMES } from "@/lib/audio/dsp";
import type { MidiTrainingPattern } from "@/lib/audio/midi-training";
import { combineSamples, type CombineSource } from "@/lib/audio/combine";
import {
  deleteAllStoredSamples,
  deleteStoredSample,
  getSampleFolder,
  getStoredSamples,
  SAMPLE_FOLDERS,
  SAMPLE_FOLDER_LABELS,
  saveStoredSample,
  type SampleFolder,
  updateStoredMidi,
  updateStoredSample,
} from "@/lib/audio/sample-storage";
import { generateOneshot, ONESHOT_TYPES, type OneshotType } from "@/lib/audio/oneshots";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

type Slot = SampleCardModel;
type LoopKeySelection = (typeof NOTE_NAMES)[number] | "random";
type LoopModeSelection = MelodyPlan["mode"] | "random";
type LoopInstrumentSelection = LoopInstrument | "random";
type StoredSample = SampleCardModel & {
  storageId: string;
  createdAt: number;
};
type CombineResult = SampleCardModel & {
  sampleId: string;
};
type CombineFile = CombineSource & {
  id: string;
  peaks: number[];
};

const MAX_SAMPLE_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_COMBINE_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_SAMPLE_DURATION_SECONDS = 5 * 60;

function makeSlot(id: string, title: string): Slot {
  return {
    id,
    title,
    peaks: [],
    duration: 0,
    generating: true,
  };
}

const DRUM_SLOTS: Slot[] = DRUM_TYPES.map((d) => makeSlot(d.id, d.label));
const ONESHOT_SLOTS: Slot[] = Array.from({ length: ONESHOT_TYPES.length }, (_, i) => {
  const t = ONESHOT_TYPES[i % ONESHOT_TYPES.length]!;
  return makeSlot(`oneshot-${i}`, t.label);
});
const LOOP_SLOTS: Slot[] = [0, 1, 2].map((i) => makeSlot(`loop-${i}`, "Klip MIDI"));

export function Studio() {
  const { language, setLanguage, appearance, setAppearance, t } = useI18n();
  const translateRef = useRef(t);
  translateRef.current = t;
  const [drums, setDrums] = useState<Slot[]>(DRUM_SLOTS);
  const [oneshots, setOneshots] = useState<Slot[]>(ONESHOT_SLOTS);
  const [loops, setLoops] = useState<Slot[]>(LOOP_SLOTS);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [bars, setBars] = useState(8);
  const [loopBpm, setLoopBpm] = useState(120);
  const [loopRandomTempo, setLoopRandomTempo] = useState(false);
  const [loopKey, setLoopKey] = useState<LoopKeySelection>("random");
  const [loopMode, setLoopMode] = useState<LoopModeSelection>("random");
  const [loopStyle, setLoopStyle] = useState<LoopStyleSelection>("random");
  const [midiPreviewInstrument, setMidiPreviewInstrument] =
    useState<LoopInstrumentSelection>("random");
  const [midiPreviewBusyId, setMidiPreviewBusyId] = useState<string | null>(null);
  const [midiTrainingPatterns, setMidiTrainingPatterns] = useState<MidiTrainingPattern[]>([]);
  const [storedSamples, setStoredSamples] = useState<StoredSample[]>([]);
  const [storageFolder, setStorageFolder] = useState<SampleFolder | "all">("all");
  const [storageSort, setStorageSort] = useState<"newest" | "oldest" | "name">("newest");
  const [editingSample, setEditingSample] = useState<{
    id: string;
    title: string;
    category: string;
    sample: RenderedSample;
  } | null>(null);
  const [savedSampleIds, setSavedSampleIds] = useState<Set<string>>(() => new Set());
  const [savingSampleIds, setSavingSampleIds] = useState<Set<string>>(() => new Set());
  const [storageLoading, setStorageLoading] = useState(true);
  const [libraryUploadBusy, setLibraryUploadBusy] = useState(false);
  const [deletingAllSamples, setDeletingAllSamples] = useState(false);
  const [combineFiles, setCombineFiles] = useState<CombineFile[]>([]);
  const [combineResults, setCombineResults] = useState<CombineResult[]>([]);
  const [combineBusy, setCombineBusy] = useState(false);
  const buffers = useRef(new Map<string, RenderedSample>());
  const genTick = useRef(new Map<string, number>());
  const playToken = useRef(0);
  const playingIdRef = useRef<string | null>(null);
  const combineFileInputRef = useRef<HTMLInputElement>(null);
  const libraryFileInputRef = useRef<HTMLInputElement>(null);
  const storedSamplesRef = useRef(storedSamples);
  const savedSampleStorageIds = useRef(new Map<string, string>());
  const savingSampleIdsRef = useRef(new Set<string>());
  const barsRef = useRef(bars);
  const loopSettingsRef = useRef({
    bpm: loopBpm,
    randomTempo: loopRandomTempo,
    key: loopKey,
    mode: loopMode,
    instrument: midiPreviewInstrument,
    style: loopStyle,
    trainingPatterns: midiTrainingPatterns,
  });
  barsRef.current = bars;
  storedSamplesRef.current = storedSamples;
  playingIdRef.current = playingId;
  loopSettingsRef.current = {
    bpm: loopBpm,
    randomTempo: loopRandomTempo,
    key: loopKey,
    mode: loopMode,
    instrument: midiPreviewInstrument,
    style: loopStyle,
    trainingPatterns: midiTrainingPatterns,
  };
  const stopActivePlayback = useCallback(() => {
    // A new render invalidates both an already playing buffer and any MIDI
    // preview that is still rendering in the background. This keeps an old
    // sound from starting again after the new sample is ready.
    stopPlayback();
    playToken.current += 1;
    playingIdRef.current = null;
    setPlayingId(null);
    setProgress(0);
    setMidiPreviewBusyId(null);
  }, []);
  const visibleStoredSamples = useMemo(() => {
    const filtered =
      storageFolder === "all"
        ? storedSamples
        : storedSamples.filter(
            (sample) => getSampleFolder(sample.category ?? "", sample.title) === storageFolder,
          );
    return [...filtered].sort((a, b) => {
      if (storageSort === "name") return a.title.localeCompare(b.title, "pl");
      return storageSort === "newest" ? b.createdAt - a.createdAt : a.createdAt - b.createdAt;
    });
  }, [storageFolder, storageSort, storedSamples]);

  const applySlot = useCallback(
    (setter: Dispatch<SetStateAction<Slot[]>>, id: string, patch: Partial<Slot>) => {
      setter((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    },
    [],
  );

  const archiveSample = useCallback(
    async (
      sample: RenderedSample,
      category: string,
      successMessage: string | null = t(
        "Zapisano próbkę w bibliotece.",
        "Sample saved to your library.",
      ),
    ) => {
      const storageId = crypto.randomUUID();
      buffers.current.set(storageId, sample);
      try {
        const folder = getSampleFolder(category, sample.title, sample.filename);
        const record = await saveStoredSample(storageId, folder, sample);
        setStoredSamples((previous) => [
          {
            id: record.id,
            storageId: record.id,
            title: record.title,
            subtitle: record.subtitle,
            bpm: record.bpm,
            scale: record.scale,
            bars: record.bars,
            midi: record.midi,
            category: SAMPLE_FOLDER_LABELS[folder],
            peaks: sample.peaks,
            duration: sample.duration,
            generating: false,
            createdAt: record.createdAt,
          },
          ...previous,
        ]);
        if (successMessage) toast.success(successMessage);
      } catch (err) {
        toast.error(
          t(
            "Próbka powstała, ale nie udało się zapisać jej w bibliotece.",
            "The sample was created, but couldn't be saved to your library.",
          ),
        );
        console.error(err);
        buffers.current.delete(storageId);
        return null;
      }
      return storageId;
    },
    [t],
  );

  const saveSynthRecording = useCallback(
    async (sample: RenderedSample) =>
      (await archiveSample(
        sample,
        "Synth",
        t("Dodano nagranie syntezatora do biblioteki.", "Synth recording added to your library."),
      )) !== null,
    [archiveSample, t],
  );

  const saveSample = useCallback(
    async (sampleId: string, category: string) => {
      if (savedSampleStorageIds.current.has(sampleId) || savingSampleIdsRef.current.has(sampleId)) {
        return;
      }
      const sample = buffers.current.get(sampleId);
      if (!sample) {
        toast.error(t("Nie znaleziono próbki do zapisania.", "Sample to save was not found."));
        return;
      }
      savingSampleIdsRef.current.add(sampleId);
      setSavingSampleIds((previous) => new Set(previous).add(sampleId));
      try {
        const storageId = await archiveSample(sample, category);
        if (storageId) {
          savedSampleStorageIds.current.set(sampleId, storageId);
          setSavedSampleIds((previous) => new Set(previous).add(sampleId));
          toast.success(t("Zapisano próbkę w bibliotece.", "Sample saved to your library."));
        }
      } finally {
        savingSampleIdsRef.current.delete(sampleId);
        setSavingSampleIds((previous) => {
          const next = new Set(previous);
          next.delete(sampleId);
          return next;
        });
      }
    },
    [archiveSample, t],
  );

  const saveMidiSample = useCallback(
    async (sampleId: string) => {
      if (savedSampleStorageIds.current.has(sampleId) || savingSampleIdsRef.current.has(sampleId)) {
        return;
      }
      const source = loops.find((sample) => sample.id === sampleId);
      const midi = buffers.current.get(sampleId)?.midi ?? source?.midi;
      if (!source || !midi) {
        toast.error(
          t("Nie znaleziono klipu MIDI do zapisania.", "MIDI clip to save was not found."),
        );
        return;
      }

      savingSampleIdsRef.current.add(sampleId);
      setSavingSampleIds((previous) => new Set(previous).add(sampleId));
      try {
        const previewInstrument =
          midiPreviewInstrument === "random" ? (midi.instrument ?? "synth") : midiPreviewInstrument;
        const rendered = await renderMidiPreview(midi, previewInstrument);
        const filenameBase =
          source.title
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "kiln-midi";
        const sample: RenderedSample = {
          ...rendered,
          title: source.title,
          filename: `${filenameBase}.wav`,
          subtitle: source.subtitle,
          bpm: midi.bpm,
          scale: source.scale,
          bars: midi.bars,
          midi,
        };
        const storageId = await archiveSample(
          sample,
          "Loops",
          t("Zapisano MIDI w bibliotece.", "MIDI saved to your library."),
        );
        if (storageId) {
          savedSampleStorageIds.current.set(sampleId, storageId);
          setSavedSampleIds((previous) => new Set(previous).add(sampleId));
        }
      } catch (error) {
        toast.error(
          t("Nie udało się przygotować MIDI do zapisania.", "Couldn't prepare MIDI for saving."),
        );
        console.error(error);
      } finally {
        savingSampleIdsRef.current.delete(sampleId);
        setSavingSampleIds((previous) => {
          const next = new Set(previous);
          next.delete(sampleId);
          return next;
        });
      }
    },
    [archiveSample, loops, midiPreviewInstrument, t],
  );

  const openSampleEditor = (sample: StoredSample) => {
    const rendered = buffers.current.get(sample.storageId);
    if (!rendered) {
      toast.error(
        t("Nie udało się wczytać dźwięku do edycji.", "Couldn't load audio for editing."),
      );
      return;
    }
    setEditingSample({
      id: sample.storageId,
      title: sample.title,
      category: sample.category ?? "Inne",
      sample: rendered,
    });
  };

  const saveEditedSample = async (
    sample: RenderedSample,
    mode: "overwrite" | "copy",
  ): Promise<boolean> => {
    if (!editingSample) return false;
    if (mode === "copy") {
      const extensionIndex = sample.filename.lastIndexOf(".");
      const copyFilename =
        extensionIndex > 0
          ? `${sample.filename.slice(0, extensionIndex)}-kopia${sample.filename.slice(extensionIndex)}`
          : `${sample.filename}-kopia.wav`;
      const copy = {
        ...sample,
        title: `${sample.title} (kopia)`,
        filename: copyFilename,
      };
      const storageId = await archiveSample(
        copy,
        editingSample.category,
        t("Zapisano kopię próbki w bibliotece.", "Sample copy saved to your library."),
      );
      return storageId !== null;
    }
    const record = await updateStoredSample(editingSample.id, sample);
    buffers.current.set(editingSample.id, sample);
    setStoredSamples((current) =>
      current.map((item) =>
        item.storageId === editingSample.id
          ? {
              ...item,
              title: record.title,
              subtitle: record.subtitle,
              bpm: record.bpm,
              scale: record.scale,
              bars: record.bars,
              peaks: sample.peaks,
              duration: sample.duration,
            }
          : item,
      ),
    );
    if (playingId === editingSample.id) {
      stopPlayback();
      playToken.current += 1;
      setPlayingId(null);
      setProgress(0);
    }
    toast.success(t("Zapisano zmiany próbki.", "Sample changes saved."));
    return true;
  };

  const roll = useCallback(
    async (
      id: string,
      setter: Dispatch<SetStateAction<Slot[]>>,
      factory: () => Promise<RenderedSample>,
      category: string,
    ) => {
      stopActivePlayback();
      const tick = (genTick.current.get(id) ?? 0) + 1;
      genTick.current.set(id, tick);
      applySlot(setter, id, { generating: true });
      try {
        const sample = await factory();
        if (genTick.current.get(id) !== tick) return;
        buffers.current.set(id, sample);
        savedSampleStorageIds.current.delete(id);
        setSavedSampleIds((previous) => {
          const next = new Set(previous);
          next.delete(id);
          return next;
        });
        applySlot(setter, id, {
          title: sample.title,
          subtitle: sample.subtitle,
          bpm: sample.bpm,
          scale: sample.scale,
          bars: sample.bars,
          category,
          peaks: sample.peaks,
          duration: sample.duration,
          midi: sample.midi,
          generating: false,
        });
        buffers.current.delete(`midi-preview:${id}`);
      } catch (err) {
        if (genTick.current.get(id) !== tick) return;
        applySlot(setter, id, { generating: false });
        toast.error(
          translateRef.current("Nie udało się wypalić próbki.", "Couldn't render the sample."),
        );
        console.error(err);
      }
    },
    [applySlot, stopActivePlayback],
  );

  const generateDrumSlot = useCallback(
    (id: DrumType) =>
      roll(
        id,
        setDrums,
        () => generateDrum(id),
        `Perkusja · ${DRUM_TYPES.find((item) => item.id === id)?.label ?? id}`,
      ),
    [roll],
  );

  const generateOneshotSlot = useCallback(
    (id: string, type: OneshotType) =>
      roll(
        id,
        setOneshots,
        () => generateOneshot(type),
        `One-shot · ${ONESHOT_TYPES.find((item) => item.id === type)?.label ?? type}`,
      ),
    [roll],
  );

  const generateLoopSlot = useCallback(
    (id: string, plan?: MelodyPlan) => {
      stopActivePlayback();
      const settings = loopSettingsRef.current;
      const selectedLibrarySample = settings.instrument.startsWith("library:")
        ? storedSamplesRef.current.find(
            (sample) => `library:${sample.storageId}` === settings.instrument,
          )
        : undefined;
      const instrumentLabel =
        selectedLibrarySample?.title ??
        (settings.instrument === "random"
          ? undefined
          : getLoopInstrumentLabel(settings.instrument));
      const tick = (genTick.current.get(id) ?? 0) + 1;
      genTick.current.set(id, tick);
      applySlot(setLoops, id, { generating: true });
      try {
        const generated = generateMidiLoop({
          bars: barsRef.current,
          bpm: settings.randomTempo ? "random" : settings.bpm,
          key: settings.key,
          mode: settings.mode,
          instrument: settings.instrument,
          instrumentLabel,
          style: settings.style === "random" ? undefined : settings.style,
          plan,
          trainingPatterns: settings.trainingPatterns,
        });
        if (genTick.current.get(id) !== tick) return Promise.resolve();
        buffers.current.delete(id);
        buffers.current.delete(`midi-preview:${id}`);
        savedSampleStorageIds.current.delete(id);
        setSavedSampleIds((previous) => {
          const next = new Set(previous);
          next.delete(id);
          return next;
        });
        applySlot(setLoops, id, {
          title: generated.title,
          subtitle: generated.subtitle,
          bpm: generated.bpm,
          scale: generated.scale,
          bars: generated.bars,
          category: `MIDI · ${
            settings.instrument === "random"
              ? "losowy instrument"
              : (selectedLibrarySample?.title ?? getLoopInstrumentLabel(settings.instrument))
          }`,
          peaks: [],
          duration: 0,
          midi: generated.midi,
          generating: false,
        });
      } catch (error) {
        if (genTick.current.get(id) !== tick) return Promise.resolve();
        applySlot(setLoops, id, { generating: false });
        toast.error(
          translateRef.current("Nie udało się wygenerować MIDI.", "Couldn't generate MIDI."),
        );
        console.error(error);
      }
      return Promise.resolve();
    },
    [applySlot, stopActivePlayback],
  );

  const handleCombineUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0) return;
    if (files.length > 5) {
      toast.error(
        t(
          "Możesz połączyć maksymalnie 5 sampli naraz.",
          "You can combine up to 5 samples at a time.",
        ),
      );
      return;
    }
    if (files.some((file) => file.size > MAX_SAMPLE_UPLOAD_BYTES)) {
      toast.error(
        t("Każdy sample może mieć maksymalnie 100 MB.", "Each sample can be up to 100 MB."),
      );
      return;
    }
    if (files.reduce((total, file) => total + file.size, 0) > MAX_COMBINE_UPLOAD_BYTES) {
      toast.error(
        t(
          "Łączny rozmiar plików nie może przekraczać 100 MB.",
          "The total file size cannot exceed 100 MB.",
        ),
      );
      return;
    }

    try {
      const loaded: CombineFile[] = [];
      for (const file of files) {
        const buffer = await getAudioContext().decodeAudioData(await file.arrayBuffer());
        if (buffer.duration > MAX_SAMPLE_DURATION_SECONDS) {
          toast.error(
            `${file.name}: ${t("sample może mieć maksymalnie 5 minut.", "sample must be 5 minutes or shorter.")}`,
          );
          return;
        }
        loaded.push({
          id: crypto.randomUUID(),
          name: file.name,
          buffer,
          peaks: wrapSample(buffer, { title: file.name, filename: file.name }).peaks,
        });
      }
      setCombineFiles(loaded);
      setCombineResults([]);
      toast.success(
        t(
          `Wczytano ${loaded.length} ${loaded.length === 1 ? "sample" : "sampli"}.`,
          `Loaded ${loaded.length} ${loaded.length === 1 ? "sample" : "samples"}.`,
        ),
      );
    } catch (err) {
      toast.error(
        t(
          "Nie udało się odczytać jednego z plików audio.",
          "Couldn't read one of the audio files.",
        ),
      );
      console.error(err);
    }
  };

  const removeCombineFile = (id: string) => {
    setCombineFiles((previous) => previous.filter((file) => file.id !== id));
    setCombineResults([]);
  };

  const importLibrarySamples = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setLibraryUploadBusy(true);
    let imported = 0;
    const failedFiles: string[] = [];
    try {
      for (const file of files) {
        if (file.size > MAX_SAMPLE_UPLOAD_BYTES) {
          failedFiles.push(`${file.name} (${t("plik przekracza 100 MB", "file exceeds 100 MB")})`);
          continue;
        }
        try {
          const buffer = await getAudioContext().decodeAudioData(await file.arrayBuffer());
          if (buffer.duration > MAX_SAMPLE_DURATION_SECONDS) {
            failedFiles.push(`${file.name} (${t("dłuższy niż 5 minut", "longer than 5 minutes")})`);
            continue;
          }
          const title =
            file.name.replace(/\.[^/.]+$/, "").trim() || t("Własny sample", "Imported sample");
          const sample = wrapSample(buffer, { title, filename: file.name });
          const category = getSampleFolder("", title, file.name);
          if (await archiveSample(sample, category, null)) imported += 1;
          else failedFiles.push(file.name);
        } catch (error) {
          console.error(`Unable to import audio file "${file.name}".`, error);
          failedFiles.push(file.name);
        }
      }

      if (imported > 0) {
        toast.success(
          t(
            `Dodano ${imported} ${sampleCountNoun(imported)} do biblioteki.`,
            `Added ${imported} ${imported === 1 ? "sample" : "samples"} to your library.`,
          ),
        );
      }
      if (failedFiles.length > 0) {
        const details = failedFiles.slice(0, 3).join(", ");
        const remaining = failedFiles.length > 3 ? ` (+${failedFiles.length - 3})` : "";
        toast.error(
          t(
            `Nie udało się dodać ${failedFiles.length} plików: ${details}${remaining}. Obsługiwane pliki audio do 100 MB i 5 minut.`,
            `Couldn't add ${failedFiles.length} file(s): ${details}${remaining}. Supported audio files must be under 100 MB and 5 minutes.`,
          ),
        );
      }
    } finally {
      setLibraryUploadBusy(false);
    }
  };

  const combineUploadedSamples = async () => {
    if (combineBusy || combineFiles.length === 0) return;
    stopActivePlayback();
    setCombineBusy(true);
    setCombineResults([]);
    try {
      const rendered = await combineSamples(combineFiles);
      const cards: CombineResult[] = [];
      for (const sample of rendered) {
        const sampleId = crypto.randomUUID();
        buffers.current.set(sampleId, sample);
        cards.push({
          id: sampleId,
          sampleId,
          title: sample.title,
          subtitle: sample.subtitle,
          bpm: sample.bpm,
          scale: sample.scale,
          bars: sample.bars,
          category: "Łączenie",
          peaks: sample.peaks,
          duration: sample.duration,
          generating: false,
        });
      }
      setCombineResults(cards);
      toast.success(
        t(
          "Gotowe — wybierz „Zapisz” przy wariancie, aby dodać go do biblioteki.",
          "Done — choose “Save” on a version to add it to your library.",
        ),
      );
    } catch (err) {
      toast.error(t("Nie udało się połączyć sampli.", "Couldn't combine the samples."));
      console.error(err);
    } finally {
      setCombineBusy(false);
    }
  };

  useEffect(() => {
    for (const d of DRUM_TYPES) void generateDrumSlot(d.id);
    ONESHOT_SLOTS.forEach((slot, i) => {
      const type = ONESHOT_TYPES[i % ONESHOT_TYPES.length]!.id;
      void generateOneshotSlot(slot.id, type);
    });
    for (const slot of LOOP_SLOTS) void generateLoopSlot(slot.id);
  }, [generateDrumSlot, generateOneshotSlot, generateLoopSlot]);

  useEffect(() => {
    let active = true;
    void getStoredSamples()
      .then(async (records) => {
        const restored = await Promise.all(
          records.map(async (record) => {
            const buffer = await getAudioContext().decodeAudioData(
              await record.audio.arrayBuffer(),
            );
            const sample = wrapSample(buffer, {
              title: localizeStoredCombineTitle(record.title, t),
              filename: localizeStoredCombineFilename(record.filename),
              subtitle: record.subtitle,
              bpm: record.bpm,
              scale: record.scale,
              bars: record.bars,
              midi: record.midi,
            });
            buffers.current.set(record.id, sample);
            return {
              id: record.id,
              storageId: record.id,
              title: localizeStoredCombineTitle(record.title, t),
              subtitle: record.subtitle,
              bpm: record.bpm,
              scale: record.scale,
              bars: record.bars,
              midi: record.midi,
              category:
                SAMPLE_FOLDER_LABELS[
                  getSampleFolder(record.category, record.title, record.filename)
                ],
              peaks: sample.peaks,
              duration: sample.duration,
              generating: false,
              createdAt: record.createdAt,
            } satisfies StoredSample;
          }),
        );
        if (active) {
          setStoredSamples((previous) => {
            const currentIds = new Set(previous.map((sample) => sample.storageId));
            return [
              ...restored.filter((sample) => !currentIds.has(sample.storageId)),
              ...previous,
            ].sort((a, b) => b.createdAt - a.createdAt);
          });
        }
      })
      .catch((err: unknown) => {
        if (active) {
          toast.error(t("Nie udało się wczytać biblioteki.", "Couldn't load your library."));
          console.error(err);
        }
      })
      .finally(() => {
        if (active) setStorageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    if (!playingId) return;
    const sample = buffers.current.get(playingId);
    if (!sample) return;
    const token = playToken.current;
    const started = performance.now();
    const dur = sample.duration * 1000;
    let raf = 0;
    const tick = () => {
      if (playToken.current !== token) return;
      const p = (performance.now() - started) / dur;
      if (p >= 1) {
        setPlayingId(null);
        setProgress(0);
        return;
      }
      setProgress(p);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playingId]);

  const handlePlay = async (id: string) => {
    const sample = buffers.current.get(id);
    if (!sample) return;
    if (playingId === id) {
      stopPlayback();
      playToken.current += 1;
      setPlayingId(null);
      setProgress(0);
      return;
    }
    try {
      await playBuffer(sample.buffer);
      playToken.current += 1;
      setPlayingId(id);
      setProgress(0);
    } catch (err) {
      toast.error(
        t(
          "Przeglądarka zablokowała dźwięk. Kliknij jeszcze raz.",
          "Your browser blocked audio. Click again to retry.",
        ),
      );
      console.error(err);
    }
  };

  const handleMidiPreview = async (id: string) => {
    const previewId = `midi-preview:${id}`;
    if (playingId === previewId) {
      await handlePlay(previewId);
      return;
    }

    const midi = buffers.current.get(id)?.midi ?? loops.find((sample) => sample.id === id)?.midi;
    if (!midi) {
      toast.error(
        t(
          "Nie znaleziono danych MIDI dla tego klipu.",
          "MIDI data for this clip could not be found.",
        ),
      );
      return;
    }

    setMidiPreviewBusyId(id);
    const requestToken = playToken.current;
    try {
      // AudioContext must be resumed while this click still has user activation.
      // Rendering a MIDI preview loads an instrument and renders offline first;
      // waiting until after that work makes browsers reject playback as autoplay.
      await resumeAudio();
      const previewInstrument =
        midiPreviewInstrument === "random" ? (midi.instrument ?? "synth") : midiPreviewInstrument;
      const preview = await renderMidiPreview(midi, previewInstrument);
      if (playToken.current !== requestToken) return;
      buffers.current.set(previewId, preview);
      await handlePlay(previewId);
    } catch (error) {
      toast.error(t("Nie udało się przygotować odsłuchu MIDI.", "Couldn't prepare MIDI playback."));
      console.error(error);
    } finally {
      setMidiPreviewBusyId((current) => (current === id ? null : current));
    }
  };

  const handleMidiChange = async (id: string, midi: MidiClip, stored = false) => {
    const sample = buffers.current.get(id);
    if (stored && !sample) {
      toast.error(
        t(
          "Nie znaleziono próbki do aktualizacji MIDI.",
          "Sample to update with MIDI was not found.",
        ),
      );
      return;
    }
    try {
      if (stored) await updateStoredMidi(id, midi);
      if (sample) buffers.current.set(id, { ...sample, midi });
      buffers.current.delete(`midi-preview:${id}`);
      if (playingId === `midi-preview:${id}`) {
        stopPlayback();
        playToken.current += 1;
        setPlayingId(null);
        setProgress(0);
      }
      if (stored) {
        setStoredSamples((previous) =>
          previous.map((item) => (item.storageId === id ? { ...item, midi } : item)),
        );
      } else {
        const loopExists = loops.some((item) => item.id === id);
        if (!loopExists && !sample) {
          toast.error(
            t("Nie znaleziono klipu MIDI do aktualizacji.", "MIDI clip to update was not found."),
          );
          return;
        }
        setLoops((previous) => previous.map((item) => (item.id === id ? { ...item, midi } : item)));
      }
    } catch (error) {
      toast.error(t("Nie udało się zapisać zmian MIDI.", "Couldn't save MIDI changes."));
      console.error(error);
    }
  };

  const handleDownload = (id: string) => {
    const sample = buffers.current.get(id);
    if (!sample) return;
    downloadWav(sample.buffer, sample.filename);
    toast.success(t(`Pobrano plik ${sample.filename}`, `Downloaded ${sample.filename}`));
  };

  const removeFromStorage = async (id: string) => {
    try {
      await deleteStoredSample(id);
      buffers.current.delete(id);
      for (const [sampleId, storageId] of savedSampleStorageIds.current) {
        if (storageId === id) {
          savedSampleStorageIds.current.delete(sampleId);
          setSavedSampleIds((previous) => {
            const next = new Set(previous);
            next.delete(sampleId);
            return next;
          });
        }
      }
      if (playingId === id) {
        stopPlayback();
        playToken.current += 1;
        setPlayingId(null);
        setProgress(0);
      }
      setStoredSamples((previous) => previous.filter((sample) => sample.storageId !== id));
    } catch (err) {
      toast.error(
        t(
          "Nie udało się usunąć próbki z biblioteki.",
          "Couldn't remove the sample from your library.",
        ),
      );
      console.error(err);
    }
  };

  const removeAllFromStorage = async () => {
    if (storedSamples.length === 0 || deletingAllSamples) return;
    const confirmed = window.confirm(
      t(
        `Usunąć ${storedSamples.length} ${sampleCountNoun(storedSamples.length)} z biblioteki? Tej operacji nie można cofnąć.`,
        `Delete ${storedSamples.length} ${storedSamples.length === 1 ? "sample" : "samples"} from your library? This can't be undone.`,
      ),
    );
    if (!confirmed) return;

    setDeletingAllSamples(true);
    try {
      await deleteAllStoredSamples();
      for (const sample of storedSamples) buffers.current.delete(sample.storageId);
      savedSampleStorageIds.current.clear();
      setSavedSampleIds(new Set());
      if (playingId && storedSamples.some((sample) => sample.storageId === playingId)) {
        stopPlayback();
        playToken.current += 1;
        setPlayingId(null);
        setProgress(0);
      }
      setStoredSamples([]);
      toast.success(
        t("Usunięto wszystkie próbki z biblioteki.", "All samples removed from your library."),
      );
    } catch (err) {
      toast.error(t("Nie udało się wyczyścić biblioteki.", "Couldn't clear your library."));
      console.error(err);
    } finally {
      setDeletingAllSamples(false);
    }
  };

  const regenerateDrums = () => {
    for (const d of DRUM_TYPES) void generateDrumSlot(d.id);
  };
  const regenerateOneshots = () => {
    ONESHOT_SLOTS.forEach((slot, i) => {
      const type = ONESHOT_TYPES[i % ONESHOT_TYPES.length]!.id;
      void generateOneshotSlot(slot.id, type);
    });
  };
  const regenerateLoops = () => {
    for (const slot of LOOP_SLOTS) void generateLoopSlot(slot.id);
  };

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <header className="mb-8 flex flex-col gap-5 sm:mb-10">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex items-center gap-3">
              <KilnMark />
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                  {t("Studio próbek", "Sample Studio")}
                </p>
                <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                  KILN
                </h1>
              </div>
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between lg:justify-end">
              <div className="flex items-center gap-2 self-start">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="font-mono"
                  onClick={() => setLanguage(language === "pl" ? "en" : "pl")}
                  aria-label={t("Zmień język na angielski", "Switch language to Polish")}
                  title={t("Zmień język na angielski", "Switch language to Polish")}
                >
                  <Languages />
                  {language === "pl" ? "EN" : "PL"}
                </Button>
                <div
                  className="flex items-center gap-1 rounded-md border border-border bg-card p-1"
                  role="group"
                  aria-label={t("Wygląd strony", "Page appearance")}
                >
                  <Button
                    type="button"
                    variant={appearance === "kiln" ? "secondary" : "ghost"}
                    size="icon"
                    className="size-8"
                    onClick={() => setAppearance("kiln")}
                    aria-label={t("Wygląd KILN", "KILN appearance")}
                    aria-pressed={appearance === "kiln"}
                    title={t("KILN · ciemny i neutralny", "KILN · dark and neutral")}
                  >
                    <Moon />
                  </Button>
                  <Button
                    type="button"
                    variant={appearance === "ember" ? "secondary" : "ghost"}
                    size="icon"
                    className="size-8"
                    onClick={() => setAppearance("ember")}
                    aria-label={t("Wygląd Żar", "Ember appearance")}
                    aria-pressed={appearance === "ember"}
                    title={t("Żar · ciepłe akcenty", "Ember · warm accents")}
                  >
                    <Flame />
                  </Button>
                  <Button
                    type="button"
                    variant={appearance === "daylight" ? "secondary" : "ghost"}
                    size="icon"
                    className="size-8"
                    onClick={() => setAppearance("daylight")}
                    aria-label={t("Wygląd Jasny", "Daylight appearance")}
                    aria-pressed={appearance === "daylight"}
                    title={t("Jasny · ciepły motyw", "Daylight · warm light theme")}
                  >
                    <Sun />
                  </Button>
                  <Button
                    type="button"
                    variant={appearance === "acidtrip" ? "secondary" : "ghost"}
                    size="icon"
                    className="size-8"
                    onClick={() => setAppearance("acidtrip")}
                    aria-label={t("Wygląd Odlot", "Freakout appearance")}
                    aria-pressed={appearance === "acidtrip"}
                    title={t(
                      "Odlot · neonowe kolory i zwariowane kształty",
                      "Freakout · neon colors and wild shapes",
                    )}
                  >
                    <Sparkles />
                  </Button>
                </div>
              </div>
              <LiveScope className="w-full lg:w-72" />
            </div>
          </div>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {t(
              "Proceduralne studio próbek. Syntetyczna perkusja i melodyjne one-shoty jako audio oraz generowanie, edycja i eksport pełnych klipów MIDI.",
              "A procedural sample studio for synthesized drums, melodic one-shots, and creating, editing, and exporting complete MIDI clips.",
            )}
          </p>
        </header>

        <Tabs defaultValue="drums">
          <TabsList className="grid-cols-6">
            <TabsTrigger value="drums">{t("Perkusja", "Drums")}</TabsTrigger>
            <TabsTrigger value="oneshots">{t("Melodyjne", "Melodic")}</TabsTrigger>
            <TabsTrigger value="loops">MIDI</TabsTrigger>
            <TabsTrigger value="synth" className="gap-1 px-1 text-xs sm:gap-2 sm:px-3 sm:text-sm">
              <Waves className="size-4" />
              <span className="hidden sm:inline">KILN SYNTHESIZER</span>
              <span className="sm:hidden">Synth</span>
            </TabsTrigger>
            <TabsTrigger value="combine" className="gap-1 px-1 text-xs sm:gap-2 sm:px-3 sm:text-sm">
              <Combine className="size-4" />
              {t("Łączenie", "Combine")}
            </TabsTrigger>
            <TabsTrigger value="storage" className="gap-1 px-1 text-xs sm:gap-2 sm:px-3 sm:text-sm">
              <HardDrive className="size-4" />
              {t("Biblioteka", "Library")}
              <span className="ml-1 hidden font-mono text-xs tabular-nums text-muted-foreground sm:inline">
                {storedSamples.length}
              </span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="drums">
            <SectionHead
              title={t("Perkusja", "Drums")}
              copy={t(
                "Syntezowane uderzenia, od krótkiego Perc po głęboki 808. Każde generowanie tworzy nową barwę.",
                "Synthesized hits, from short percussion to deep 808s. Each generation creates a new sound.",
              )}
              onRefresh={regenerateDrums}
              t={t}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {drums.map((sample) => (
                <SampleCard
                  key={sample.id}
                  sample={sample}
                  playing={playingId === sample.id}
                  progress={playingId === sample.id ? progress : null}
                  onPlay={() => void handlePlay(sample.id)}
                  onDownload={() => handleDownload(sample.id)}
                  onGenerate={() => void generateDrumSlot(sample.id as DrumType)}
                  onSave={() => void saveSample(sample.id, sample.category ?? "Perkusja")}
                  saved={savedSampleIds.has(sample.id)}
                  saving={savingSampleIds.has(sample.id)}
                />
              ))}
            </div>
          </TabsContent>

          <TabsContent value="oneshots">
            <SectionHead
              title={t("One-shoty", "One-shots")}
              copy={t(
                "Basy, syntezatory, plucki, gitarę i klawisze — każdy typ ma własną syntezę i muzyczne strojenie.",
                "Bass, synths, plucks, guitar, and keys — each type has its own synthesis and musical tuning.",
              )}
              onRefresh={regenerateOneshots}
              t={t}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {oneshots.map((sample, i) => (
                <SampleCard
                  key={sample.id}
                  sample={sample}
                  playing={playingId === sample.id}
                  progress={playingId === sample.id ? progress : null}
                  onPlay={() => void handlePlay(sample.id)}
                  onDownload={() => handleDownload(sample.id)}
                  onGenerate={() => {
                    const type = ONESHOT_TYPES[i % ONESHOT_TYPES.length]!.id;
                    void generateOneshotSlot(sample.id, type);
                  }}
                  onSave={() => void saveSample(sample.id, sample.category ?? "One-shot")}
                  saved={savedSampleIds.has(sample.id)}
                  saving={savingSampleIds.has(sample.id)}
                />
              ))}
            </div>
          </TabsContent>

          <TabsContent value="loops">
            <div className="mb-5 flex flex-col gap-4 sm:mb-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="max-w-xl">
                  <h2 className="font-display text-lg font-semibold tracking-tight">
                    {t("Generowanie MIDI", "MIDI Generation")}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {t(
                      "Twórz pełne, wielotaktowe pętle MIDI z melodią i harmonią w jednej muzycznej linii. Edytuj je jak w piano rollu DAW i odsłuchuj wybranym instrumentem.",
                      "Create full, multi-bar MIDI loops with melody and harmony in one musical phrase. Edit them in a DAW-style piano roll and preview with your chosen instrument.",
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                  <Button type="button" variant="outline" onClick={regenerateLoops}>
                    <RefreshCw />
                    {t("Nowy zestaw MIDI", "New MIDI Set")}
                  </Button>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BarLengthControl value={bars} onChange={setBars} t={t} />
                <LoopPitchControl
                  bpm={loopBpm}
                  onBpmChange={setLoopBpm}
                  randomTempo={loopRandomTempo}
                  onRandomTempoChange={setLoopRandomTempo}
                  keyName={loopKey}
                  onKeyChange={setLoopKey}
                  mode={loopMode}
                  onModeChange={setLoopMode}
                  instrument={midiPreviewInstrument}
                  onInstrumentChange={setMidiPreviewInstrument}
                  librarySamples={storedSamples}
                  libraryLoading={storageLoading}
                  style={loopStyle}
                  onStyleChange={setLoopStyle}
                  t={t}
                />
              </div>
              <MidiTrainingPanel onPatternsChange={setMidiTrainingPatterns} />
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {loops.map((sample) => (
                <SampleCard
                  key={sample.id}
                  sample={sample}
                  playing={false}
                  progress={null}
                  onPlay={() => {}}
                  onDownload={() => {}}
                  onGenerate={() => void generateLoopSlot(sample.id)}
                  onSave={() => void saveMidiSample(sample.id)}
                  saved={savedSampleIds.has(sample.id)}
                  saving={savingSampleIds.has(sample.id)}
                  onMidiPlay={() => void handleMidiPreview(sample.id)}
                  onMidiChange={(midi) => void handleMidiChange(sample.id, midi)}
                  midiPlaying={playingId === `midi-preview:${sample.id}`}
                  midiPreviewBusy={midiPreviewBusyId === sample.id}
                  midiProgress={playingId === `midi-preview:${sample.id}` ? progress : null}
                  onMidiDownload={() => {
                    const midi = loops.find((item) => item.id === sample.id)?.midi;
                    if (!midi) {
                      toast.error(
                        t(
                          "Nie znaleziono danych MIDI dla tego klipu.",
                          "MIDI data for this clip could not be found.",
                        ),
                      );
                      return;
                    }
                    downloadMidiClip(
                      midi,
                      sample.title.toLowerCase().replaceAll(" ", "-") + ".mid",
                    );
                    toast.success(t("Pobrano plik MIDI.", "MIDI file downloaded."));
                  }}
                  midiOnly
                />
              ))}
            </div>
          </TabsContent>

          <TabsContent value="synth">
            <KilnSynthesizer onSaveRecording={saveSynthRecording} />
          </TabsContent>

          <TabsContent value="combine">
            <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <h2 className="font-display text-lg font-semibold tracking-tight">
                  {t("Łączenie sampli", "Combine Samples")}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  {t(
                    "Wgraj od 1 do 5 własnych sampli. KILN ułoży z nich trzy nowe wersje: warstwową, pociętą rytmicznie i odwróconą teksturę. Zapisz tylko te, które chcesz zachować.",
                    "Upload 1–5 of your own samples. KILN will create three new versions: layered, rhythmically chopped, and reversed texture. Save only the versions you want to keep.",
                  )}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <input
                  ref={combineFileInputRef}
                  type="file"
                  multiple
                  accept="audio/*,.wav,.mp3,.ogg,.m4a,.aac,.flac"
                  onChange={(event) => void handleCombineUpload(event)}
                  className="sr-only"
                  aria-label={t(
                    "Wybierz od 1 do 5 sampli do łączenia",
                    "Choose 1–5 samples to combine",
                  )}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => combineFileInputRef.current?.click()}
                  disabled={combineBusy}
                >
                  <Upload />
                  {combineFiles.length > 0
                    ? t("Zmień pliki", "Change Files")
                    : t("Dodaj pliki", "Add Files")}
                </Button>
                <Button
                  type="button"
                  onClick={() => void combineUploadedSamples()}
                  disabled={combineFiles.length === 0 || combineBusy}
                >
                  {combineBusy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                  {combineBusy
                    ? t("Łączenie…", "Combining…")
                    : t("Stwórz warianty", "Create Versions")}
                </Button>
              </div>
            </div>

            <p className="mb-4 font-mono text-xs text-muted-foreground">
              {t(
                "WAV, MP3 i inne formaty audio · maks. 5 plików, 100 MB łącznie, do 5 minut na plik",
                "WAV, MP3, and other audio formats · up to 5 files, 100 MB total, 5 minutes per file",
              )}
            </p>

            {combineFiles.length > 0 ? (
              <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {combineFiles.map((file) => (
                  <div
                    key={file.id}
                    className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" title={file.name}>
                        {file.name}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">
                        {file.buffer.duration.toFixed(2)}s
                      </p>
                      <div className="mt-2">
                        <Waveform peaks={file.peaks} progress={null} generating={false} />
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeCombineFile(file.id)}
                      disabled={combineBusy}
                      aria-label={t(
                        `Usuń plik ${file.name} z listy`,
                        `Remove ${file.name} from the list`,
                      )}
                      title={t("Usuń plik", "Remove file")}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mb-6 rounded-xl border border-dashed border-border bg-card px-5 py-10 text-center">
                <AudioLines className="mx-auto size-6 text-muted-foreground" />
                <h3 className="mt-3 font-display text-base font-semibold">
                  {t("Dodaj sample do łączenia", "Add samples to combine")}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    "Możesz wybrać od jednego do pięciu plików audio z urządzenia.",
                    "Choose one to five audio files from your device.",
                  )}
                </p>
              </div>
            )}

            {combineResults.length > 0 ? (
              <section aria-labelledby="combine-results-title">
                <h3
                  id="combine-results-title"
                  className="mb-4 font-display text-base font-semibold"
                >
                  {t("Wygenerowane warianty", "Generated Versions")}
                </h3>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  {combineResults.map((sample) => (
                    <SampleCard
                      key={sample.sampleId}
                      sample={sample}
                      playing={playingId === sample.sampleId}
                      progress={playingId === sample.sampleId ? progress : null}
                      onPlay={() => void handlePlay(sample.sampleId)}
                      onDownload={() => handleDownload(sample.sampleId)}
                      onSave={() => void saveSample(sample.sampleId, "Combine")}
                      saved={savedSampleIds.has(sample.sampleId)}
                      saving={savingSampleIds.has(sample.sampleId)}
                    />
                  ))}
                </div>
                <p className="mt-3 text-sm text-muted-foreground">
                  {t(
                    "Zapisz wybrane wersje osobno, aby dodać je do biblioteki.",
                    "Save individual versions to add them to your library.",
                  )}
                </p>
              </section>
            ) : null}
          </TabsContent>

          <TabsContent value="storage">
            <input
              ref={libraryFileInputRef}
              type="file"
              accept="audio/*,.wav,.mp3,.ogg,.flac,.aiff,.m4a,.aac"
              multiple
              className="sr-only"
              onChange={(event) => void importLibrarySamples(event)}
              aria-label={t(
                "Wybierz pliki audio do biblioteki",
                "Choose audio files for your library",
              )}
            />
            <SectionHead
              title={t("Zapisane próbki", "Saved Samples")}
              copy={t(
                "Próbki pozostają tu między generacjami. Filtruj je według folderu lub sortuj po dacie i nazwie. Wgrywaj pliki do 100 MB i 5 minut.",
                "Samples stay here between generations. Filter by folder or sort by date and name. Upload files up to 100 MB and 5 minutes long.",
              )}
              t={t}
              action={
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => libraryFileInputRef.current?.click()}
                    disabled={libraryUploadBusy || storageLoading}
                    className="shrink-0"
                  >
                    {libraryUploadBusy ? <LoaderCircle className="animate-spin" /> : <Upload />}
                    {libraryUploadBusy
                      ? t("Importowanie…", "Importing…")
                      : t("Dodaj własne sample", "Upload Samples")}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => void removeAllFromStorage()}
                    disabled={storedSamples.length === 0 || deletingAllSamples || storageLoading}
                    className="shrink-0"
                  >
                    {deletingAllSamples ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
                    {t("Usuń wszystko", "Delete All")}
                  </Button>
                </div>
              }
            />
            {storageLoading ? (
              <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                {t("Wczytywanie biblioteki…", "Loading library…")}
              </div>
            ) : storedSamples.length > 0 ? (
              <>
                <div className="mb-4 grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor="storage-folder"
                      className="mb-1 block text-sm text-muted-foreground"
                    >
                      {t("Folder", "Folder")}
                    </label>
                    <select
                      id="storage-folder"
                      value={storageFolder}
                      onChange={(event) =>
                        setStorageFolder(event.target.value as SampleFolder | "all")
                      }
                      className="h-11 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                    >
                      <option value="all">
                        {t("Wszystkie", "All")} ({storedSamples.length})
                      </option>
                      {SAMPLE_FOLDERS.filter((folder) =>
                        storedSamples.some(
                          (sample) =>
                            getSampleFolder(sample.category ?? "", sample.title) === folder,
                        ),
                      ).map((folder) => {
                        const count = storedSamples.filter(
                          (sample) =>
                            getSampleFolder(sample.category ?? "", sample.title) === folder,
                        ).length;
                        return (
                          <option key={folder} value={folder}>
                            {translateFolderLabel(SAMPLE_FOLDER_LABELS[folder], t)} ({count})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="storage-sort"
                      className="mb-1 block text-sm text-muted-foreground"
                    >
                      {t("Sortuj", "Sort")}
                    </label>
                    <select
                      id="storage-sort"
                      value={storageSort}
                      onChange={(event) =>
                        setStorageSort(event.target.value as "newest" | "oldest" | "name")
                      }
                      className="h-11 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                    >
                      <option value="newest">{t("Najnowsze", "Newest")}</option>
                      <option value="oldest">{t("Najstarsze", "Oldest")}</option>
                      <option value="name">{t("Nazwa A–Z", "Name A–Z")}</option>
                    </select>
                  </div>
                </div>
                {visibleStoredSamples.length > 0 ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {visibleStoredSamples.map((sample) => (
                      <SampleCard
                        key={sample.storageId}
                        sample={sample}
                        playing={playingId === sample.storageId}
                        progress={playingId === sample.storageId ? progress : null}
                        onPlay={() => void handlePlay(sample.storageId)}
                        onDownload={() => handleDownload(sample.storageId)}
                        onMidiPlay={() => void handleMidiPreview(sample.storageId)}
                        onMidiChange={(midi) => void handleMidiChange(sample.storageId, midi, true)}
                        midiPlaying={playingId === `midi-preview:${sample.storageId}`}
                        midiPreviewBusy={midiPreviewBusyId === sample.storageId}
                        midiProgress={
                          playingId === `midi-preview:${sample.storageId}` ? progress : null
                        }
                        onMidiDownload={() => {
                          if (!sample.midi) {
                            toast.error(
                              t(
                                "Nie znaleziono danych MIDI dla tego klipu.",
                                "MIDI data for this clip could not be found.",
                              ),
                            );
                            return;
                          }
                          downloadMidiClip(
                            sample.midi,
                            sample.title.toLowerCase().replaceAll(" ", "-") + ".mid",
                          );
                          toast.success(t("Pobrano plik MIDI.", "MIDI file downloaded."));
                        }}
                        onRemove={() => void removeFromStorage(sample.storageId)}
                        onEdit={() => openSampleEditor(sample)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground">
                    {t("Ten folder jest pusty.", "This folder is empty.")}
                  </p>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-card px-5 py-10 text-center">
                <HardDrive className="mx-auto size-6 text-muted-foreground" />
                <h3 className="mt-3 font-display text-base font-semibold">
                  {t("Biblioteka jest jeszcze pusta", "Your library is empty")}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    "Użyj przycisku „Zapisz” przy próbce, aby dodać ją do biblioteki.",
                    "Use the “Save” button on a sample to add it to your library.",
                  )}
                </p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
      {editingSample ? (
        <SampleEditor
          open
          sample={editingSample.sample}
          title={translateStoredSampleTitle(editingSample.title, t)}
          onClose={() => setEditingSample(null)}
          onSave={saveEditedSample}
        />
      ) : null}
      <Toaster
        theme="dark"
        position="bottom-center"
        toastOptions={{
          className: "font-sans",
          style: {
            background: "#161412",
            border: "1px solid #2c2924",
            color: "#f1ece4",
          },
        }}
      />
    </div>
  );
}

function SectionHead({
  title,
  copy,
  onRefresh,
  action,
  t,
}: {
  title: string;
  copy: string;
  onRefresh?: () => void;
  action?: ReactNode;
  t: (polish: string, english: string) => string;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-xl">
        <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{copy}</p>
      </div>
      {action}
      {onRefresh ? (
        <Button type="button" variant="outline" onClick={onRefresh} className="shrink-0">
          <RefreshCw />
          {t("Nowy zestaw", "New Set")}
        </Button>
      ) : null}
    </div>
  );
}

function sampleCountNoun(count: number): string {
  if (count === 1) return "próbkę";
  const lastDigit = count % 10;
  const lastTwoDigits = count % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && (lastTwoDigits < 12 || lastTwoDigits > 14)) {
    return "próbki";
  }
  return "próbek";
}

function localizeStoredCombineTitle(
  title: string,
  t: (polish: string, english: string) => string,
): string {
  const translations: Record<string, [string, string]> = {
    "Combine · Warstwy": ["Łączenie · Warstwy", "Combine · Layers"],
    "Combine · Chopy": ["Łączenie · Cięcia rytmiczne", "Combine · Rhythmic Chops"],
    "Combine · Reverse": ["Łączenie · Odwrócona tekstura", "Combine · Reversed Texture"],
    "Łączenie · Warstwy": ["Łączenie · Warstwy", "Combine · Layers"],
    "Łączenie · Cięcia rytmiczne": ["Łączenie · Cięcia rytmiczne", "Combine · Rhythmic Chops"],
    "Łączenie · Odwrócona tekstura": [
      "Łączenie · Odwrócona tekstura",
      "Combine · Reversed Texture",
    ],
  };
  const localized = translations[title];
  return localized ? t(localized[0], localized[1]) : title;
}

function translateStoredSampleTitle(
  title: string,
  t: (polish: string, english: string) => string,
): string {
  if (title === "Nagranie syntezatora") return t(title, "Synth Recording");
  if (title === "Klip MIDI") return t(title, "MIDI Clip");
  return localizeStoredCombineTitle(title, t);
}

function localizeStoredCombineFilename(filename: string): string {
  const translations: Record<string, string> = {
    "kiln-combine-warstwy.wav": "kiln-laczenie-warstwy.wav",
    "kiln-combine-chopy.wav": "kiln-laczenie-ciecia-rytmiczne.wav",
    "kiln-combine-reverse.wav": "kiln-laczenie-odwrocona-tekstura.wav",
  };
  return translations[filename] ?? filename;
}

function translateFolderLabel(
  label: string,
  t: (polish: string, english: string) => string,
): string {
  return t(label, label === "Łączenie" ? "Combine" : label === "Inne" ? "Other" : label);
}

function translateInstrumentGroup(
  group: string,
  t: (polish: string, english: string) => string,
): string {
  const translations: Record<string, string> = {
    "Syntezator KILN": "KILN Synth",
    "Piano i klawisze": "Piano & Keys",
    "Strunowe i szarpane": "Strings & Plucked",
    "Dęte i stroikowe": "Wind & Reeds",
    "Dzwonki i perkusyjne": "Bells & Percussion",
    Syntezatory: "Synthesizers",
  };
  return t(group, translations[group] ?? group);
}

function translateInstrumentLabel(
  label: string,
  t: (polish: string, english: string) => string,
): string {
  const translations: Record<string, string> = {
    "Syntezator KILN": "KILN Synth",
    "Gitara nylonowa": "Nylon Guitar",
    "Skrzypce tremolo": "Tremolo Violin",
    Cymbałki: "Dulcimer",
    Harfa: "Harp",
    Akordeon: "Accordion",
    "Trąbka taśmowa": "Tape Trumpet",
    Ksylofon: "Xylophone",
  };
  return t(label, translations[label] ?? label);
}

function translateStyleLabel(
  label: string,
  t: (polish: string, english: string) => string,
): string {
  return label === "Melodia" ? t(label, "Melody") : label;
}

function BarLengthControl({
  value,
  onChange,
  t,
}: {
  value: number;
  onChange: (next: number) => void;
  t: (polish: string, english: string) => string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <label htmlFor="loop-bars" className="text-sm text-muted-foreground">
          {t("Długość klipu MIDI", "MIDI clip length")}
        </label>
        <span className="font-mono text-sm tabular-nums text-foreground">
          {value} {t(value === 1 ? "takt" : "taktów", value === 1 ? "bar" : "bars")}
        </span>
      </div>
      <input
        id="loop-bars"
        type="range"
        min={4}
        max={16}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className={cn("w-full")}
        aria-valuemin={4}
        aria-valuemax={16}
        aria-valuenow={value}
        aria-label={t("Długość klipu MIDI w taktach", "MIDI clip length in bars")}
      />
      <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
        <span>4</span>
        <span>8</span>
        <span>12</span>
        <span>16</span>
      </div>
    </div>
  );
}

function LoopPitchControl({
  bpm,
  onBpmChange,
  randomTempo,
  onRandomTempoChange,
  keyName,
  onKeyChange,
  mode,
  onModeChange,
  instrument,
  onInstrumentChange,
  librarySamples,
  libraryLoading,
  style,
  onStyleChange,
  t,
}: {
  bpm: number;
  onBpmChange: (next: number) => void;
  randomTempo: boolean;
  onRandomTempoChange: (next: boolean) => void;
  keyName: LoopKeySelection;
  onKeyChange: (next: LoopKeySelection) => void;
  mode: LoopModeSelection;
  onModeChange: (next: LoopModeSelection) => void;
  instrument: LoopInstrumentSelection;
  onInstrumentChange: (next: LoopInstrumentSelection) => void;
  librarySamples: StoredSample[];
  libraryLoading: boolean;
  style: LoopStyleSelection;
  onStyleChange: (next: LoopStyleSelection) => void;
  t: (polish: string, english: string) => string;
}) {
  const [instrumentPickerOpen, setInstrumentPickerOpen] = useState(false);
  const currentInstrumentLabel =
    instrument === "random"
      ? t("Losowo", "Random")
      : instrument.startsWith("library:")
        ? (librarySamples.find((sample) => `library:${sample.storageId}` === instrument)?.title ??
          t("Brak próbki w bibliotece", "Library sample unavailable"))
        : translateInstrumentLabel(getLoopInstrumentLabel(instrument), t);

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <label htmlFor="loop-bpm" className="text-sm text-muted-foreground">
          {t("Tempo", "Tempo")}
        </label>
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={randomTempo}
              onChange={(event) => onRandomTempoChange(event.target.checked)}
              aria-label={t("Losowe tempo MIDI", "Random MIDI tempo")}
              className="size-4 accent-primary"
            />
            {t("Losowe", "Random")}
          </label>
          <span className="font-mono text-sm tabular-nums text-foreground">
            {randomTempo ? t("55–200 BPM", "55–200 BPM") : `${bpm} BPM`}
          </span>
        </div>
      </div>
      <input
        id="loop-bpm"
        type="range"
        min={60}
        max={180}
        step={1}
        value={bpm}
        disabled={randomTempo}
        onChange={(event) => onBpmChange(Number(event.target.value))}
        className="w-full disabled:cursor-not-allowed disabled:opacity-40"
        aria-valuemin={60}
        aria-valuemax={180}
        aria-valuenow={bpm}
        aria-label={t("Tempo MIDI w BPM", "MIDI tempo in BPM")}
      />
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="loop-key" className="mb-1 block text-sm text-muted-foreground">
            {t("Tonacja", "Key")}
          </label>
          <select
            id="loop-key"
            value={keyName}
            onChange={(event) => onKeyChange(event.target.value as LoopKeySelection)}
            className="h-11 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            aria-label={t("Dźwięk podstawowy tonacji", "Key root note")}
          >
            <option value="random">{t("Losowo", "Random")}</option>
            {NOTE_NAMES.map((note) => (
              <option key={note} value={note}>
                {note}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="loop-mode" className="mb-1 block text-sm text-muted-foreground">
            {t("Tryb", "Mode")}
          </label>
          <select
            id="loop-mode"
            value={mode}
            onChange={(event) => onModeChange(event.target.value as LoopModeSelection)}
            className="h-11 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            aria-label={t("Tryb tonacji", "Scale mode")}
          >
            <option value="random">{t("Losowo", "Random")}</option>
            <option value="Minor">Minor</option>
            <option value="Major">Major</option>
          </select>
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <span className="mb-1 block text-sm text-muted-foreground">
            {t("Instrument MIDI", "MIDI instrument")}
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => setInstrumentPickerOpen(true)}
            className="h-11 w-full justify-between gap-2 px-3 text-left font-normal"
            aria-label={t(
              `Wybierz instrument MIDI. Aktualnie: ${currentInstrumentLabel}`,
              `Choose MIDI instrument. Current: ${currentInstrumentLabel}`,
            )}
          >
            <span className="truncate">{currentInstrumentLabel}</span>
            <Waves className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        </div>
      </div>
      <div className="mt-3 min-w-0">
        <label htmlFor="loop-style" className="mb-1 block text-sm text-muted-foreground">
          {t("Styl melodii", "Melody style")}
        </label>
        <select
          id="loop-style"
          value={style}
          onChange={(event) => onStyleChange(event.target.value as LoopStyleSelection)}
          className="h-11 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          aria-label={t("Styl generowanej melodii", "Generated melody style")}
        >
          <option value="random">{t("Losowy", "Random")}</option>
          {LOOP_STYLES.map((styleName) => (
            <option key={styleName} value={styleName}>
              {translateStyleLabel(LOOP_STYLE_LABELS[styleName], t)}
            </option>
          ))}
        </select>
      </div>
      <MidiInstrumentPicker
        open={instrumentPickerOpen}
        onOpenChange={setInstrumentPickerOpen}
        value={instrument}
        onSelect={onInstrumentChange}
        librarySamples={librarySamples}
        libraryLoading={libraryLoading}
        t={t}
      />
    </div>
  );
}

type InstrumentChoice = {
  id: LoopInstrumentSelection;
  label: string;
  group: string;
};

function MidiInstrumentPicker({
  open,
  onOpenChange,
  value,
  onSelect,
  librarySamples,
  libraryLoading,
  t,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: LoopInstrumentSelection;
  onSelect: (instrument: LoopInstrumentSelection) => void;
  librarySamples: StoredSample[];
  libraryLoading: boolean;
  t: (polish: string, english: string) => string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<LoopInstrumentSelection>(value);
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState<"name" | "group" | "newest">("name");
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<{ buffer: AudioBuffer; peaks: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const loadId = useRef(0);

  const choices = useMemo<InstrumentChoice[]>(
    () => [
      { id: "random", label: t("Losowo", "Random"), group: t("Losowo", "Random") },
      ...MIDI_SELECTABLE_INSTRUMENTS.map((item) => ({
        id: item.id,
        label: translateInstrumentLabel(item.label, t),
        group: translateInstrumentGroup(item.group, t),
      })),
      ...librarySamples.map((sample) => ({
        id: `library:${sample.storageId}` as `library:${string}`,
        label: sample.title,
        group: t("Moja biblioteka", "My library"),
      })),
    ],
    [librarySamples, t],
  );
  const groups = useMemo(
    () => [...new Set(choices.filter((item) => item.id !== "random").map((item) => item.group))],
    [choices],
  );
  const filteredChoices = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return choices
      .filter((item) => {
        if (groupFilter !== "all" && item.group !== groupFilter) return false;
        return (
          !needle ||
          item.label.toLocaleLowerCase().includes(needle) ||
          item.group.toLocaleLowerCase().includes(needle)
        );
      })
      .sort((a, b) => {
        if (a.id === "random" || b.id === "random") return a.id === "random" ? -1 : 1;
        if (sortOrder === "newest") {
          const aIsLibrary = a.id.startsWith("library:");
          const bIsLibrary = b.id.startsWith("library:");
          if (aIsLibrary !== bIsLibrary) return aIsLibrary ? -1 : 1;
          if (aIsLibrary && bIsLibrary) {
            const aSample = librarySamples.find((sample) => `library:${sample.storageId}` === a.id);
            const bSample = librarySamples.find((sample) => `library:${sample.storageId}` === b.id);
            return (bSample?.createdAt ?? 0) - (aSample?.createdAt ?? 0);
          }
        }
        if (sortOrder === "group" && a.group !== b.group) return a.group.localeCompare(b.group);
        return a.label.localeCompare(b.label);
      });
  }, [choices, groupFilter, librarySamples, query, sortOrder]);
  const selectedChoice = choices.find((item) => item.id === selected);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setSelected(value);
      setQuery("");
      setGroupFilter("all");
      setSortOrder("name");
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, value]);

  useEffect(() => {
    if (!open || selected === "random") {
      setPreview(null);
      setError(null);
      setLoading(false);
      return;
    }
    let active = true;
    const requestId = ++loadId.current;
    setLoading(true);
    setPreview(null);
    setError(null);
    void (async () => {
      try {
        let buffer: AudioBuffer;
        if (selected === "synth") {
          const rendered = await renderMidiPreview(
            {
              bpm: 120,
              bars: 1,
              swing: 0,
              instrument: "synth",
              notes: [
                {
                  step: 0,
                  durationSteps: 8,
                  pitch: 60,
                  velocity: 100,
                  track: "melody",
                  voice: "lead",
                },
              ],
            },
            "synth",
          );
          buffer = rendered.buffer;
        } else {
          const sample = await loadLoopInstrument(selected);
          if (!sample)
            throw new Error(t("Nie udało się wczytać dźwięku.", "Could not load this sound."));
          buffer = sample.buffer;
        }
        if (!active || requestId !== loadId.current) return;
        setPreview({ buffer, peaks: extractPeaks(buffer, 128) });
      } catch (reason) {
        if (!active || requestId !== loadId.current) return;
        setError(
          reason instanceof Error
            ? reason.message
            : t(
                "Nie udało się wczytać podglądu instrumentu.",
                "Could not load the instrument preview.",
              ),
        );
      } finally {
        if (active && requestId === loadId.current) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, selected, t]);

  const close = () => {
    if (playing) {
      stopPlayback();
      setPlaying(false);
    }
    onOpenChange(false);
  };

  const audition = async () => {
    if (!preview) return;
    if (playing) {
      stopPlayback();
      setPlaying(false);
      return;
    }
    try {
      await resumeAudio();
      const playback = await playBuffer(preview.buffer);
      setPlaying(true);
      void playback.ended.then(() => setPlaying(false));
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("Nie udało się odtworzyć podglądu.", "Could not play the preview."),
      );
    }
  };

  const apply = () => {
    onSelect(selected);
    close();
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
      aria-labelledby="midi-instrument-picker-title"
      className="m-auto flex h-[min(88dvh,760px)] w-[min(960px,calc(100%-1rem))] max-w-none flex-col overflow-hidden rounded-xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/75"
      style={{ display: open ? "flex" : "none" }}
    >
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("Generowanie MIDI", "MIDI generation")}
          </p>
          <h2 id="midi-instrument-picker-title" className="mt-1 font-display text-xl font-semibold">
            {t("Wybierz instrument", "Choose an instrument")}
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={close}
          aria-label={t("Zamknij wybór instrumentu", "Close instrument picker")}
        >
          <X />
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.85fr)]">
        <section className="flex min-h-0 flex-col border-b border-border lg:border-r lg:border-b-0">
          <div className="grid shrink-0 gap-2 border-b border-border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(130px,0.55fr)_minmax(130px,0.5fr)] sm:p-4">
            <label className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Szukaj instrumentu…", "Search instruments…")}
                aria-label={t("Szukaj instrumentu", "Search instruments")}
                className="h-10 w-full rounded-md border border-border bg-background pr-3 pl-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
              />
            </label>
            <select
              value={groupFilter}
              onChange={(event) => setGroupFilter(event.target.value)}
              aria-label={t("Filtruj grupę instrumentów", "Filter instrument group")}
              className="h-10 min-w-0 rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            >
              <option value="all">{t("Wszystkie grupy", "All groups")}</option>
              {groups.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
            <select
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)}
              aria-label={t("Sortuj instrumenty", "Sort instruments")}
              className="h-10 min-w-0 rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            >
              <option value="name">{t("Nazwa A–Z", "Name A–Z")}</option>
              <option value="group">{t("Grupa", "Group")}</option>
              <option value="newest">{t("Najnowsze najpierw", "Newest first")}</option>
            </select>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2 sm:p-3">
            {libraryLoading && (
              <p className="px-2 py-2 text-xs text-muted-foreground">
                {t("Wczytywanie próbek z biblioteki…", "Loading library samples…")}
              </p>
            )}
            {filteredChoices.length ? (
              filteredChoices.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => {
                    if (playing) {
                      stopPlayback();
                      setPlaying(false);
                    }
                    setSelected(choice.id);
                  }}
                  aria-pressed={selected === choice.id}
                  className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                    selected === choice.id
                      ? "border-primary bg-primary/10"
                      : "border-transparent hover:border-border hover:bg-muted/50"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{choice.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {choice.group}
                    </span>
                  </span>
                  {selected === choice.id && <Waves className="size-4 shrink-0 text-primary" />}
                </button>
              ))
            ) : (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                {t("Nie znaleziono instrumentów.", "No instruments found.")}
              </p>
            )}
          </div>
        </section>

        <section className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {selectedChoice?.group ?? t("Instrument", "Instrument")}
            </p>
            <h3 className="mt-1 truncate font-display text-lg font-semibold">
              {selectedChoice?.label ?? t("Wybierz dźwięk", "Choose a sound")}
            </h3>
          </div>
          {selected === "random" ? (
            <div className="flex min-h-32 flex-1 items-center justify-center rounded-lg border border-dashed border-border bg-card p-5 text-center text-sm text-muted-foreground">
              {t(
                "Przy każdym generowaniu zostanie wylosowany nowy instrument.",
                "A new instrument will be selected randomly each time you generate a loop.",
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">
                  {t("Waveform dźwięku", "Sound waveform")}
                </span>
                {preview && (
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {preview.buffer.duration.toFixed(2)} s
                  </span>
                )}
              </div>
              <Waveform peaks={preview?.peaks ?? []} generating={loading} className="h-24" />
              {loading && (
                <p className="text-xs text-muted-foreground">
                  {t("Wczytywanie podglądu…", "Loading preview…")}
                </p>
              )}
              {error && (
                <p role="alert" className="break-words text-xs text-destructive">
                  {error}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={!preview || loading}
                onClick={() => void audition()}
              >
                {playing ? <X /> : <Play />}
                {playing
                  ? t("Zatrzymaj odsłuch", "Stop preview")
                  : t("Odsłuchaj dźwięk", "Audition sound")}
              </Button>
            </div>
          )}
          <div className="mt-auto flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={close}>
              {t("Anuluj", "Cancel")}
            </Button>
            <Button type="button" onClick={apply}>
              {t("Wybierz instrument", "Use instrument")}
            </Button>
          </div>
        </section>
      </div>
    </dialog>
  );
}
