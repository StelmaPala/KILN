import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Copy,
  Download,
  Grid3X3,
  LoaderCircle,
  Music2,
  Pause,
  Play,
  Redo2,
  Save,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { MouseEvent, PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { midiToName } from "@/lib/audio/dsp";
import { useI18n, type Language } from "@/lib/i18n";
import type { MidiClip, MidiClipNote, MidiTrackName } from "@/lib/audio/midi-file";

const TRACK_STYLES: Record<MidiTrackName, string> = {
  melody: "bg-primary",
  bass: "bg-foreground/70",
  chords: "bg-muted-foreground/55",
};

const STEPS_PER_BAR = 16;
const STEP_WIDTH = 12;
const ROW_HEIGHT = 12;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 2.4;

export function MidiPreview({
  midi,
  playing,
  progress,
  busy,
  onPlay,
  onDownload,
  onChange,
  onSave,
  saved = false,
  saving = false,
}: {
  midi: MidiClip;
  playing: boolean;
  progress: number | null;
  busy: boolean;
  onPlay: () => void;
  onDownload: () => void;
  onChange: (midi: MidiClip) => void;
  onSave?: () => void;
  saved?: boolean;
  saving?: boolean;
}) {
  const { t, language } = useI18n();
  const trackLabels: Record<MidiTrackName, string> = {
    melody: t("Melodia", "Melody"),
    bass: t("Bas", "Bass"),
    chords: t("Akordy", "Chords"),
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [newNoteTrack, setNewNoteTrack] = useState<MidiTrackName>("melody");
  const [gridSteps, setGridSteps] = useState(1);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [velocityLaneOpen, setVelocityLaneOpen] = useState(true);
  const [tempoDraft, setTempoDraft] = useState(() => String(midi.bpm));
  const [pianoScrollTop, setPianoScrollTop] = useState(0);
  const [rollScrollLeft, setRollScrollLeft] = useState(0);
  const [draggedNote, setDraggedNote] = useState<MidiClipNote | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const history = useRef<{ past: MidiClip[]; future: MidiClip[] }>({ past: [], future: [] });
  const drag = useRef<{
    index: number;
    pointerId: number;
    clientX: number;
    clientY: number;
    note: MidiClipNote;
    clip: MidiClip;
  } | null>(null);
  const totalSteps = Math.max(1, midi.bars * STEPS_PER_BAR);
  const highestPitch = midi.notes.length ? Math.max(...midi.notes.map((note) => note.pitch)) : 72;
  const lowestPitch = midi.notes.length ? Math.min(...midi.notes.map((note) => note.pitch)) : 48;
  const topPitch = Math.min(108, Math.ceil((highestPitch + 3) / 12) * 12);
  let bottomPitch = Math.max(24, Math.floor((lowestPitch - 3) / 12) * 12);
  if (topPitch - bottomPitch < 24) bottomPitch = Math.max(24, topPitch - 24);
  const rowCount = topPitch - bottomPitch + 1;
  const pianoHeight = Math.min(rowCount * ROW_HEIGHT, 448);
  const subdivisions = Math.ceil(totalSteps / gridSteps);
  const stepWidth = STEP_WIDTH * zoom;
  const rollWidth = Math.max(100, totalSteps * stepWidth);
  const selectedNote = selectedIndex == null ? undefined : midi.notes[selectedIndex];
  const highlightedPitch = draggedNote?.pitch ?? selectedNote?.pitch;
  const playhead = progress == null ? null : Math.max(0, Math.min(1, progress)) * 100;
  const canUndo = historyVersion >= 0 && history.current.past.length > 0;
  const canRedo = historyVersion >= 0 && history.current.future.length > 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (editorOpen && !dialog.open) dialog.showModal();
    if (!editorOpen && dialog.open) dialog.close();
  }, [editorOpen]);

  useEffect(() => {
    setTempoDraft(String(midi.bpm));
  }, [midi.bpm]);

  const updateClip = (next: MidiClip) => {
    history.current.past.push(midi);
    if (history.current.past.length > 100) history.current.past.shift();
    history.current.future = [];
    setHistoryVersion((version) => version + 1);
    onChange(next);
  };

  const commitTempo = () => {
    const nextBpm = Number(tempoDraft);
    if (!Number.isFinite(nextBpm)) {
      setTempoDraft(String(midi.bpm));
      return;
    }
    const bpm = Math.max(40, Math.min(240, Math.round(nextBpm)));
    setTempoDraft(String(bpm));
    if (bpm !== midi.bpm) updateClip({ ...midi, bpm });
  };

  const commitNotes = (notes: MidiClipNote[], nextSelectedIndex: number | null) => {
    setSelectedIndex(nextSelectedIndex);
    updateClip({ ...midi, notes });
  };

  const changeSelectedNote = (change: (note: MidiClipNote) => MidiClipNote) => {
    if (selectedIndex == null || !midi.notes[selectedIndex]) return;
    const notes = midi.notes.map((note, index) => (index === selectedIndex ? change(note) : note));
    commitNotes(notes, selectedIndex);
  };

  const addNoteAtPosition = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const rawStep = Math.min(
      totalSteps - 1,
      Math.max(0, Math.floor((event.clientX - bounds.left) / stepWidth)),
    );
    const step = snapEnabled
      ? Math.min(totalSteps - 1, Math.max(0, Math.round(rawStep / gridSteps) * gridSteps))
      : rawStep;
    const row = Math.min(
      rowCount - 1,
      Math.max(0, Math.floor((event.clientY - bounds.top) / ROW_HEIGHT)),
    );
    const note: MidiClipNote = {
      step,
      durationSteps: Math.min(snapEnabled ? gridSteps : 1, totalSteps - step),
      pitch: topPitch - row,
      velocity: 0.8,
      track: newNoteTrack,
    };
    commitNotes([...midi.notes, note], midi.notes.length);
  };

  const moveNote = (direction: "left" | "right" | "up" | "down") => {
    changeSelectedNote((note) => {
      if (direction === "left") return { ...note, step: Math.max(0, note.step - 1) };
      if (direction === "right") {
        return {
          ...note,
          step: Math.min(totalSteps - Math.max(1, Math.round(note.durationSteps)), note.step + 1),
        };
      }
      if (direction === "up") return { ...note, pitch: Math.min(127, note.pitch + 1) };
      return { ...note, pitch: Math.max(0, note.pitch - 1) };
    });
  };

  const resizeNote = (amount: number) => {
    changeSelectedNote((note) => ({
      ...note,
      durationSteps: Math.max(
        1,
        Math.min(totalSteps - note.step, Math.round(note.durationSteps) + amount),
      ),
    }));
  };

  const deleteSelectedNote = () => {
    if (selectedIndex == null) return;
    commitNotes(
      midi.notes.filter((_, index) => index !== selectedIndex),
      null,
    );
  };

  const quantizeNotes = (selectedOnly: boolean) => {
    const notes = midi.notes.map((note, index) => {
      if (selectedOnly && index !== selectedIndex) return note;
      const step = Math.max(
        0,
        Math.min(totalSteps - 1, Math.round(note.step / gridSteps) * gridSteps),
      );
      const durationSteps = Math.max(
        gridSteps,
        Math.min(totalSteps - step, Math.round(note.durationSteps / gridSteps) * gridSteps),
      );
      return { ...note, step, durationSteps };
    });
    commitNotes(notes, selectedIndex);
  };

  const undo = () => {
    const previous = history.current.past.pop();
    if (!previous) return;
    history.current.future.push(midi);
    setHistoryVersion((version) => version + 1);
    onChange(previous);
  };

  const redo = () => {
    const next = history.current.future.pop();
    if (!next) return;
    history.current.past.push(midi);
    setHistoryVersion((version) => version + 1);
    onChange(next);
  };

  const duplicateSelectedNote = () => {
    if (!selectedNote) return;
    const duplicate = {
      ...selectedNote,
      step: Math.min(
        totalSteps - Math.max(1, Math.round(selectedNote.durationSteps)),
        selectedNote.step + Math.max(gridSteps, Math.round(selectedNote.durationSteps)),
      ),
    };
    commitNotes([...midi.notes, duplicate], midi.notes.length);
  };

  const beginNoteDrag = (event: PointerEvent<HTMLButtonElement>, index: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedIndex(index);
    drag.current = {
      index,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      note: midi.notes[index]!,
      clip: midi,
    };
    setDraggedNote(midi.notes[index]!);
  };

  const updateNoteDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const activeDrag = drag.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
    const rawStepDelta = Math.round((event.clientX - activeDrag.clientX) / stepWidth);
    const stepDelta = snapEnabled ? Math.round(rawStepDelta / gridSteps) * gridSteps : rawStepDelta;
    const pitchDelta = -Math.round((event.clientY - activeDrag.clientY) / ROW_HEIGHT);
    setDraggedNote({
      ...activeDrag.note,
      step: Math.max(
        0,
        Math.min(
          totalSteps - Math.max(1, Math.round(activeDrag.note.durationSteps)),
          activeDrag.note.step + stepDelta,
        ),
      ),
      pitch: Math.max(0, Math.min(127, activeDrag.note.pitch + pitchDelta)),
    });
  };

  const endNoteDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const activeDrag = drag.current;
    if (activeDrag?.pointerId !== event.pointerId) return;
    drag.current = null;
    const movedNote = draggedNote;
    setDraggedNote(null);
    if (!movedNote) return;
    if (movedNote.step === activeDrag.note.step && movedNote.pitch === activeDrag.note.pitch) {
      return;
    }
    const notes = activeDrag.clip.notes.map((note, index) =>
      index === activeDrag.index ? movedNote : note,
    );
    setSelectedIndex(activeDrag.index);
    updateClip({ ...activeDrag.clip, notes });
  };

  const tracks = (["melody", "bass", "chords"] as const).filter((track) =>
    midi.notes.some((note) => note.track === track),
  );

  return (
    <>
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        <button
          type="button"
          aria-label={t(
            `Otwórz edytor MIDI, ${localizedCount(midi.notes.length, language, "nuta", "nuty", "nut", "note", "notes")}`,
            `Open MIDI editor, ${localizedCount(midi.notes.length, language, "nuta", "nuty", "nut", "note", "notes")}`,
          )}
          onClick={() => setEditorOpen(true)}
          className="block w-full p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="mb-2 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-medium">
              <Music2 className="size-4 text-muted-foreground" aria-hidden="true" />
              {t("Podgląd MIDI", "MIDI preview")}
            </span>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {localizedCount(midi.notes.length, language, "nuta", "nuty", "nut", "note", "notes")}{" "}
              · {t("kliknij, aby edytować", "click to edit")}
            </span>
          </span>
          <span
            className="relative block h-16 overflow-hidden rounded-md border border-border bg-card"
            aria-hidden="true"
          >
            {Array.from({ length: midi.bars }, (_, bar) => (
              <span
                key={bar}
                className="absolute inset-y-0 border-l border-border/70"
                style={{ left: `${(bar / midi.bars) * 100}%` }}
              />
            ))}
            {midi.notes.map((note, index) => {
              const top = ((topPitch - note.pitch) / Math.max(rowCount - 1, 1)) * 92 + 4;
              return (
                <span
                  key={`${note.track}-${note.step}-${note.pitch}-${index}`}
                  className={`absolute rounded-sm ${TRACK_STYLES[note.track]}`}
                  style={{
                    left: `${(note.step / totalSteps) * 100}%`,
                    top: `${top}%`,
                    width: `${Math.max((Math.max(1, note.durationSteps) / totalSteps) * 100, 0.45)}%`,
                    height: "5%",
                    minHeight: "2px",
                    opacity: Math.max(0.45, Math.min(1, note.velocity)),
                  }}
                />
              );
            })}
            {playhead != null && (
              <span
                className="absolute inset-y-0 z-10 w-px bg-destructive"
                style={{ left: `${playhead}%` }}
              />
            )}
          </span>
        </button>
      </div>
      <Button
        type="button"
        variant={playing ? "default" : "secondary"}
        onClick={onPlay}
        disabled={busy}
        className="mt-2 w-full"
        aria-label={
          playing
            ? t("Zatrzymaj odsłuch MIDI", "Stop MIDI playback")
            : t("Odsłuchaj MIDI bez otwierania edytora", "Play MIDI without opening the editor")
        }
      >
        {busy ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : playing ? (
          <Pause aria-hidden="true" />
        ) : (
          <Play aria-hidden="true" />
        )}
        {busy
          ? t("Przygotowuję…", "Preparing…")
          : playing
            ? t("Zatrzymaj MIDI", "Stop MIDI")
            : t("Odsłuchaj MIDI", "Play MIDI")}
      </Button>
      <dialog
        ref={dialogRef}
        aria-label={t("Edytor MIDI", "MIDI editor")}
        onClose={() => setEditorOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setEditorOpen(false);
        }}
        onKeyDown={(event) => {
          if (
            event.target instanceof HTMLInputElement ||
            event.target instanceof HTMLSelectElement ||
            event.target instanceof HTMLTextAreaElement
          ) {
            return;
          }
          const key = event.key.toLowerCase();
          if ((event.ctrlKey || event.metaKey) && key === "z") {
            event.preventDefault();
            if (event.shiftKey) redo();
            else undo();
          } else if ((event.ctrlKey || event.metaKey) && key === "y") {
            event.preventDefault();
            redo();
          } else if ((event.ctrlKey || event.metaKey) && key === "d") {
            event.preventDefault();
            duplicateSelectedNote();
          } else if (key === " " || key === "spacebar") {
            event.preventDefault();
            onPlay();
          } else if ((key === "delete" || key === "backspace") && selectedNote) {
            event.preventDefault();
            deleteSelectedNote();
          } else if (key.startsWith("arrow") && selectedNote) {
            event.preventDefault();
            moveNote(key.slice(5) as "left" | "right" | "up" | "down");
          }
        }}
        className="m-auto max-h-[92dvh] w-[min(96vw,1100px)] max-w-none overflow-hidden rounded-xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/70"
      >
        <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-3">
          <div>
            <h2 className="font-display text-base font-semibold">
              {t("Edytor MIDI", "MIDI editor")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {localizedCount(midi.bars, language, "takt", "takty", "taktów", "bar", "bars")} ·{" "}
              {localizedCount(midi.notes.length, language, "nuta", "nuty", "nut", "note", "notes")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Zamknij edytor MIDI", "Close MIDI editor")}
            onClick={() => setEditorOpen(false)}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="max-h-[calc(92dvh-4.5rem)] overflow-y-auto p-4">
          <p className="mb-3 text-xs text-muted-foreground">
            {t(
              "Kliknij puste miejsce, aby dodać nutę. Zaznacz nutę, aby przesunąć ją, zmienić długość lub usunąć.",
              "Click an empty area to add a note. Select a note to move it, change its length, or delete it.",
            )}
          </p>
          <div className="mb-3 grid gap-3 rounded-lg border border-border bg-card/70 p-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
            <Button
              type="button"
              variant={playing ? "default" : "secondary"}
              onClick={onPlay}
              disabled={busy}
              className="w-full md:w-auto"
              aria-label={
                playing
                  ? t("Zatrzymaj odsłuch MIDI", "Stop MIDI playback")
                  : t("Odtwórz MIDI", "Play MIDI")
              }
            >
              {busy ? (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              ) : playing ? (
                <Pause aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              {busy
                ? t("Przygotowuję…", "Preparing…")
                : playing
                  ? t("Stop", "Stop")
                  : t("Odtwórz", "Play")}
              <span className="sr-only"> ({t("spacja", "spacebar")})</span>
            </Button>
            <div className="min-w-0">
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                <span>{t("Transport / głowica odtwarzania", "Transport / playhead")}</span>
                <span className="font-mono tabular-nums">
                  {progress == null ? t("Gotowe", "Ready") : `${Math.round(playhead ?? 0)}%`}
                </span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                aria-label={t("Postęp odtwarzania MIDI", "MIDI playback progress")}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-100"
                  style={{ width: `${playhead ?? 0}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                <span>
                  {localizedCount(midi.bars, language, "takt", "takty", "taktów", "bar", "bars")}
                </span>
                <span>
                  {localizedCount(
                    midi.notes.length,
                    language,
                    "nuta",
                    "nuty",
                    "nut",
                    "note",
                    "notes",
                  )}
                </span>
                <span>4/4</span>
              </div>
            </div>
            <div className="flex items-center gap-2 md:justify-end">
              <label className="flex h-9 items-center gap-2 rounded-md border border-border px-2 text-xs text-muted-foreground">
                <span>{t("Tempo", "Tempo")}</span>
                <input
                  type="number"
                  min="40"
                  max="240"
                  inputMode="numeric"
                  aria-label={t("Tempo BPM", "Tempo in BPM")}
                  value={tempoDraft}
                  onChange={(event) => setTempoDraft(event.target.value)}
                  onBlur={commitTempo}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                  className="w-14 bg-background text-right font-mono tabular-nums text-foreground outline-none"
                />
                <span>BPM</span>
              </label>
              <span className="hidden text-xs text-muted-foreground sm:inline">
                Swing {Math.round(midi.swing * 100)}%
              </span>
            </div>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("Cofnij zmianę MIDI", "Undo MIDI change")}
              title={t("Cofnij (Ctrl+Z)", "Undo (Ctrl+Z)")}
              disabled={!canUndo}
              onClick={undo}
            >
              <Undo2 aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("Ponów zmianę MIDI", "Redo MIDI change")}
              title={t("Ponów (Ctrl+Y)", "Redo (Ctrl+Y)")}
              disabled={!canRedo}
              onClick={redo}
            >
              <Redo2 aria-hidden="true" />
            </Button>
            <div className="flex h-9 items-center gap-1 rounded-md border border-border px-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={t("Pomniejsz piano roll", "Zoom out piano roll")}
                title={t("Pomniejsz", "Zoom out")}
                onClick={() =>
                  setZoom((value) => Math.max(MIN_ZOOM, Number((value - 0.15).toFixed(2))))
                }
                disabled={zoom <= MIN_ZOOM}
              >
                <ZoomOut aria-hidden="true" />
              </Button>
              <span className="min-w-12 text-center font-mono text-[11px] tabular-nums text-muted-foreground">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={t("Powiększ piano roll", "Zoom in piano roll")}
                title={t("Powiększ", "Zoom in")}
                onClick={() =>
                  setZoom((value) => Math.min(MAX_ZOOM, Number((value + 0.15).toFixed(2))))
                }
                disabled={zoom >= MAX_ZOOM}
              >
                <ZoomIn aria-hidden="true" />
              </Button>
            </div>
            <Button
              type="button"
              variant={snapEnabled ? "secondary" : "outline"}
              size="sm"
              aria-pressed={snapEnabled}
              title={t("Włącz lub wyłącz przyciąganie do siatki", "Toggle grid snapping")}
              onClick={() => setSnapEnabled((value) => !value)}
            >
              <Grid3X3 aria-hidden="true" />
              {t(
                `Przyciąganie ${snapEnabled ? "włączone" : "wyłączone"}`,
                `Snap ${snapEnabled ? "on" : "off"}`,
              )}
            </Button>
            <Button
              type="button"
              variant={velocityLaneOpen ? "secondary" : "outline"}
              size="sm"
              aria-pressed={velocityLaneOpen}
              onClick={() => setVelocityLaneOpen((value) => !value)}
            >
              {t("Dynamika", "Velocity")}
            </Button>
            <label className="flex h-9 items-center gap-2 rounded-md border border-border px-2 text-xs text-muted-foreground">
              {t("Siatka", "Grid")}
              <select
                aria-label={t("Siatka przyciągania", "Snap grid")}
                value={gridSteps}
                onChange={(event) => setGridSteps(Number(event.target.value))}
                className="bg-background text-foreground outline-none"
              >
                <option value={4}>1/4</option>
                <option value={2}>1/8</option>
                <option value={1}>1/16</option>
                <option value={0.5}>1/32</option>
              </select>
            </label>
            <Button type="button" variant="outline" size="sm" onClick={() => quantizeNotes(false)}>
              {t("Kwantyzuj wszystko", "Quantize all")}
            </Button>
            {selectedNote && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => quantizeNotes(true)}
                >
                  {t("Kwantyzuj nutę", "Quantize note")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("Powiel zaznaczoną nutę", "Duplicate selected note")}
                  title={t("Powiel (Ctrl+D)", "Duplicate (Ctrl+D)")}
                  onClick={duplicateSelectedNote}
                >
                  <Copy aria-hidden="true" />
                </Button>
              </>
            )}
            <label className="flex h-9 items-center gap-2 rounded-md border border-border px-2 text-xs text-muted-foreground">
              {t("Nowa nuta", "New note")}
              <select
                aria-label={t("Ścieżka nowej nuty", "New note track")}
                value={newNoteTrack}
                onChange={(event) => setNewNoteTrack(event.target.value as MidiTrackName)}
                className="bg-background text-foreground outline-none"
              >
                {Object.entries(trackLabels).map(([track, label]) => (
                  <option key={track} value={track}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {selectedNote ? (
              <>
                <span className="mr-1 text-xs font-medium text-foreground">
                  {trackLabels[selectedNote.track]} · {midiToName(selectedNote.pitch)} ·{" "}
                  {t("krok", "step")} {selectedNote.step + 1} ·{" "}
                  {Math.round(selectedNote.durationSteps)} {t("szesn.", "16th notes")}
                </span>
                <label className="flex h-9 items-center gap-2 rounded-md border border-border px-2 text-xs text-muted-foreground">
                  {t("Dynamika (velocity)", "Velocity")}
                  <input
                    type="range"
                    aria-label={t("Dynamika zaznaczonej nuty", "Selected note velocity")}
                    min="0.1"
                    max="1"
                    step="0.01"
                    value={selectedNote.velocity}
                    onChange={(event) => {
                      const velocity = Number(event.target.value);
                      changeSelectedNote((note) => ({ ...note, velocity }));
                    }}
                    className="h-8 w-24"
                  />
                  <span className="w-8 text-right tabular-nums">
                    {Math.round(selectedNote.velocity * 127)}
                  </span>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("Przesuń nutę wcześniej", "Move note earlier")}
                  onClick={() => moveNote("left")}
                >
                  <ArrowLeft aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("Przesuń nutę później", "Move note later")}
                  onClick={() => moveNote("right")}
                >
                  <ArrowRight aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("Podwyższ nutę", "Raise note")}
                  onClick={() => moveNote("up")}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("Obniż nutę", "Lower note")}
                  onClick={() => moveNote("down")}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => resizeNote(-1)}
                  disabled={selectedNote.durationSteps <= 1}
                >
                  {t("Krótsza", "Shorter")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => resizeNote(1)}
                  disabled={
                    Math.round(selectedNote.durationSteps) >= totalSteps - selectedNote.step
                  }
                >
                  {t("Dłuższa", "Longer")}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="icon"
                  aria-label={t("Usuń zaznaczoną nutę", "Delete selected note")}
                  onClick={deleteSelectedNote}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">
                {t("Wybierz nutę lub dodaj nową.", "Select a note or add a new one.")}
              </span>
            )}
          </div>
          <div className="mb-2 flex flex-wrap gap-3" aria-label={t("Ścieżki MIDI", "MIDI tracks")}>
            {tracks.map((track) => (
              <span
                key={track}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <span className={`size-2 rounded-sm ${TRACK_STYLES[track]}`} aria-hidden="true" />
                {trackLabels[track]}
              </span>
            ))}
          </div>
          <div
            className="mb-1 flex items-end gap-1"
            aria-label={t("Oś czasu MIDI", "MIDI timeline")}
          >
            <div className="flex h-7 w-14 shrink-0 items-end justify-end rounded-md border border-border bg-well px-1 pb-1 font-mono text-[9px] text-muted-foreground">
              {t("TAKT / MIARA", "BAR / BEAT")}
            </div>
            <div className="min-w-0 flex-1 overflow-hidden rounded-md border border-border bg-well">
              <div
                className="relative h-7"
                style={{ width: rollWidth, transform: `translateX(-${rollScrollLeft}px)` }}
              >
                {Array.from({ length: totalSteps / 4 }, (_, beat) => {
                  const step = beat * 4;
                  const bar = Math.floor(step / STEPS_PER_BAR) + 1;
                  const beatInBar = (step % STEPS_PER_BAR) / 4 + 1;
                  return (
                    <span
                      key={`timeline-${step}`}
                      className={`absolute inset-y-0 border-l px-1 pt-1 font-mono text-[10px] tabular-nums text-muted-foreground ${
                        beatInBar === 1
                          ? "border-border font-semibold text-foreground"
                          : "border-border/50"
                      }`}
                      style={{ left: step * stepWidth }}
                    >
                      {bar}.{beatInBar}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex items-start gap-1">
            <div
              className="w-14 shrink-0 overflow-hidden rounded-md border border-border bg-well"
              style={{ height: pianoHeight }}
              aria-label={t("Podgląd wysokości nut", "Note pitch preview")}
            >
              <div style={{ transform: `translateY(-${pianoScrollTop}px)` }}>
                {Array.from({ length: rowCount }, (_, row) => {
                  const pitch = topPitch - row;
                  const noteName = midiToName(pitch);
                  const isBlackKey = noteName.includes("#");
                  const isSelectedPitch = highlightedPitch === pitch;
                  return (
                    <div
                      key={pitch}
                      className={`flex h-3 items-center justify-end border-b border-border/50 px-1 font-mono text-[9px] leading-none ${
                        isSelectedPitch
                          ? "bg-primary font-bold text-primary-foreground"
                          : isBlackKey
                            ? "bg-well text-muted-foreground"
                            : "bg-secondary text-foreground/80"
                      }`}
                      title={`${noteName} · MIDI ${pitch}`}
                      aria-label={t(
                        `${noteName}, numer MIDI ${pitch}`,
                        `${noteName}, MIDI number ${pitch}`,
                      )}
                    >
                      {noteName}
                    </div>
                  );
                })}
              </div>
            </div>
            <div
              className="min-w-0 flex-1 overflow-auto rounded-md border border-border"
              style={{ height: pianoHeight }}
              onScroll={(event) => {
                setPianoScrollTop(event.currentTarget.scrollTop);
                setRollScrollLeft(event.currentTarget.scrollLeft);
              }}
            >
              <div
                className="relative cursor-crosshair bg-card"
                style={{
                  width: rollWidth,
                  height: rowCount * ROW_HEIGHT,
                  backgroundImage:
                    "repeating-linear-gradient(to bottom, transparent 0, transparent 11px, color-mix(in oklab, var(--border) 45%, transparent) 11px, color-mix(in oklab, var(--border) 45%, transparent) 12px)",
                  backgroundSize: `100% ${ROW_HEIGHT}px`,
                }}
                onClick={addNoteAtPosition}
                role="group"
                aria-label={t(
                  `Edytowalny piano roll MIDI, ${localizedCount(midi.bars, language, "takt", "takty", "taktów", "bar", "bars")}, ${localizedCount(midi.notes.length, language, "nuta", "nuty", "nut", "note", "notes")}`,
                  `Editable MIDI piano roll, ${localizedCount(midi.bars, language, "takt", "takty", "taktów", "bar", "bars")}, ${localizedCount(midi.notes.length, language, "nuta", "nuty", "nut", "note", "notes")}`,
                )}
              >
                {Array.from({ length: subdivisions + 1 }, (_, subdivision) => {
                  const step = subdivision * gridSteps;
                  if (step === 0 || step >= totalSteps || step % 4 === 0) return null;
                  return (
                    <span
                      key={`grid-${step}`}
                      className="pointer-events-none absolute inset-y-0 border-l border-border/35"
                      style={{ left: step * stepWidth }}
                      aria-hidden="true"
                    />
                  );
                })}
                {Array.from({ length: totalSteps / 4 }, (_, beat) => {
                  const step = (beat + 1) * 4;
                  if (step >= totalSteps || step % STEPS_PER_BAR === 0) return null;
                  return (
                    <span
                      key={`beat-${step}`}
                      className="pointer-events-none absolute inset-y-0 border-l border-border/65"
                      style={{ left: step * stepWidth }}
                      aria-hidden="true"
                    />
                  );
                })}
                {Array.from({ length: midi.bars }, (_, bar) => (
                  <span
                    key={bar}
                    className="pointer-events-none absolute inset-y-0 border-l border-border"
                    style={{ left: bar * STEPS_PER_BAR * stepWidth }}
                    aria-hidden="true"
                  />
                ))}
                {midi.notes.map((note, index) => {
                  const selected = selectedIndex === index;
                  const displayedNote = draggedNote && selected ? draggedNote : note;
                  const left = displayedNote.step * stepWidth;
                  const top = (topPitch - displayedNote.pitch) * ROW_HEIGHT + 1;
                  return (
                    <button
                      key={`${note.track}-${note.step}-${note.pitch}-${index}`}
                      type="button"
                      data-midi-note
                      aria-label={t(
                        `${trackLabels[displayedNote.track]} ${midiToName(displayedNote.pitch)}, krok ${displayedNote.step + 1}, długość ${Math.round(displayedNote.durationSteps)}`,
                        `${trackLabels[displayedNote.track]} ${midiToName(displayedNote.pitch)}, step ${displayedNote.step + 1}, duration ${Math.round(displayedNote.durationSteps)}`,
                      )}
                      aria-pressed={selected}
                      className={`absolute z-[1] min-w-[8px] touch-none rounded-sm border ${
                        TRACK_STYLES[displayedNote.track]
                      } ${
                        selected
                          ? "cursor-grabbing border-foreground ring-2 ring-ring"
                          : "cursor-grab border-transparent"
                      }`}
                      style={{
                        left,
                        top,
                        width: Math.max(
                          stepWidth * Math.max(1, Math.round(displayedNote.durationSteps)) - 1,
                          8,
                        ),
                        height: ROW_HEIGHT - 2,
                        opacity: Math.max(0.45, Math.min(1, displayedNote.velocity)),
                      }}
                      title={t(
                        `${trackLabels[note.track]} · ${midiToName(note.pitch)} · takt ${Math.floor(note.step / STEPS_PER_BAR) + 1}`,
                        `${trackLabels[note.track]} · ${midiToName(note.pitch)} · bar ${Math.floor(note.step / STEPS_PER_BAR) + 1}`,
                      )}
                      onPointerDown={(event) => beginNoteDrag(event, index)}
                      onPointerMove={updateNoteDrag}
                      onPointerUp={endNoteDrag}
                      onPointerCancel={endNoteDrag}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedIndex(index);
                      }}
                    />
                  );
                })}
                {playhead != null && (
                  <span
                    className="pointer-events-none absolute inset-y-0 z-10 w-px bg-destructive"
                    style={{ left: `${playhead}%` }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
          </div>
          {velocityLaneOpen && (
            <div
              className="mt-2 flex items-start gap-1"
              aria-label={t("Edytor dynamiki MIDI", "MIDI velocity editor")}
            >
              <div className="flex h-16 w-14 shrink-0 items-end justify-end rounded-md border border-border bg-well px-1 pb-1 font-mono text-[9px] text-muted-foreground">
                {t("DYNAMIKA", "VELOCITY")}
              </div>
              <div className="min-w-0 flex-1 overflow-hidden rounded-md border border-border bg-well">
                <div
                  className="relative h-16"
                  style={{ width: rollWidth, transform: `translateX(-${rollScrollLeft}px)` }}
                >
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 border-t border-border" />
                  {Array.from({ length: midi.bars }, (_, bar) => (
                    <span
                      key={`velocity-bar-${bar}`}
                      className="pointer-events-none absolute inset-y-0 border-l border-border/60"
                      style={{ left: bar * STEPS_PER_BAR * stepWidth }}
                      aria-hidden="true"
                    />
                  ))}
                  {midi.notes.map((note, index) => {
                    const selected = selectedIndex === index;
                    return (
                      <button
                        key={`velocity-${note.track}-${note.step}-${note.pitch}-${index}`}
                        type="button"
                        aria-label={t(
                          `Dynamika ${Math.round(note.velocity * 127)} dla ${midiToName(note.pitch)}`,
                          `Velocity ${Math.round(note.velocity * 127)} for ${midiToName(note.pitch)}`,
                        )}
                        aria-pressed={selected}
                        className={`absolute bottom-0 min-w-[3px] rounded-t-sm border transition-[height,opacity] ${
                          TRACK_STYLES[note.track]
                        } ${selected ? "border-foreground ring-1 ring-ring" : "border-transparent"}`}
                        style={{
                          left: note.step * stepWidth,
                          width: Math.max(3, stepWidth * Math.max(0.5, note.durationSteps * 0.18)),
                          height: Math.max(5, Math.round(note.velocity * 54)),
                          opacity: selected ? 1 : Math.max(0.45, note.velocity),
                        }}
                        title={t(
                          `Dynamika ${Math.round(note.velocity * 127)}`,
                          `Velocity ${Math.round(note.velocity * 127)}`,
                        )}
                        onClick={() => setSelectedIndex(index)}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          <div
            className={
              onSave ? "mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3" : "mt-3 grid grid-cols-2 gap-2"
            }
          >
            <Button
              type="button"
              variant={playing ? "default" : "secondary"}
              onClick={onPlay}
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              ) : playing ? (
                <Pause aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              {busy
                ? t("Przygotowuję…", "Preparing…")
                : playing
                  ? t("Zatrzymaj MIDI", "Stop MIDI")
                  : t("Odsłuchaj MIDI", "Play MIDI")}
            </Button>
            <Button type="button" variant="outline" onClick={onDownload}>
              <Download aria-hidden="true" />
              {t("Pobierz MIDI", "Download MIDI")}
            </Button>
            {onSave ? (
              <Button
                type="button"
                variant={saved ? "secondary" : "outline"}
                onClick={onSave}
                disabled={saving || saved}
                aria-label={
                  saved
                    ? t("MIDI zapisane w bibliotece", "MIDI saved to library")
                    : t("Zapisz MIDI w bibliotece", "Save MIDI to library")
                }
              >
                {saving ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : saved ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Save aria-hidden="true" />
                )}
                {saving
                  ? t("Zapisuję…", "Saving…")
                  : saved
                    ? t("Zapisano", "Saved")
                    : t("Zapisz w bibliotece", "Save to library")}
              </Button>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  );
}

function localizedCount(
  count: number,
  language: Language,
  polishOne: string,
  polishFew: string,
  polishMany: string,
  englishOne: string,
  englishMany: string,
) {
  if (language === "en") return `${count} ${count === 1 ? englishOne : englishMany}`;
  const lastTwo = count % 100;
  const last = count % 10;
  const form =
    count === 1 || (last === 1 && lastTwo !== 11)
      ? polishOne
      : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)
        ? polishFew
        : polishMany;
  return `${count} ${form}`;
}
