import { Button } from "@/components/ui/button";
import type { BeatClip, BeatProject } from "@/lib/beatmaker/types";
import { newBeatId } from "@/lib/beatmaker/project";
import { BeatNumber } from "./mixer";

export function BeatProperties({
  project,
  clip,
  commit,
  position,
}: {
  project: BeatProject;
  clip?: BeatClip;
  commit: (p: BeatProject) => void;
  position: () => number;
}) {
  const update = (patch: Partial<BeatClip>) => {
    if (clip)
      commit({
        ...project,
        clips: project.clips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)),
      });
  };
  return (
    <section className="beat-properties" aria-label="Clip properties">
      <h3>{clip ? clip.name : "Arrangement"}</h3>
      {clip && (
        <>
          <label className="beat-field">
            Clip name
            <input
              key={clip.id + clip.name}
              defaultValue={clip.name}
              onBlur={(e) => {
                if (e.target.value.trim() && e.target.value !== clip.name)
                  update({ name: e.target.value.trim() });
              }}
            />
          </label>
          <div className="beat-fields">
            <BeatNumber
              label="Start beat"
              value={clip.start}
              step={0.25}
              onChange={(start) => update({ start })}
            />
            <BeatNumber
              label="Duration beats"
              value={clip.duration}
              min={0.0625}
              step={0.25}
              onChange={(duration) => update({ duration })}
            />
            <BeatNumber
              label="Source offset"
              value={clip.offset}
              step={0.25}
              onChange={(offset) => update({ offset })}
            />
            <BeatNumber
              label="Clip gain"
              value={clip.gain}
              max={2}
              step={0.01}
              onChange={(gain) => update({ gain })}
            />
            {clip.type === "audio" ? (
              <BeatNumber
                label="Audio pitch"
                min={-48}
                max={48}
                value={clip.pitch}
                onChange={(pitch) => update({ pitch })}
              />
            ) : (
              <>
                <BeatNumber
                  label="Transpose"
                  min={-48}
                  max={48}
                  value={clip.transpose}
                  onChange={(transpose) => update({ transpose })}
                />
                <BeatNumber
                  label="Velocity scale"
                  max={2}
                  step={0.01}
                  value={clip.velocity}
                  onChange={(velocity) => update({ velocity })}
                />
              </>
            )}
          </div>
          <div className="beat-actions">
            <Button
              variant="outline"
              aria-pressed={clip.muted}
              onClick={() => update({ muted: !clip.muted })}
            >
              {clip.muted ? "Unmute" : "Mute"}
            </Button>
            <Button
              variant="outline"
              aria-pressed={clip.loop}
              onClick={() => update({ loop: !clip.loop })}
            >
              Loop clip
            </Button>
          </div>
          {clip.type === "audio" && (
            <p className="beat-hint">Stretch: Original. Pitch-preserving stretch is planned.</p>
          )}
        </>
      )}
      <h3>Loop region</h3>
      <div className="beat-fields">
        <BeatNumber
          label="Loop start bar"
          min={1}
          max={project.loopRegion.end / 4 + 0.99}
          step={0.25}
          value={project.loopRegion.start / 4 + 1}
          onChange={(n) =>
            commit({
              ...project,
              loopRegion: {
                ...project.loopRegion,
                start: Math.min(project.loopRegion.end - 0.0625, (n - 1) * 4),
              },
            })
          }
        />
        <BeatNumber
          label="Loop end bar"
          min={project.loopRegion.start / 4 + 1.015625}
          max={100001}
          step={0.25}
          value={project.loopRegion.end / 4 + 1}
          onChange={(n) =>
            commit({ ...project, loopRegion: { ...project.loopRegion, end: (n - 1) * 4 } })
          }
        />
      </div>
      <header>
        <h3>Markers</h3>
        <Button
          variant="outline"
          onClick={() =>
            commit({
              ...project,
              markers: [
                ...project.markers,
                { id: newBeatId(), name: `Marker ${project.markers.length + 1}`, beat: position() },
              ],
            })
          }
        >
          Add marker
        </Button>
      </header>
      {project.markers.map((marker) => (
        <div className="beat-marker-row" key={marker.id}>
          <input
            aria-label="Marker name"
            defaultValue={marker.name}
            key={marker.name}
            onBlur={(e) => {
              if (e.target.value.trim())
                commit({
                  ...project,
                  markers: project.markers.map((m) =>
                    m.id === marker.id ? { ...m, name: e.target.value.trim() } : m,
                  ),
                });
            }}
          />
          <BeatNumber
            label="Marker bar"
            min={1}
            step={0.25}
            value={marker.beat / 4 + 1}
            onChange={(n) =>
              commit({
                ...project,
                markers: project.markers.map((m) =>
                  m.id === marker.id ? { ...m, beat: (n - 1) * 4 } : m,
                ),
              })
            }
          />
          <Button
            variant="ghost"
            onClick={() =>
              commit({ ...project, markers: project.markers.filter((m) => m.id !== marker.id) })
            }
          >
            Delete
          </Button>
        </div>
      ))}
    </section>
  );
}
