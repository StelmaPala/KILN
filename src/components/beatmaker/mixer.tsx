import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { BeatProject, BeatTrack } from "@/lib/beatmaker/types";
import type { BeatAudioEngine } from "@/lib/beatmaker/audio-engine";
import { createBeatTrack, deleteBeatTrack, duplicateBeatTrack } from "@/lib/beatmaker/project";

export function BeatNumber({
  label,
  value,
  min = 0,
  max = 100000,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <label className="beat-field">
      {label}
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const n = draft.trim() ? Number(draft) : NaN;
          const next = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : value;
          setDraft(String(next));
          if (next !== value) onChange(next);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}
function Fader({
  label,
  value,
  min = 0,
  max = 1,
  onChange,
  onPreview,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
  onPreview: (n: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const latest = useRef(value);
  const committed = useRef(value);
  useEffect(() => {
    setDraft(value);
    latest.current = value;
    committed.current = value;
  }, [value]);
  const finish = () => {
    if (latest.current !== committed.current) {
      committed.current = latest.current;
      onChange(latest.current);
    }
  };
  return (
    <label className="beat-field">
      {label} <output>{draft.toFixed(2)}</output>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={draft}
        onChange={(e) => {
          const n = Number(e.target.value);
          latest.current = n;
          setDraft(n);
          onPreview(n);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onBlur={finish}
      />
    </label>
  );
}
export function BeatMeter({
  engine,
  trackId,
  active,
}: {
  engine: BeatAudioEngine | null;
  trackId?: string;
  active: boolean;
}) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active || !engine) {
      if (bar.current) bar.current.style.transform = "scaleX(0)";
      return;
    }
    let frame = 0;
    const samples = new Float32Array(2048);
    const tick = () => {
      const analyser = engine.getAnalyser(trackId);
      let peak = 0;
      if (analyser) {
        analyser.getFloatTimeDomainData(samples);
        for (const value of samples) peak = Math.max(peak, Math.abs(value));
      }
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, peak)})`;
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [engine, trackId, active]);
  return (
    <div className="beat-meter" aria-label={trackId ? "Track level" : "Master level"}>
      <div ref={bar} />
    </div>
  );
}
export function BeatPosition({
  engine,
  active,
}: {
  engine: BeatAudioEngine | null;
  active: boolean;
}) {
  const label = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const tick = () => {
      const beat = engine?.getPosition() ?? 0;
      if (label.current)
        label.current.textContent = `${Math.floor(beat / 4) + 1}:${Math.floor(beat % 4) + 1}:${String(Math.floor((beat % 1) * 100)).padStart(2, "0")}`;
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [engine, active]);
  return (
    <output ref={label} className="beat-position" aria-label="Beat position">
      1:1:00
    </output>
  );
}
export function BeatMixer({
  project,
  commit,
  engine,
  active,
}: {
  project: BeatProject;
  commit: (p: BeatProject) => void;
  engine: BeatAudioEngine | null;
  active: boolean;
}) {
  const update = (track: BeatTrack, patch: Partial<BeatTrack>, preview = false) => {
    const next = {
      ...project,
      tracks: project.tracks.map((t) => (t.id === track.id ? { ...t, ...patch } : t)),
    };
    if (preview) engine?.setProject(next);
    else commit(next);
  };
  return (
    <section className="beat-mixer" aria-label="Beat mixer">
      <header>
        <h3>Mixer</h3>
        <Button
          variant="outline"
          onClick={() =>
            commit({
              ...project,
              tracks: [...project.tracks, createBeatTrack(`Track ${project.tracks.length + 1}`)],
            })
          }
        >
          Add track
        </Button>
      </header>
      <div className="beat-strips">
        <div className="beat-strip">
          <strong>Master</strong>
          <BeatMeter engine={engine} active={active} />
          <Fader
            label="Master volume"
            value={project.master.volume}
            onPreview={(volume) =>
              engine?.setProject({ ...project, master: { ...project.master, volume } })
            }
            onChange={(volume) => commit({ ...project, master: { ...project.master, volume } })}
          />
        </div>
        {project.tracks.map((track) => (
          <div className="beat-strip" key={track.id}>
            <input
              aria-label="Track name"
              key={track.name}
              defaultValue={track.name}
              onBlur={(e) => {
                if (e.target.value.trim() && e.target.value !== track.name)
                  update(track, { name: e.target.value.trim() });
              }}
            />
            <BeatMeter engine={engine} trackId={track.id} active={active} />
            <Fader
              label={`${track.name} volume`}
              value={track.volume}
              onPreview={(volume) => update(track, { volume }, true)}
              onChange={(volume) => update(track, { volume })}
            />
            <Fader
              label={`${track.name} pan`}
              min={-1}
              value={track.pan}
              onPreview={(pan) => update(track, { pan }, true)}
              onChange={(pan) => update(track, { pan })}
            />
            <div className="beat-actions">
              <Button
                variant={track.mute ? "secondary" : "outline"}
                aria-pressed={track.mute}
                onClick={() => update(track, { mute: !track.mute })}
              >
                Mute
              </Button>
              <Button
                variant={track.solo ? "secondary" : "outline"}
                aria-pressed={track.solo}
                onClick={() => update(track, { solo: !track.solo })}
              >
                Solo
              </Button>
              <Button variant="ghost" onClick={() => commit(duplicateBeatTrack(project, track.id))}>
                Duplicate
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  if (confirm(`Delete ${track.name} and its clips?`))
                    commit(deleteBeatTrack(project, track.id));
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
