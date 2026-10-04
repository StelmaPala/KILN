import {
  Check,
  CopyPlus as CopyPlusIcon,
  Download,
  LoaderCircle,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Waveform } from "@/components/waveform";
import type { MidiClip, MidiClipNote } from "@/lib/audio/midi-file";
import type { MidiEditorTransport } from "@/components/piano-roll-types";
import { MidiPreview } from "@/components/midi-preview";
import { useI18n } from "@/lib/i18n";

export type SampleCardModel = {
  id: string;
  title: string;
  subtitle?: string;
  bpm?: number;
  scale?: string;
  bars?: number;
  category?: string;
  peaks: number[];
  duration: number;
  generating: boolean;
  midi?: MidiClip;
};

type SampleCardProps = {
  sample: SampleCardModel;
  playing: boolean;
  progress: number | null;
  onPlay: () => void;
  onDownload: () => void;
  onGenerate?: () => void;
  onAddToBeatmaker?: () => void;
  onSave?: () => void;
  saved?: boolean;
  saving?: boolean;
  onRemove?: () => void;
  onEdit?: () => void;
  onMidiPlay?: () => void;
  midiTransport?: MidiEditorTransport;
  onMidiAudition?: (note: MidiClipNote) => void;
  midiPlaying?: boolean;
  midiPreviewBusy?: boolean;
  midiProgress?: number | null;
  onMidiDownload?: () => void;
  onMidiChange?: (midi: MidiClip) => void;
  onMidiChooseInstrument?: () => void;
  midiInstrumentLabel?: string;
  onMidiVariation?: () => void;
  onMidiNewRhythm?: () => void;
  onMidiNewMelody?: () => void;
  midiOnly?: boolean;
};

export function SampleCard({
  sample,
  playing,
  progress,
  onPlay,
  onDownload,
  onGenerate,
  onAddToBeatmaker,
  onSave,
  saved = false,
  saving = false,
  onRemove,
  onEdit,
  onMidiPlay,
  midiTransport,
  onMidiAudition,
  midiPlaying = false,
  midiPreviewBusy = false,
  midiProgress = null,
  onMidiDownload,
  onMidiChange,
  onMidiChooseInstrument,
  midiInstrumentLabel,
  onMidiVariation,
  onMidiNewRhythm,
  onMidiNewMelody,
  midiOnly = false,
}: SampleCardProps) {
  const { t } = useI18n();
  const ready = sample.peaks.length > 0 && !sample.generating;
  const midiReady = midiOnly
    ? Boolean(sample.midi && !sample.generating)
    : ready && Boolean(sample.midi);
  const loopMeta = sample.bpm != null && sample.scale;
  const category = sample.category ? translateCategory(sample.category, t) : undefined;
  const title = translateTitle(sample.title, t);

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold tracking-tight text-foreground">
            {title}
          </h3>
          {sample.category ? (
            <p className="font-mono text-xs text-muted-foreground">{category}</p>
          ) : null}
          {sample.subtitle && !loopMeta ? (
            <p className="font-mono text-xs tabular-nums text-muted-foreground">
              {translateSubtitle(sample.subtitle, t)}
            </p>
          ) : null}
        </div>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {midiOnly
            ? sample.generating
              ? "…"
              : "MIDI"
            : ready
              ? `${sample.duration.toFixed(2)}s`
              : sample.generating
                ? "…"
                : "—"}
        </span>
      </div>

      {loopMeta ? (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="solid" className="h-7 px-3 text-[13px]">
            {sample.midi?.bpm ?? sample.bpm} BPM
          </Badge>
          <Badge variant="outline" className="h-7 px-3 text-[13px] text-foreground">
            {sample.scale}
          </Badge>
          {sample.bars != null ? (
            <Badge variant="outline" className="h-7 px-3 text-[13px] text-foreground">
              {sample.bars} {t(barsWord(sample.bars), sample.bars === 1 ? "bar" : "bars")}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {!midiOnly && (
        <Waveform
          peaks={sample.peaks}
          progress={playing ? progress : null}
          generating={sample.generating}
        />
      )}

      {sample.midi && onMidiPlay && onMidiDownload && onMidiChange && midiReady && (
        <MidiPreview
          midi={sample.midi}
          playing={midiPlaying}
          busy={midiPreviewBusy}
          progress={midiProgress}
          onPlay={onMidiPlay}
          transport={midiTransport}
          onAudition={onMidiAudition}
          onGenerate={onGenerate}
          onAddToBeatmaker={onAddToBeatmaker}
          onDownload={onMidiDownload}
          onChange={onMidiChange}
          onChooseInstrument={onMidiChooseInstrument}
          instrumentLabel={midiInstrumentLabel}
          onVariation={onMidiVariation}
          onNewRhythm={onMidiNewRhythm}
          onNewMelody={onMidiNewMelody}
          onSave={onSave}
          saved={saved}
          saving={saving}
        />
      )}

      {onAddToBeatmaker && (
        <Button
          variant="outline"
          onClick={onAddToBeatmaker}
          disabled={sample.generating || !(ready || midiReady)}
          aria-label={`Add to Beatmaker: ${title}`}
        >
          <CopyPlusIcon /> Add to Beatmaker
        </Button>
      )}
      <div className="grid grid-cols-2 gap-2">
        {midiOnly ? (
          <>
            {onGenerate ? (
              <Button
                type="button"
                variant="outline"
                onClick={onGenerate}
                disabled={sample.generating || saving}
                className={`${onSave ? "" : "col-span-2"} min-w-0 px-2 text-xs sm:px-4 sm:text-sm`}
                aria-label={t("Generuj MIDI ponownie", "Regenerate MIDI")}
              >
                {sample.generating ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
                {sample.generating
                  ? t("Tworzenie MIDI", "Generating MIDI")
                  : t("Generuj MIDI", "Generate MIDI")}
              </Button>
            ) : null}
            {onSave ? (
              <Button
                type="button"
                variant={saved ? "secondary" : "outline"}
                onClick={onSave}
                disabled={!midiReady || sample.generating || saving || saved}
                className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
                aria-label={
                  saved
                    ? t(`Zapisano ${title}`, `${title} saved`)
                    : t(`Zapisz ${title} w bibliotece`, `Save ${title} to library`)
                }
              >
                {saving ? <LoaderCircle className="animate-spin" /> : saved ? <Check /> : <Save />}
                {saving
                  ? t("Zapisuję…", "Saving…")
                  : saved
                    ? t("Zapisano", "Saved")
                    : t("Zapisz MIDI", "Save MIDI")}
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <Button
              type="button"
              variant={playing ? "default" : "secondary"}
              onClick={onPlay}
              disabled={!ready}
              className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
              aria-label={playing ? t("Zatrzymaj", "Stop") : t("Odtwórz", "Play")}
            >
              {playing ? <Square /> : <Play />}
              {playing ? t("Zatrzymaj", "Stop") : t("Odtwórz", "Play")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={onDownload}
              disabled={!ready}
              className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
              aria-label={t("Pobierz plik WAV", "Download WAV file")}
            >
              <Download />
              {t("Pobierz WAV", "Download WAV")}
            </Button>
            {onGenerate ? (
              <Button
                type="button"
                variant="outline"
                onClick={onGenerate}
                disabled={sample.generating || saving}
                className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
                aria-label={t("Generuj ponownie", "Regenerate")}
              >
                {sample.generating ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
                {sample.generating ? t("Palenie", "Rendering") : t("Generuj", "Generate")}
              </Button>
            ) : null}
            {onSave ? (
              <Button
                type="button"
                variant={saved ? "secondary" : "outline"}
                onClick={onSave}
                disabled={!ready || saving || saved}
                className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
                aria-label={
                  saved
                    ? t(`Zapisano ${title}`, `${title} saved`)
                    : t(`Zapisz ${title} w bibliotece`, `Save ${title} to library`)
                }
              >
                {saving ? <LoaderCircle className="animate-spin" /> : saved ? <Check /> : <Save />}
                {saving
                  ? t("Zapisuję…", "Saving…")
                  : saved
                    ? t("Zapisano", "Saved")
                    : t("Zapisz", "Save")}
              </Button>
            ) : null}
            {onRemove ? (
              <Button
                type="button"
                variant="outline"
                onClick={onRemove}
                className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
                aria-label={t(`Usuń próbkę ${title} z biblioteki`, `Remove ${title} from library`)}
              >
                <Trash2 />
                {t("Usuń", "Remove")}
              </Button>
            ) : null}
            {onEdit ? (
              <Button
                type="button"
                variant="outline"
                onClick={onEdit}
                disabled={!ready}
                className="min-w-0 px-2 text-xs sm:px-4 sm:text-sm"
                aria-label={t(`Edytuj próbkę ${title}`, `Edit ${title}`)}
              >
                <Pencil />
                {t("Edytuj", "Edit")}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}

function barsWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) return "takt";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "takty";
  return "taktów";
}

function translateCategory(
  category: string,
  t: (polish: string, english: string) => string,
): string {
  const [prefix, detail] = category.split(" · ", 2);
  const localizedPrefix =
    prefix === "Perkusja"
      ? t(prefix, "Drums")
      : prefix === "Łączenie"
        ? t(prefix, "Combine")
        : prefix;
  if (!detail) return localizedPrefix;
  const localizedDetail =
    detail === "losowy instrument"
      ? t(detail, "random instrument")
      : translateInstrument(detail, t);
  return `${localizedPrefix} · ${localizedDetail}`;
}

function translateTitle(title: string, t: (polish: string, english: string) => string): string {
  if (title === "Klip MIDI") return t(title, "MIDI Clip");
  if (title === "Nagranie syntezatora") return t(title, "Synth Recording");
  if (title === "Podgląd MIDI") return t(title, "MIDI Preview");
  const [style, instrument] = title.split(" · ", 2);
  if (style === "Melodia" && instrument) {
    return `${t(style, "Melody")} · ${translateInstrument(instrument, t)}`;
  }
  return title;
}

function translateSubtitle(
  subtitle: string,
  t: (polish: string, english: string) => string,
): string {
  if (subtitle === "Własne nagranie z KILN Synthesizer") {
    return t(subtitle, "A recording made with KILN Synthesizer");
  }
  return subtitle;
}

function translateInstrument(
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
