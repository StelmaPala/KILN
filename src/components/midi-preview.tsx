import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Music2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { MidiClip } from "@/lib/audio/midi-file";
import { ensureNoteIds } from "@/lib/audio/midi-editing";
import {
  PianoRollEditor,
  MidiControls,
  GeneratorControls,
  type MidiPreviewProps,
} from "./piano-roll-editor";

const TRACK_STYLES = {
  melody: "bg-primary",
  bass: "bg-foreground/70",
  chords: "bg-muted-foreground/55",
};
const normalize = (clip: MidiClip) => {
  const ids = new Set(clip.notes.map((n) => n.id));
  return ids.has(undefined) || ids.size !== clip.notes.length ? ensureNoteIds(clip) : clip;
};
const same = (a: MidiClip, b: MidiClip) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function MidiPreview(props: MidiPreviewProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const initialized = useRef(false);
  const [, refresh] = useState(0);
  const history = useRef<{
    past: MidiClip[];
    future: MidiClip[];
    current: MidiClip;
    prop: MidiClip;
  }>({ past: [], future: [], current: props.midi, prop: props.midi });
  const changeRef = useRef(props.onChange);
  changeRef.current = props.onChange;
  const emit = useCallback((clip: MidiClip) => {
    history.current.current = clip;
    changeRef.current(clip);
    refresh((v) => v + 1);
  }, []);
  const commit = useCallback(
    (clip: MidiClip) => {
      const next = normalize(clip),
        h = history.current;
      if (same(next, h.current)) return;
      h.past = [...h.past, normalize(h.current)].slice(-100);
      h.future = [];
      emit(next);
    },
    [emit],
  );
  useEffect(() => {
    const h = history.current;
    if (open) initialized.current = true;
    if (h.prop !== props.midi) {
      h.prop = props.midi;
      const next = initialized.current ? normalize(props.midi) : props.midi;
      if (!same(next, h.current)) {
        h.past = [...h.past, normalize(h.current)].slice(-100);
        h.future = [];
        h.current = next;
        refresh((v) => v + 1);
      }
      if (next !== props.midi) emit(next);
    }
    if (open) {
      const next = normalize(h.current);
      if (next !== h.current) emit(next);
    }
  }, [props.midi, open, emit]);
  const undo = useCallback(() => {
    const h = history.current,
      previous = h.past.pop();
    if (!previous) return;
    h.future = [...h.future, h.current].slice(-100);
    emit(normalize(previous));
  }, [emit]);
  const redo = useCallback(() => {
    const h = history.current,
      next = h.future.pop();
    if (!next) return;
    h.past = [...h.past, h.current].slice(-100);
    emit(normalize(next));
  }, [emit]);
  const midi = history.current.current;
  const shared = { ...props, midi, onChange: commit };
  return (
    <>
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        <button
          type="button"
          aria-label={`Otwórz edytor MIDI, ${midi.notes.length}`}
          onClick={() => setOpen(true)}
          className="block w-full p-3 text-left transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-medium">
              <Music2 className="size-4" />
              {t("Podgląd MIDI", "MIDI preview")}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {midi.notes.length} {t("nut · kliknij, aby edytować", "notes · click to edit")}
            </span>
          </span>
          <span
            className="relative block h-16 overflow-hidden rounded-md border border-border bg-card"
            aria-hidden="true"
          >
            <MiniNotes midi={midi} />
            {props.progress != null && (
              <span
                className="absolute inset-y-0 w-px bg-destructive"
                style={{ left: `${Math.max(0, Math.min(1, props.progress)) * 100}%` }}
              />
            )}
          </span>
        </button>
      </div>
      <MidiControls {...shared} />
      <GeneratorControls {...shared} />
      <PianoRollEditor
        {...shared}
        open={open}
        onClose={() => setOpen(false)}
        undo={undo}
        redo={redo}
        canUndo={history.current.past.length > 0}
        canRedo={history.current.future.length > 0}
      />
    </>
  );
}
const MiniNotes = memo(function MiniNotes({ midi }: { midi: MidiClip }) {
  let high = 72,
    low = 48;
  for (const note of midi.notes) {
    high = Math.max(high, note.pitch);
    low = Math.min(low, note.pitch);
  }
  high += 3;
  low -= 3;
  const stride = Math.max(1, Math.ceil(midi.notes.length / 1000));
  const notes = midi.notes.filter((_, index) => index % stride === 0);
  const barStride = Math.max(1, Math.ceil(midi.bars / 64));
  return (
    <>
      {Array.from({ length: Math.ceil(midi.bars / barStride) }, (_, bar) => (
        <span
          key={bar}
          className="absolute inset-y-0 border-l border-border/70"
          style={{ left: `${((bar * barStride) / midi.bars) * 100}%` }}
        />
      ))}
      {notes.map((n, i) => (
        <span
          key={n.id ?? i}
          className={`absolute rounded-sm ${TRACK_STYLES[n.track]}`}
          style={{
            left: `${(n.step / (midi.bars * 16)) * 100}%`,
            top: `${((high - n.pitch) / (high - low)) * 92 + 4}%`,
            width: `${Math.max((n.durationSteps / (midi.bars * 16)) * 100, 0.45)}%`,
            height: "5%",
            opacity: n.muted ? 0.2 : Math.max(0.45, n.velocity),
          }}
        />
      ))}
    </>
  );
});
