import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Pause, Play, Square, Undo2, Redo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BeatPianoRoll } from "./piano-roll";
import type {
  BeatClip,
  BeatEngineState,
  BeatLibraryItem,
  BeatMaterial,
  BeatProject,
  BeatTrack,
} from "@/lib/beatmaker/types";
import type { LoopInstrument } from "@/lib/audio/loop-instruments";
import { getLoopInstrumentLabel } from "@/lib/audio/loop-instruments";
import {
  addBeatMaterial,
  arrangeBeatMidi,
  createBeatProject,
  createBeatTrack,
  deleteBeatClips,
  duplicateBeatClips,
  newBeatId,
} from "@/lib/beatmaker/project";
import { listBeatProjects, loadBeatProject } from "@/lib/beatmaker/persistence";
import { BeatAudioEngine, exportBeatWav } from "@/lib/beatmaker/audio-engine";
import { downloadMidiClip, type MidiClip } from "@/lib/audio/midi-file";
import { ensureNoteIds, SNAP_OPTIONS } from "@/lib/audio/midi-editing";
import { auditionMidiNote, generateMidiLoop, renderMidiPreview } from "@/lib/audio/loops";
import {
  generateMidiNewMelody,
  generateMidiNewRhythm,
  generateMidiVariation,
} from "@/lib/audio/melody-engine";
import { getAudioContext } from "@/lib/audio/engine";
import { BeatTimeline } from "./timeline";
import { BeatLibrary } from "./library";
import { useBeatProject } from "./use-beat-project";
import { BeatMixer, BeatNumber, BeatPosition } from "./mixer";
import { BeatProperties } from "./properties";
import { BeatContextMenu } from "./context-menu";
import "./workspace.css";

export type BeatmakerHandle = { addMaterial: (material: BeatMaterial) => Promise<void> };
export type BeatmakerProps = {
  items: BeatLibraryItem[];
  resolveMaterial: (id: string) => Promise<BeatMaterial>;
  active: boolean;
  onStopOtherPlayback: () => void;
  onChooseInstrument: (
    instrument: LoopInstrument,
    onSelect: (instrument: LoopInstrument) => void,
  ) => void;
};
export const Beatmaker = forwardRef<BeatmakerHandle, BeatmakerProps>(
  function Beatmaker(props, ref) {
    const store = useBeatProject();
    const { project, current, commit, setError, ready, resolveAsset, initialized, assets } = store;
    const latest = useRef(props);
    latest.current = props;
    const [engine, setEngine] = useState<BeatAudioEngine | null>(null);
    const [state, setState] = useState<BeatEngineState>("stopped");
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [snap, setSnap] = useState(0.25),
      [zoom, setZoom] = useState(1);
    const [tool, setTool] = useState<"select" | "split">("select");
    const [metronome, setMetronome] = useState(false);
    const [editorId, setEditorId] = useState<string | null>(null);
    const [filterSourceId, setFilterSourceId] = useState<string>();
    const [favorites, setFavorites] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState("");
    const [loopExport, setLoopExport] = useState(false);
    const [projects, setProjects] = useState<
      { id: string; name: string; updatedAt: number }[] | null
    >(null);
    const [context, setContext] = useState<{
      clip?: BeatClip;
      track?: BeatTrack;
      x: number;
      y: number;
    } | null>(null);
    const playRequest = useRef(0);
    const clipboard = useRef<{ project: BeatProject; clips: BeatClip[] } | null>(null);
    const run = useCallback(
      async (operation: () => Promise<unknown>) => {
        try {
          await operation();
        } catch (error) {
          setError(String(error));
        }
      },
      [setError],
    );
    useEffect(() => {
      const audio = new BeatAudioEngine({
        onState: setState,
        onError: (error) => setError(error.message),
      });
      setEngine(audio);
      return () => audio.dispose();
    }, [setError]);
    useEffect(() => {
      if (!props.active) {
        playRequest.current++;
        engine?.pause();
        setEditorId(null);
      }
    }, [props.active, engine]);
    useEffect(() => {
      engine?.setMetronome(metronome);
    }, [engine, metronome]);
    useEffect(() => {
      if (!engine || !ready) return;
      try {
        engine.setProject(project);
      } catch (error) {
        setError(String(error));
        return;
      }
      const timer = setTimeout(() => {
        void run(() => engine.prepare(current.current, resolveAsset));
      }, 120);
      return () => clearTimeout(timer);
    }, [engine, project, ready, current, resolveAsset, run, setError]);
    const position = useCallback(() => engine?.getPosition() ?? 0, [engine]);
    const addMaterial = useCallback(
      async (material: BeatMaterial, trackId?: string, beat?: number) => {
        await initialized.current;
        if (material.asset) assets.current.set(material.asset.id, material.asset);
        const next = addBeatMaterial(current.current, material, trackId, beat ?? position());
        commit(next);
      },
      [initialized, assets, current, commit, position],
    );
    useImperativeHandle(ref, () => ({ addMaterial }), [addMaterial]);
    const addLibrary = (id: string, trackId?: string, beat?: number) =>
      run(async () => {
        const material = await latest.current.resolveMaterial(id);
        await addMaterial(material, trackId, beat);
      });
    const play = () =>
      run(async () => {
        if (!engine || !latest.current.active) return;
        const request = ++playRequest.current;
        if (engine.getState() === "playing") {
          engine.pause();
          return;
        }
        latest.current.onStopOtherPlayback();
        await engine.prepare(current.current, resolveAsset);
        if (latest.current.active && request === playRequest.current) await engine.play();
      });
    const stop = () => {
      playRequest.current++;
      engine?.stop();
    };
    const preview = (id: string) =>
      run(async () => {
        latest.current.onStopOtherPlayback();
        const material = await latest.current.resolveMaterial(id);
        const midi = material.midi ?? material.item.midi;
        const buffer = midi
          ? (await renderMidiPreview(midi)).buffer
          : material.asset
            ? await getAudioContext().decodeAudioData(await material.asset.blob.arrayBuffer())
            : null;
        if (buffer && latest.current.active) await engine?.preview(buffer);
      });
    const openMidi = (id: string) => {
      const clip = current.current.clips.find((c) => c.id === id);
      if (clip?.type === "midi") setEditorId(id);
    };
    const editorClip = project.clips.find((c) => c.id === editorId);
    const pattern = editorClip ? project.patterns[editorClip.sourceId] : undefined;
    const updateMidi = (midi: MidiClip) => {
      if (!pattern) return;
      commit((old) => ({
        ...old,
        patterns: {
          ...old.patterns,
          [pattern.id]: { ...old.patterns[pattern.id], midi: ensureNoteIds(midi) },
        },
      }));
    };
    const newPattern = (drums = false) => {
      const id = newBeatId(),
        clipId = newBeatId(),
        name = drums ? "Drum pattern" : "Pattern";
      const track = createBeatTrack(name, drums ? "drums" : "midi");
      commit((old) => ({
        ...old,
        bars: Math.max(old.bars, Math.ceil((position() + 16) / 4)),
        tracks: [...old.tracks, track],
        patterns: {
          ...old.patterns,
          [id]: {
            id,
            name,
            midi: { bpm: old.bpm, bars: 4, swing: 0, instrument: "synth", notes: [] },
          },
        },
        clips: [
          ...old.clips,
          {
            id: clipId,
            trackId: track.id,
            sourceId: id,
            type: "midi",
            name,
            start: position(),
            duration: 16,
            offset: 0,
            gain: 1,
            loop: true,
            muted: false,
            transpose: 0,
            velocity: 1,
            pitch: 0,
            stretchMode: "original",
          },
        ],
      }));
      setSelected(new Set([clipId]));
      setEditorId(clipId);
    };
    const copy = () => {
      clipboard.current = {
        project: current.current,
        clips: current.current.clips.filter((c) => selected.has(c.id)),
      };
    };
    const paste = () => {
      const saved = clipboard.current;
      if (!saved?.clips.length) return;
      const start = Math.min(...saved.clips.map((c) => c.start)),
        raw = position(),
        target = snap ? Math.round(raw / snap) * snap : raw;
      const clips = saved.clips.map((c) => ({
        ...c,
        id: newBeatId(),
        start: c.start - start + target,
      }));
      commit((old) => ({
        ...old,
        patterns: { ...saved.project.patterns, ...old.patterns },
        assets: { ...saved.project.assets, ...old.assets },
        tracks: [
          ...old.tracks,
          ...saved.project.tracks.filter(
            (t) => clips.some((c) => c.trackId === t.id) && !old.tracks.some((o) => o.id === t.id),
          ),
        ],
        clips: [...old.clips, ...clips],
        bars: Math.max(
          old.bars,
          Math.ceil(Math.max(...clips.map((c) => c.start + c.duration)) / 4),
        ),
      }));
      setSelected(new Set(clips.map((c) => c.id)));
    };
    const remove = () => {
      commit((old) => deleteBeatClips(old, selected));
      setSelected(new Set());
    };
    const switchProject = async (next: BeatProject) => {
      await store.save();
      stop();
      store.reset(next);
      setSelected(new Set());
      setEditorId(null);
      setProjects(null);
    };
    const saveAs = async () => {
      const name = prompt("Project name", `${current.current.name} copy`);
      if (!name?.trim()) return;
      await switchProject({
        ...current.current,
        id: newBeatId(),
        name: name.trim(),
        updatedAt: Date.now(),
      });
      await store.save();
    };
    const exportFile = async (wav: boolean) => {
      setBusy(wav ? "Rendering WAV…" : "Exporting MIDI…");
      try {
        const snapshot = current.current;
        if (wav) {
          const blob = await exportBeatWav(snapshot, resolveAsset, { loopOnly: loopExport });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = `${snapshot.name}${loopExport ? "-loop" : ""}.wav`;
          anchor.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } else downloadMidiClip(arrangeBeatMidi(snapshot, loopExport), `${snapshot.name}.mid`);
      } finally {
        setBusy("");
      }
    };
    const patchClip = (clip: BeatClip, patch: Partial<BeatClip>) =>
      commit((old) => ({
        ...old,
        clips: old.clips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)),
      }));
    return (
      <section
        className="beat-workspace"
        hidden={!props.active}
        inert={!ready}
        aria-label="Beatmaker"
        onKeyDown={(e) => {
          if (
            editorId ||
            !props.active ||
            (e.target instanceof HTMLElement &&
              (e.target.matches("input,textarea,select") || e.target.isContentEditable))
          )
            return;
          const key = e.key.toLowerCase(),
            mod = e.ctrlKey || e.metaKey;
          const actions: Record<string, () => void> = mod
            ? {
                a: () => setSelected(new Set(project.clips.map((c) => c.id))),
                c: copy,
                v: paste,
                x: () => {
                  copy();
                  remove();
                },
                d: () => commit((old) => duplicateBeatClips(old, selected)),
                z: e.shiftKey ? store.redo : store.undo,
                y: store.redo,
                s: () => {
                  void run(store.save);
                },
              }
            : {
                " ": () => {
                  void play();
                },
                delete: remove,
                backspace: remove,
                escape: () => setContext(null),
              };
          if (actions[key]) {
            e.preventDefault();
            actions[key]();
          }
        }}
        tabIndex={0}
      >
        <header className="beat-topbar">
          <div className="beat-title">
            <span className="beat-eyebrow">BEATMAKER</span>
            <input
              aria-label="Beat project name"
              key={project.id + project.name}
              defaultValue={project.name}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== project.name) commit((old) => ({ ...old, name }));
              }}
            />
            <span role="status">{ready ? store.status : "Loading…"}</span>
          </div>
          <div className="beat-actions">
            <Button
              variant="outline"
              disabled={!ready}
              onClick={() => void run(() => switchProject(createBeatProject()))}
            >
              New
            </Button>
            <Button
              variant="outline"
              disabled={!ready}
              onClick={() => void run(async () => setProjects(await listBeatProjects()))}
            >
              Load
            </Button>
            <Button aria-label="Beat save" disabled={!ready} onClick={() => void run(store.save)}>
              Save
            </Button>
            <Button variant="outline" disabled={!ready} onClick={() => void run(saveAs)}>
              Save as
            </Button>
            <Button
              variant="ghost"
              disabled={!ready}
              onClick={() => {
                const name = prompt("Rename project", project.name);
                if (name?.trim()) commit((old) => ({ ...old, name: name.trim() }));
              }}
            >
              Rename
            </Button>
            <Button variant="ghost" disabled={!ready} onClick={() => void run(saveAs)}>
              Duplicate
            </Button>
            <Button
              variant="ghost"
              disabled={!ready}
              onClick={() => {
                if (confirm(`Permanently delete ${project.name}?`))
                  void run(async () => {
                    stop();
                    await store.deleteCurrent();
                    setEditorId(null);
                    setSelected(new Set());
                  });
              }}
            >
              Delete
            </Button>
          </div>
        </header>
        {store.error && (
          <div className="beat-error" role="alert">
            {store.error}
            <Button variant="outline" onClick={() => void run(store.save)}>
              Retry save
            </Button>
            <Button variant="ghost" onClick={() => setError("")}>
              Dismiss
            </Button>
          </div>
        )}
        {projects && (
          <section className="beat-project-list" aria-label="Load project">
            <header>
              <h3>Saved projects</h3>
              <Button variant="ghost" onClick={() => setProjects(null)}>
                Close
              </Button>
            </header>
            {!projects.length && <p>No saved projects yet.</p>}
            {projects.map((p) => (
              <Button
                key={p.id}
                variant="outline"
                onClick={() =>
                  void run(async () => {
                    await store.save();
                    const loaded = await loadBeatProject(p.id);
                    if (!loaded) throw new Error("Project no longer exists");
                    await switchProject(loaded);
                  })
                }
              >
                {p.name} · {new Date(p.updatedAt).toLocaleString()}
              </Button>
            ))}
          </section>
        )}
        <div className="beat-transport">
          <Button
            aria-label={state === "playing" ? "Beat pause" : "Beat play"}
            disabled={!ready}
            onClick={() => void play()}
          >
            {state === "playing" ? <Pause /> : <Play />}
          </Button>
          <Button variant="outline" aria-label="Beat stop" onClick={stop}>
            <Square />
          </Button>
          <BeatPosition engine={engine} active={props.active} />
          <BeatNumber
            label="Beat BPM"
            min={40}
            max={300}
            value={project.bpm}
            onChange={(bpm) => commit((old) => ({ ...old, bpm }))}
          />
          <BeatNumber
            label="Beat bars"
            min={4}
            max={100000}
            value={project.bars}
            onChange={(bars) => commit((old) => ({ ...old, bars: Math.round(bars) }))}
          />
          <label className="beat-field">
            Length
            <select
              aria-label="Bar presets"
              value=""
              onChange={(e) => commit((old) => ({ ...old, bars: Number(e.target.value) }))}
            >
              <option value="">Presets</option>
              {[4, 8, 16, 32, 64, 128].map((n) => (
                <option key={n} value={n}>
                  {n} bars
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            aria-pressed={project.loopRegion.enabled}
            onClick={() =>
              commit((old) => ({
                ...old,
                loopRegion: { ...old.loopRegion, enabled: !old.loopRegion.enabled },
              }))
            }
          >
            Loop
          </Button>
          <Button
            variant="outline"
            aria-pressed={metronome}
            onClick={() => setMetronome(!metronome)}
          >
            Metronome
          </Button>
          <label className="beat-field">
            Snap
            <select
              aria-label="Beat snap"
              value={snap}
              onChange={(e) => setSnap(Number(e.target.value))}
            >
              {SNAP_OPTIONS.map((s) => (
                <option key={s.label} value={s.value / 4}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            aria-label="Beat undo"
            disabled={!store.history.current.canUndo}
            onClick={store.undo}
          >
            <Undo2 />
          </Button>
          <Button
            variant="outline"
            aria-label="Beat redo"
            disabled={!store.history.current.canRedo}
            onClick={store.redo}
          >
            <Redo2 />
          </Button>
        </div>
        <div className="beat-arrangement-tools">
          <div className="beat-actions">
            <Button
              variant={tool === "select" ? "secondary" : "ghost"}
              onClick={() => setTool("select")}
            >
              Select
            </Button>
            <Button
              variant={tool === "split" ? "secondary" : "ghost"}
              onClick={() => setTool("split")}
            >
              Split
            </Button>
            <Button
              variant="outline"
              aria-label="New pattern"
              disabled={!ready}
              onClick={() => newPattern()}
            >
              New pattern
            </Button>
            <Button variant="outline" disabled={!ready} onClick={() => newPattern(true)}>
              New drum pattern
            </Button>
          </div>
          <div className="beat-actions">
            <select
              aria-label="Export range"
              value={loopExport ? "loop" : "song"}
              onChange={(e) => setLoopExport(e.target.value === "loop")}
            >
              <option value="song">Full song</option>
              <option value="loop">Loop region</option>
            </select>
            <Button
              variant="outline"
              aria-label="Export WAV"
              disabled={!!busy || !ready}
              onClick={() => void run(() => exportFile(true))}
            >
              Export WAV
            </Button>
            <Button
              variant="outline"
              disabled={!!busy || !ready}
              onClick={() => void run(() => exportFile(false))}
            >
              Export MIDI
            </Button>
            {busy && <span role="status">{busy}</span>}
          </div>
        </div>
        <div className="beat-main">
          <aside className="beat-library-panel">
            <BeatLibrary
              items={props.items.map((item) =>
                favorites.has(item.id) ? { ...item, favorite: !item.favorite } : item,
              )}
              onAdd={(id) => {
                void addLibrary(id);
              }}
              onPreview={(id) => {
                void preview(id);
              }}
              onFavorite={(id) =>
                setFavorites((old) => {
                  const next = new Set(old);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              filterSourceId={filterSourceId}
            />
            {filterSourceId && (
              <Button variant="ghost" onClick={() => setFilterSourceId(undefined)}>
                Show all sources
              </Button>
            )}
          </aside>
          <div className="beat-playlist">
            <BeatTimeline
              project={project}
              selected={selected}
              onSelect={setSelected}
              onChange={commit}
              snap={snap}
              zoom={zoom}
              onZoom={setZoom}
              getPosition={position}
              onSeek={(beat) => engine?.seek(beat)}
              onDropItem={(id, trackId, beat) => {
                void addLibrary(id, trackId, beat);
              }}
              onOpenMidi={openMidi}
              onClipContext={(clip, x, y) => {
                setSelected(new Set([clip.id]));
                setContext({ clip, x, y });
              }}
              onTrackContext={(track, x, y) => setContext({ track, x, y })}
              tool={tool}
            />
          </div>
        </div>
        <div className="beat-bottom">
          <BeatMixer project={project} commit={commit} engine={engine} active={props.active} />
          <BeatProperties
            project={project}
            clip={project.clips.find((c) => selected.has(c.id))}
            commit={commit}
            position={position}
          />
        </div>
        <BeatContextMenu
          context={context}
          setContext={setContext}
          project={project}
          commit={commit}
          position={position}
          openMidi={openMidi}
          patchClip={patchClip}
          setFilterSourceId={setFilterSourceId}
        />
        {pattern && editorClip && (
          <BeatPianoRoll
            open={props.active && !!editorId}
            onClose={() => setEditorId(null)}
            midi={pattern.midi}
            playing={state === "playing"}
            arrangementClip={editorClip}
            getPosition={position}
            onSeekBeat={(beat) => engine?.seek(beat)}
            busy={false}
            onPlay={() => void play()}
            onDownload={() => downloadMidiClip(pattern.midi, `${pattern.name}.mid`)}
            onChange={updateMidi}
            undo={store.undo}
            redo={store.redo}
            canUndo={store.history.current.canUndo}
            canRedo={store.history.current.canRedo}
            onSave={() => void run(store.save)}
            saved={store.status === "Saved"}
            saving={store.status === "Saving"}
            instrumentLabel={getLoopInstrumentLabel(pattern.midi.instrument ?? "synth")}
            onChooseInstrument={() =>
              props.onChooseInstrument(pattern.midi.instrument ?? "synth", (instrument) => {
                const id = pattern.id;
                commit((old) =>
                  old.patterns[id]
                    ? {
                        ...old,
                        patterns: {
                          ...old.patterns,
                          [id]: {
                            ...old.patterns[id],
                            midi: { ...old.patterns[id].midi, instrument },
                          },
                        },
                      }
                    : old,
                );
              })
            }
            onAudition={(note) => {
              void run(() => auditionMidiNote(pattern.midi, note));
            }}
            onVariation={() => updateMidi(generateMidiVariation(pattern.midi))}
            onNewRhythm={() => updateMidi(generateMidiNewRhythm(pattern.midi))}
            onNewMelody={() => updateMidi(generateMidiNewMelody(pattern.midi))}
            onGenerate={() =>
              updateMidi(
                generateMidiLoop({
                  bpm: project.bpm,
                  bars: pattern.midi.bars,
                  instrument: pattern.midi.instrument,
                }).midi,
              )
            }
            transport={{
              paused: state === "paused",
              loop: project.loopRegion.enabled,
              onStop: stop,
              onLoop: (enabled) =>
                commit((old) => ({ ...old, loopRegion: { ...old.loopRegion, enabled } })),
            }}
          />
        )}
      </section>
    );
  },
);
