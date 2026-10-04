import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import {
  Check,
  Download,
  Eraser,
  LoaderCircle,
  MousePointer2,
  Music2,
  Paintbrush,
  Pause,
  Pencil,
  Play,
  Redo2,
  Repeat2,
  Save,
  Scissors,
  Sparkles,
  Square,
  Undo2,
  Upload,
  VolumeX,
  Waves,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import type { MidiClip, MidiClipNote, MidiTrackName } from "@/lib/audio/midi-file";
import {
  CHORD_SHAPES,
  EDITOR_SCALES,
  SNAP_OPTIONS,
  createNoteId,
  scalePitches,
  transformNotes,
} from "@/lib/audio/midi-editing";
import { parseMidiClip } from "@/lib/audio/midi-import";
import { PianoRollCanvas } from "./piano-roll-canvas";
import type { MidiEditorTransport, PianoTool } from "./piano-roll-types";

export type MidiPreviewProps = {
  midi: MidiClip;
  playing: boolean;
  progress: number | null;
  busy: boolean;
  onPlay: () => void;
  onDownload: () => void;
  onChange: (midi: MidiClip) => void;
  onChooseInstrument?: () => void;
  instrumentLabel?: string;
  onVariation?: () => void;
  onNewRhythm?: () => void;
  onNewMelody?: () => void;
  onSave?: () => void;
  saved?: boolean;
  saving?: boolean;
  transport?: MidiEditorTransport;
  onGenerate?: () => void;
  onAddToBeatmaker?: () => void;
  onAudition?: (note: MidiClipNote) => void;
};
const inputClass =
  "h-11 min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const MemoCanvas = memo(PianoRollCanvas);
// Reductions avoid argument-count limits on large imported clips.
const minimum = (notes: MidiClipNote[], get: (note: MidiClipNote) => number) =>
  notes.reduce((value, note) => Math.min(value, get(note)), Infinity);
const maximum = (notes: MidiClipNote[], get: (note: MidiClipNote) => number) =>
  notes.reduce((value, note) => Math.max(value, get(note)), -Infinity);
const tools: { tool: PianoTool; name: string; key: string; icon: typeof Pencil }[] = [
  { tool: "draw", name: "Draw", key: "P", icon: Pencil },
  { tool: "select", name: "Select", key: "S", icon: MousePointer2 },
  { tool: "delete", name: "Delete", key: "E", icon: Eraser },
  { tool: "slice", name: "Slice", key: "C", icon: Scissors },
  { tool: "mute", name: "Mute", key: "M", icon: VolumeX },
  { tool: "paint", name: "Paint", key: "B", icon: Paintbrush },
];
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      <span>{label}</span>
      {children}
    </label>
  );
}
function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(String(Number(value.toFixed(4))));
  useEffect(() => setDraft(String(Number(value.toFixed(4)))), [value]);
  const commit = () => {
    const number = Number(draft);
    const next =
      draft.trim() && Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : value;
    setDraft(String(Number(next.toFixed(4))));
    if (next !== value) onChange(next);
  };
  return (
    <Field label={label}>
      <input
        aria-label={label}
        className={`${inputClass} w-24 font-mono tabular-nums`}
        type="number"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
    </Field>
  );
}
export function MidiControls(props: MidiPreviewProps) {
  const { t } = useI18n();
  const { midi, transport } = props;
  const [tempo, setTempo] = useState(String(midi.bpm));
  useEffect(() => setTempo(String(midi.bpm)), [midi.bpm]);
  return (
    <div className="flex flex-wrap items-end gap-2 py-2">
      <Button
        type="button"
        className="h-11"
        variant={props.playing ? "default" : "secondary"}
        onClick={props.onPlay}
        aria-label={
          props.busy
            ? t("Anuluj przygotowanie MIDI", "Cancel MIDI preparation")
            : props.playing
              ? t("Wstrzymaj MIDI", "Pause MIDI")
              : t("Odsłuchaj MIDI", "Play MIDI")
        }
      >
        {props.busy ? (
          <LoaderCircle className="animate-spin" />
        ) : props.playing ? (
          <Pause />
        ) : (
          <Play />
        )}
        {props.busy
          ? t("Anuluj", "Cancel")
          : props.playing
            ? t("Pauza", "Pause")
            : transport?.paused
              ? t("Wznów", "Resume")
              : t("Odsłuchaj MIDI", "Play MIDI")}
      </Button>
      {transport && (
        <>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            aria-label="Stop MIDI"
            onClick={transport.onStop}
          >
            <Square />
          </Button>
          <Button
            type="button"
            variant={transport.loop ? "secondary" : "outline"}
            className="h-11"
            aria-label={t("Zapętl MIDI", "Loop MIDI")}
            aria-pressed={transport.loop}
            onClick={() => transport.onLoop(!transport.loop)}
          >
            <Repeat2 />
          </Button>
        </>
      )}
      <Field label={t("Tempo · BPM", "Tempo · BPM")}>
        <input
          aria-label={t("Tempo BPM", "Tempo in BPM")}
          className={`${inputClass} w-24 font-mono`}
          type="number"
          min={40}
          max={240}
          value={tempo}
          onChange={(e) => {
            setTempo(e.target.value);
            const bpm = Number(e.target.value);
            if (bpm >= 40 && bpm <= 240 && Number.isFinite(bpm) && Math.round(bpm) !== midi.bpm)
              props.onChange({ ...midi, bpm: Math.round(bpm) });
          }}
          onBlur={() => {
            const value = Number(tempo);
            const bpm =
              tempo.trim() && Number.isFinite(value)
                ? Math.max(40, Math.min(240, Math.round(value)))
                : midi.bpm;
            setTempo(String(bpm));
            if (bpm !== midi.bpm) props.onChange({ ...midi, bpm });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </Field>
      {props.onChooseInstrument && (
        <div className="min-w-0 flex-1 basis-40">
          <Field label={t("Instrument", "Instrument")}>
            <Button
              type="button"
              variant="outline"
              onClick={props.onChooseInstrument}
              aria-label={t("Zmień instrument tego MIDI", "Change this MIDI instrument")}
              title={props.instrumentLabel}
              className="h-11 w-full min-w-0 justify-start font-normal"
            >
              <Waves className="shrink-0" />
              <span className="truncate">
                {props.instrumentLabel ?? t("Wybierz instrument", "Choose instrument")}
              </span>
            </Button>
          </Field>
        </div>
      )}
    </div>
  );
}
export function GeneratorControls(props: MidiPreviewProps) {
  const { t } = useI18n();
  const actions = [
    [props.onGenerate, t("Generuj", "Generate"), Sparkles],
    [props.onVariation, t("Wariant", "Variation"), Sparkles],
    [props.onNewRhythm, t("Nowy rytm", "New rhythm"), Repeat2],
    [props.onNewMelody, t("Nowa melodia", "New melody"), Music2],
  ] as const;
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map(
        ([action, label, Icon]) =>
          action && (
            <Button
              key={label}
              type="button"
              variant="outline"
              className="h-11"
              onClick={action}
              disabled={props.busy}
            >
              <Icon />
              {label}
            </Button>
          ),
      )}
    </div>
  );
}

type EditorProps = MidiPreviewProps & {
  open: boolean;
  onClose: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
};
export function PianoRollEditor(props: EditorProps) {
  const { t } = useI18n();
  const { midi, onChange } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tool, setTool] = useState<PianoTool>("draw");
  const [snap, setSnap] = useState(1);
  const [zoomX, setZoomX] = useState(1);
  const [zoomY, setZoomY] = useState(1);
  const [track, setTrack] = useState<MidiTrackName>("melody");
  const [ghost, setGhost] = useState(true);
  const [highlightScale, setHighlight] = useState(true);
  const [snapScale, setSnapScale] = useState(false);
  const [fold, setFold] = useState(false);
  const [chord, setChord] = useState("Single");
  const [velocityMode, setVelocityMode] = useState<"draw" | "ramp">("draw");
  const [context, setContext] = useState<{ x: number; y: number } | null>(null);
  const [clipboard, setClipboard] = useState<MidiClipNote[]>([]);
  const [panel, setPanel] = useState(false);
  const [applyAll, setApplyAll] = useState(false);
  const [operation, setOperation] = useState("quantize");
  const [strength, setStrength] = useState(1);
  const [timing, setTiming] = useState(0.2);
  const [velocity, setVelocity] = useState(0.08);
  const [length, setLength] = useState(false);
  const [amount, setAmount] = useState(0.1);
  const [pitch, setPitch] = useState(2);
  const [octave, setOctave] = useState(0);
  const [seed, setSeed] = useState(42);
  const [direction, setDirection] = useState<"up" | "down">("up");
  const [transpose, setTranspose] = useState(12);
  const [factor, setFactor] = useState(1.5);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");
  const key = midi.key ?? midi.generation?.key ?? "C";
  const scale = midi.scale ?? midi.generation?.mode ?? "Chromatic";
  const pitches = useMemo(() => scalePitches(key, scale), [key, scale]);
  const chosen = useMemo(
    () => midi.notes.filter((n) => n.id && selected.has(n.id)),
    [midi.notes, selected],
  );
  const effective = useMemo(
    () => new Set((applyAll ? midi.notes : chosen).map((n) => n.id!).filter(Boolean)),
    [applyAll, midi.notes, chosen],
  );
  const latest = useRef(props);
  latest.current = props;
  const seekPosition = useRef(0);
  const seek = useCallback((position: number) => {
    seekPosition.current = position;
    latest.current.transport?.onSeek(position);
  }, []);
  const audition = useCallback((note: MidiClipNote) => latest.current.onAudition?.(note), []);
  const contextAt = useCallback((id: string, x: number, y: number) => {
    setSelected((ids) => (ids.has(id) ? ids : new Set([id])));
    setContext({ x, y });
  }, []);
  useEffect(() => {
    const el = dialog.current;
    if (props.open && el && !el.open) el.showModal();
    if (!props.open && el?.open) el.close();
  }, [props.open]);
  useEffect(() => {
    setSelected((ids) => {
      const available = new Set(midi.notes.map((n) => n.id));
      const next = new Set([...ids].filter((id) => available.has(id)));
      return next.size === ids.size ? ids : next;
    });
  }, [midi.notes]);
  useEffect(() => {
    if (context) menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [context]);
  const editSelected = (change: (note: MidiClipNote) => MidiClipNote) => {
    if (!chosen.length) return;
    onChange({
      ...midi,
      notes: midi.notes.map((n) => (n.id && selected.has(n.id) ? change(n) : n)),
    });
  };
  const remove = () => {
    if (chosen.length)
      onChange({ ...midi, notes: midi.notes.filter((n) => !n.id || !selected.has(n.id)) });
    setSelected(new Set());
  };
  const copy = () => {
    if (chosen.length) setClipboard(chosen.map((n) => ({ ...n })));
  };
  const paste = (source = clipboard, duplicate = false) => {
    if (!source.length) return;
    const first = minimum(source, (n) => n.step);
    const last = maximum(source, (n) => n.step + n.durationSteps);
    const rawTarget = duplicate
      ? last
      : Math.max(0, Math.min(midi.bars * 16, seekPosition.current * midi.bars * 16));
    const target =
      snap > 0
        ? (duplicate ? Math.ceil(rawTarget / snap) : Math.round(rawTarget / snap)) * snap
        : rawTarget;
    const notes = source.map((n) => ({ ...n, id: createNoteId(), step: n.step - first + target }));
    const end = maximum(notes, (n) => n.step + n.durationSteps);
    onChange({
      ...midi,
      bars: Math.max(midi.bars, Math.ceil(end / 16)),
      notes: [...midi.notes, ...notes],
    });
    setSelected(new Set(notes.map((n) => n.id)));
  };
  const transform = (op: string, options?: Parameters<typeof transformNotes>[3]) => {
    if (!effective.size) return;
    onChange(transformNotes(midi, effective, op, options));
  };
  const move = (horizontal: number, vertical: number) => {
    if (!chosen.length) return;
    const minStep = minimum(chosen, (n) => n.step),
      end = maximum(chosen, (n) => n.step + n.durationSteps);
    const dx = Math.max(-minStep, Math.min(Math.max(0, midi.bars * 16 - end), horizontal));
    const dy = Math.max(
      -minimum(chosen, (n) => n.pitch),
      Math.min(127 - maximum(chosen, (n) => n.pitch), vertical),
    );
    editSelected((n) => ({ ...n, step: n.step + dx, pitch: n.pitch + dy }));
  };
  const keyboard = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === "Escape" && context) {
      e.preventDefault();
      e.stopPropagation();
      setContext(null);
      return;
    }
    if (
      e.target instanceof HTMLElement &&
      (e.target.matches("input,select,textarea") || e.target.isContentEditable)
    )
      return;
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    if (mod) {
      const actions: Record<string, () => void> = {
        a: () => setSelected(new Set(midi.notes.map((n) => n.id!).filter(Boolean))),
        c: copy,
        v: () => paste(),
        x: () => {
          copy();
          remove();
        },
        d: () => paste(chosen, true),
        z: e.shiftKey ? props.redo : props.undo,
        y: props.redo,
      };
      if (actions[k]) {
        e.preventDefault();
        actions[k]();
      }
      return;
    }
    const shortcut = tools.find((item) => item.key.toLowerCase() === k);
    if (shortcut) {
      e.preventDefault();
      setTool(shortcut.tool);
      return;
    }
    if (k === " ") {
      e.preventDefault();
      props.onPlay();
    }
    if (k === "delete" || k === "backspace") {
      e.preventDefault();
      remove();
    }
    if (k.startsWith("arrow")) {
      e.preventDefault();
      const step = (snap || 0.25) * (e.shiftKey ? 4 : 1);
      move(
        k === "arrowleft" ? -step : k === "arrowright" ? step : 0,
        k === "arrowup" ? (e.shiftKey ? 12 : 1) : k === "arrowdown" ? (e.shiftKey ? -12 : -1) : 0,
      );
    }
  };
  const changeBars = (bars: number) => {
    setNotice("");
    if (midi.notes.some((n) => n.step + n.durationSteps > bars * 16)) {
      toast.error(
        t(
          "Ten wzór zawiera nuty poza wybraną długością. Przenieś lub usuń je przed skróceniem; nic nie zostało usunięte.",
          "Notes extend beyond this pattern length. Move or delete them before shortening; no notes were removed.",
        ),
      );
      return;
    }
    onChange({ ...midi, bars });
  };
  const importFile = async (file: File) => {
    setImporting(true);
    setNotice("");
    try {
      const imported = parseMidiClip(await file.arrayBuffer());
      // Keep the current voice, including a choice made while the file was reading.
      latest.current.onChange({
        ...imported,
        instrument: latest.current.midi.instrument ?? imported.instrument,
      });
      setSelected(new Set());
      toast.success(t("Zaimportowano MIDI", "MIDI imported"));
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : t("Nie mo?na odczyta? MIDI", "Could not read MIDI"),
      );
      toast.error(
        error instanceof Error
          ? error.message
          : t("Nie można odczytać MIDI", "Could not read MIDI"),
      );
    } finally {
      setImporting(false);
    }
  };
  const actions = [
    [t("Kopiuj", "Copy"), copy, !chosen.length],
    [
      t("Wytnij", "Cut"),
      () => {
        copy();
        remove();
      },
      !chosen.length,
    ],
    [t("Wklej przy kursorze", "Paste at cursor"), () => paste(), !clipboard.length],
    [t("Powiel", "Duplicate"), () => paste(chosen, true), !chosen.length],
    [
      t("Wycisz / włącz", "Mute / unmute"),
      () => {
        const muted = !chosen.every((n) => n.muted);
        editSelected((n) => ({ ...n, muted }));
      },
      !chosen.length,
    ],
    [t("Usuń", "Delete"), remove, !chosen.length],
  ] as const;
  return (
    <dialog
      ref={dialog}
      aria-label="Edytor MIDI"
      data-note-count={midi.notes.length}
      onClose={() => {
        setContext(null);
        props.onClose();
      }}
      onCancel={(e) => {
        if (context) {
          e.preventDefault();
          setContext(null);
        }
      }}
      onKeyDown={keyboard}
      className="m-auto max-w-none overflow-hidden rounded-xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-background/80"
      style={{ width: "min(96vw, 1440px)", maxHeight: "94dvh" }}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="font-display text-base font-semibold">
            {t("Edytor MIDI", "MIDI editor")}
          </h2>
          <p className="font-mono text-xs text-muted-foreground">
            {midi.bars} {t("taktów", "bars")} · {midi.notes.length} {t("nut", "notes")} · 4/4
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          className="size-11"
          aria-label="Zamknij edytor MIDI"
          onClick={props.onClose}
        >
          <X />
        </Button>
      </div>
      <div
        className="space-y-3 overflow-y-auto p-3 sm:p-4"
        style={{ maxHeight: "calc(94dvh - 76px)" }}
        onPointerDown={(e) => {
          if (context && !menu.current?.contains(e.target as Node)) setContext(null);
        }}
      >
        {notice && (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-background p-3 text-sm text-foreground"
          >
            {notice}
          </p>
        )}
        <MidiControls {...props} />
        <div
          className="flex flex-wrap items-end gap-2"
          role="toolbar"
          aria-label={t("Narzędzia piano roll", "Piano roll tools")}
        >
          {tools.map(({ tool: value, name, key: shortcut, icon: Icon }) => (
            <Button
              key={value}
              type="button"
              className="h-11"
              variant={tool === value ? "secondary" : "outline"}
              aria-pressed={tool === value}
              title={`${name} (${shortcut})`}
              aria-label={name}
              onClick={() => setTool(value)}
            >
              <Icon />
              <span>{name}</span>
              <kbd className="text-xs text-muted-foreground">{shortcut}</kbd>
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-11"
            aria-label={t("Cofnij zmianę MIDI", "Undo MIDI change")}
            title="Undo (Ctrl+Z)"
            disabled={!props.canUndo}
            onClick={props.undo}
          >
            <Undo2 />
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            aria-label={t("Ponów zmianę MIDI", "Redo MIDI change")}
            title="Redo (Ctrl+Y)"
            disabled={!props.canRedo}
            onClick={props.redo}
          >
            <Redo2 />
          </Button>
          <Field label={t("Siatka", "Snap")}>
            <select
              className={inputClass}
              aria-label={t("Siatka przyciągania", "Snap grid")}
              value={snap}
              onChange={(e) => setSnap(Number(e.target.value))}
            >
              {SNAP_OPTIONS.map((o) => (
                <option key={o.label} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Ścieżka", "Track")}>
            <select
              aria-label={t("Ścieżka", "Track")}
              className={inputClass}
              value={track}
              onChange={(e) => setTrack(e.target.value as MidiTrackName)}
            >
              <option value="melody">{t("Melodia", "Melody")}</option>
              <option value="bass">{t("Bas", "Bass")}</option>
              <option value="chords">{t("Akordy", "Chords")}</option>
            </select>
          </Field>
          <Field label={t("Takty", "Pattern bars")}>
            <select
              aria-label={t("Takty", "Pattern bars")}
              className={inputClass}
              value={midi.bars}
              onChange={(e) => changeBars(Number(e.target.value))}
            >
              {[...new Set([1, 2, 4, 8, 16, midi.bars])]
                .sort((a, b) => a - b)
                .map((b) => (
                  <option key={b}>{b}</option>
                ))}
            </select>
          </Field>
        </div>
        <details className="rounded-lg border border-border bg-card p-3">
          <summary className="cursor-pointer text-sm">
            {t("Widok, skala i akordy", "View, scale and chords")}
          </summary>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <NumberField
              label="Zoom X"
              value={zoomX}
              onChange={setZoomX}
              min={0.25}
              max={4}
              step={0.25}
            />
            <NumberField
              label="Zoom Y"
              value={zoomY}
              onChange={setZoomY}
              min={0.5}
              max={3}
              step={0.25}
            />
            <Field label={t("Tonacja", "Key")}>
              <select
                aria-label={t("Tonacja", "Key")}
                className={inputClass}
                value={key}
                onChange={(e) => onChange({ ...midi, key: e.target.value })}
              >
                {[
                  ...new Set([
                    "C",
                    "C#",
                    "D",
                    "D#",
                    "E",
                    "F",
                    "F#",
                    "G",
                    "G#",
                    "A",
                    "A#",
                    "B",
                    key,
                  ]),
                ].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </Field>
            <Field label={t("Skala", "Scale")}>
              <select
                aria-label={t("Skala", "Scale")}
                className={inputClass}
                value={scale}
                onChange={(e) => onChange({ ...midi, scale: e.target.value })}
              >
                {[...new Set([...Object.keys(EDITOR_SCALES), scale])].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label={t("Akord rysowania", "Draw chord")}>
              <select
                aria-label={t("Akord rysowania", "Draw chord")}
                className={inputClass}
                value={chord}
                onChange={(e) => setChord(e.target.value)}
              >
                {Object.keys(CHORD_SHAPES).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            {[
              [t("Inne ścieżki", "Ghost notes"), ghost, setGhost],
              [t("Podświetl skalę", "Highlight scale"), highlightScale, setHighlight],
              [t("Przyciągaj do skali", "Snap to scale"), snapScale, setSnapScale],
              [t("Zwiń klawiaturę", "Fold keys"), fold, setFold],
            ].map(([label, value, change]) => (
              <Button
                key={String(label)}
                type="button"
                variant={value ? "secondary" : "outline"}
                aria-pressed={Boolean(value)}
                className="h-11"
                onClick={() => (change as (v: boolean) => void)(!value)}
              >
                {String(label)}
              </Button>
            ))}
          </div>
        </details>
        {props.open && (
          <MemoCanvas
            midi={midi}
            selected={selected}
            onSelect={setSelected}
            onChange={onChange}
            tool={tool}
            snap={snap}
            zoomX={zoomX}
            zoomY={zoomY}
            track={track}
            ghost={ghost}
            scalePitches={pitches}
            highlightScale={highlightScale}
            snapScale={snapScale}
            fold={fold}
            chord={CHORD_SHAPES[chord]!}
            progress={props.progress ?? 0}
            onSeek={seek}
            onAudition={audition}
            onContext={contextAt}
            velocityMode={velocityMode}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {t(
              "P/S/E/C/M/B narzędzia · Spacja odtwarza · Shift + ↑/↓ oktawa · Ctrl+Z cofa",
              "P/S/E/C/M/B tools · Space plays · Shift + ↑/↓ octave · Ctrl+Z undoes",
            )}
          </span>
          <Field label={t("Dynamika", "Velocity mode")}>
            <select
              aria-label={t("Dynamika", "Velocity mode")}
              className={inputClass}
              value={velocityMode}
              onChange={(e) => setVelocityMode(e.target.value as "draw" | "ramp")}
            >
              <option value="draw">Draw</option>
              <option value="ramp">Ramp</option>
            </select>
          </Field>
        </div>
        <section
          className="rounded-lg border border-border bg-card p-3"
          aria-label={t("Właściwości nut", "Note properties")}
        >
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm">
              {chosen.length} {t("zaznaczonych", "selected")}
            </span>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelected(new Set(midi.notes.map((n) => n.id!).filter(Boolean)))}
            >
              {t("Zaznacz wszystko", "Select all")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>
              {t("Odznacz", "Deselect")}
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <NumberField
              label={t("Wysokość MIDI", "MIDI pitch")}
              value={chosen[0]?.pitch ?? 60}
              min={0}
              max={127}
              disabled={!chosen.length}
              onChange={(v) => move(0, Math.round(v) - chosen[0]!.pitch)}
            />
            <NumberField
              label={t("Start (krok)", "Start (step)")}
              value={chosen[0]?.step ?? 0}
              min={0}
              max={midi.bars * 16}
              step={snap || 0.25}
              disabled={!chosen.length}
              onChange={(v) => move(v - chosen[0]!.step, 0)}
            />
            <NumberField
              label={t("Długość (kroki)", "Length (steps)")}
              value={chosen[0]?.durationSteps ?? 1}
              min={1 / 64}
              max={midi.bars * 16}
              step={snap || 0.25}
              disabled={!chosen.length}
              onChange={(v) => {
                const delta = v - chosen[0]!.durationSteps;
                const safe = Math.max(
                  1 / 64 - minimum(chosen, (n) => n.durationSteps),
                  Math.min(
                    minimum(chosen, (n) => midi.bars * 16 - n.step - n.durationSteps),
                    delta,
                  ),
                );
                editSelected((n) => ({ ...n, durationSteps: n.durationSteps + safe }));
              }}
            />
            <NumberField
              label="Velocity (1–127)"
              value={Math.round((chosen[0]?.velocity ?? 0.8) * 127)}
              min={1}
              max={127}
              disabled={!chosen.length}
              onChange={(v) => {
                const delta = v / 127 - chosen[0]!.velocity;
                const safe = Math.max(
                  1 / 127 - minimum(chosen, (n) => n.velocity),
                  Math.min(1 - maximum(chosen, (n) => n.velocity), delta),
                );
                editSelected((n) => ({ ...n, velocity: n.velocity + safe }));
              }}
            />
            {actions.map(([label, action, disabled]) => (
              <Button
                key={label}
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => action()}
                disabled={disabled}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t(
              "Edycja grupy zachowuje różnice między nutami. Wklejanie zaczyna się przy kursorze osi czasu.",
              "Group edits preserve differences between notes. Paste starts at the timeline cursor.",
            )}
          </p>
        </section>
        <section className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              aria-expanded={panel}
              aria-controls="midi-transform-panel"
              onClick={() => setPanel((v) => !v)}
            >
              {t("Przekształcenia", "Transformations")}
            </Button>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={applyAll}
                onChange={(e) => setApplyAll(e.target.checked)}
              />
              {t("Zastosuj do wszystkich nut", "Apply to all notes")}
            </label>
            <span className="text-xs text-muted-foreground">
              {effective.size} {t("nut zostanie zmienionych", "notes will change")}
            </span>
          </div>
          {panel && (
            <div id="midi-transform-panel" className="mt-3 space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <NumberField
                  label={t("Półtony", "Semitones")}
                  value={transpose}
                  min={-48}
                  max={48}
                  onChange={(v) => setTranspose(Math.round(v))}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={!effective.size}
                  onClick={() => transform("transpose", { amount: transpose })}
                >
                  {t("Transponuj", "Transpose")}
                </Button>
                {[
                  ["reverse", t("Odwróć czas", "Reverse / flip")],
                  ["invert", t("Odwróć wysokości", "Invert")],
                  ["legato", "Legato"],
                ].map(([op, label]) => (
                  <Button
                    key={op}
                    type="button"
                    variant="outline"
                    className="h-11"
                    disabled={!effective.size}
                    onClick={() => transform(op!)}
                  >
                    {label}
                  </Button>
                ))}
                <NumberField
                  label={t("Mnożnik", "Factor")}
                  value={factor}
                  min={0.1}
                  max={4}
                  step={0.1}
                  onChange={setFactor}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={!effective.size}
                  onClick={() => transform("stretch", { factor })}
                >
                  {t("Rozciągnij", "Stretch")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={!effective.size}
                  onClick={() => transform("velocity", { factor })}
                >
                  Velocity ×
                </Button>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <Field label={t("Operacja", "Operation")}>
                  <select
                    aria-label={t("Operacja", "Operation")}
                    className={inputClass}
                    value={operation}
                    onChange={(e) => setOperation(e.target.value)}
                  >
                    {["quantize", "humanize", "strum", "randomize"].map((op) => (
                      <option key={op} value={op}>
                        {op[0]!.toUpperCase() + op.slice(1)}
                      </option>
                    ))}
                  </select>
                </Field>
                {operation === "quantize" ? (
                  <NumberField
                    label={t("Siła (0–1)", "Strength (0–1)")}
                    value={strength}
                    min={0}
                    max={1}
                    step={0.05}
                    onChange={setStrength}
                  />
                ) : (
                  <>
                    <NumberField
                      label={t("Timing (kroki)", "Timing (steps)")}
                      value={timing}
                      min={0}
                      max={4}
                      step={0.05}
                      onChange={setTiming}
                    />
                    <NumberField
                      label="Velocity (0–1)"
                      value={velocity}
                      min={0}
                      max={1}
                      step={0.01}
                      onChange={setVelocity}
                    />
                  </>
                )}
                {operation === "strum" ? (
                  <Field label={t("Kierunek", "Direction")}>
                    <select
                      aria-label={t("Kierunek", "Direction")}
                      className={inputClass}
                      value={direction}
                      onChange={(e) => setDirection(e.target.value as "up" | "down")}
                    >
                      <option value="up">{t("W górę", "Up")}</option>
                      <option value="down">{t("W dół", "Down")}</option>
                    </select>
                  </Field>
                ) : (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={length}
                      onChange={(e) => setLength(e.target.checked)}
                    />
                    {t("Zmień długości", "Change lengths")}
                  </label>
                )}
                {(operation === "humanize" || operation === "randomize") && (
                  <>
                    <NumberField
                      label={t("Długość ± proporcja", "Length ± ratio")}
                      value={amount}
                      min={0}
                      max={0.9}
                      step={0.05}
                      onChange={setAmount}
                    />
                    <NumberField
                      label="Seed"
                      value={seed}
                      min={0}
                      max={4294967295}
                      onChange={(v) => setSeed(Math.round(v))}
                    />
                  </>
                )}
                {operation === "randomize" && (
                  <>
                    <NumberField
                      label={t("Stopnie skali ±", "Scale degrees ±")}
                      value={pitch}
                      min={0}
                      max={12}
                      onChange={(v) => setPitch(Math.round(v))}
                    />
                    <NumberField
                      label={t("Szansa oktawy", "Octave chance")}
                      value={octave}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={setOctave}
                    />
                  </>
                )}
                <Button
                  type="button"
                  className="h-11"
                  disabled={!effective.size || (operation === "quantize" && !snap)}
                  onClick={() =>
                    transform(operation, {
                      grid: snap,
                      strength,
                      timing,
                      velocity,
                      length,
                      amount,
                      pitch,
                      octave,
                      seed,
                      direction,
                    })
                  }
                >
                  {t("Zastosuj", "Apply")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Bez zaznaczenia nic się nie zmienia. Wybierz „Zastosuj do wszystkich nut”, aby edytować cały wzór. Kwantyzacja używa siatki z paska narzędzi.",
                  "An empty selection changes nothing. Choose “Apply to all notes” to edit the whole pattern. Quantize uses the toolbar snap grid.",
                )}
              </p>
            </div>
          )}
        </section>
        <GeneratorControls {...props} />
        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          {props.onAddToBeatmaker && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                props.onClose();
                props.onAddToBeatmaker?.();
              }}
            >
              Add to Beatmaker
            </Button>
          )}
          <Button type="button" variant="outline" className="h-11" onClick={props.onDownload}>
            <Download />
            {t("Pobierz MIDI", "Download MIDI")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => fileInput.current?.click()}
            disabled={importing}
          >
            {importing ? <LoaderCircle className="animate-spin" /> : <Upload />}
            {t("Importuj MIDI", "Import MIDI")}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".mid,.midi,audio/midi,audio/x-midi"
            className="hidden"
            aria-label={t("Plik MIDI do importu", "MIDI file to import")}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file);
              e.target.value = "";
            }}
          />
          {props.onSave && (
            <Button
              type="button"
              variant={props.saved ? "secondary" : "outline"}
              className="h-11"
              onClick={props.onSave}
              disabled={props.saving || props.saved}
              aria-label={
                props.saved
                  ? t("MIDI zapisane w bibliotece", "MIDI saved to library")
                  : t("Zapisz MIDI w bibliotece", "Save MIDI to library")
              }
            >
              {props.saving ? (
                <LoaderCircle className="animate-spin" />
              ) : props.saved ? (
                <Check />
              ) : (
                <Save />
              )}
              {props.saving
                ? t("Zapisuję…", "Saving…")
                : props.saved
                  ? t("Zapisano", "Saved")
                  : t("Zapisz w bibliotece", "Save to library")}
            </Button>
          )}
        </div>
      </div>
      {context && (
        <div
          ref={menu}
          role="menu"
          aria-label={t("Menu nut", "Note menu")}
          className="fixed z-50 flex w-56 flex-col gap-1 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-xl"
          style={{
            left: Math.max(8, Math.min(context.x, window.innerWidth - 240)),
            top: Math.max(8, Math.min(context.y, window.innerHeight - 340)),
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              const buttons = Array.from(
                menu.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
              );
              const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
              buttons[
                (i + (e.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length
              ]?.focus();
            }
          }}
        >
          {actions.map(([label, action, disabled]) => (
            <Button
              key={label}
              type="button"
              role="menuitem"
              variant="ghost"
              className="h-11 justify-start"
              disabled={disabled}
              onClick={() => {
                action();
                setContext(null);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </dialog>
  );
}
