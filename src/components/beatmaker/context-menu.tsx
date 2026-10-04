import { Button } from "@/components/ui/button";
import type { BeatClip, BeatTrack, BeatProject } from "@/lib/beatmaker/types";
import {
  deleteBeatClips,
  deleteBeatTrack,
  duplicateBeatClips,
  duplicateBeatTrack,
  makeBeatUnique,
  splitBeatClips,
} from "@/lib/beatmaker/project";
export type BeatContext = { clip?: BeatClip; track?: BeatTrack; x: number; y: number };
export function BeatContextMenu({
  context,
  setContext,
  project,
  commit,
  position,
  openMidi,
  patchClip,
  setFilterSourceId,
}: {
  context: BeatContext | null;
  setContext: (value: BeatContext | null) => void;
  project: BeatProject;
  commit: (change: BeatProject | ((old: BeatProject) => BeatProject)) => void;
  position: () => number;
  openMidi: (id: string) => void;
  patchClip: (clip: BeatClip, patch: Partial<BeatClip>) => void;
  setFilterSourceId: (id: string) => void;
}) {
  return (
    <>
      {context && (
        <>
          <div className="beat-menu-dismiss" onClick={() => setContext(null)} />
          <div
            className="beat-context"
            role="menu"
            style={{
              left: Math.min(context.x, window.innerWidth - 230),
              top: Math.min(context.y, window.innerHeight - 400),
            }}
            onClick={() => setContext(null)}
          >
            {context.clip &&
              (() => {
                const clip = context.clip;
                return (
                  <>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => {
                        const name = prompt("Clip name", clip.name);
                        if (name?.trim()) patchClip(clip, { name: name.trim() });
                      }}
                    >
                      Rename
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => commit((old) => duplicateBeatClips(old, new Set([clip.id])))}
                    >
                      Duplicate
                    </Button>
                    {clip.type === "midi" && (
                      <>
                        <Button role="menuitem" variant="ghost" onClick={() => openMidi(clip.id)}>
                          Open Piano Roll
                        </Button>
                        <Button
                          role="menuitem"
                          variant="ghost"
                          onClick={() => commit((old) => makeBeatUnique(old, clip.id))}
                        >
                          Make unique
                        </Button>
                      </>
                    )}
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() =>
                        commit((old) => splitBeatClips(old, new Set([clip.id]), position()))
                      }
                    >
                      Split at cursor
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => patchClip(clip, { loop: !clip.loop })}
                    >
                      Toggle loop
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => patchClip(clip, { muted: !clip.muted })}
                    >
                      {clip.muted ? "Unmute" : "Mute"}
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() =>
                        setFilterSourceId(project.assets[clip.sourceId]?.libraryId ?? clip.sourceId)
                      }
                    >
                      Show in library
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => commit((old) => deleteBeatClips(old, new Set([clip.id])))}
                    >
                      Delete
                    </Button>
                  </>
                );
              })()}
            {context.track &&
              (() => {
                const track = context.track;
                const update = (patch: Partial<BeatTrack>) =>
                  commit((old) => ({
                    ...old,
                    tracks: old.tracks.map((t) => (t.id === track.id ? { ...t, ...patch } : t)),
                  }));
                return (
                  <>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => {
                        const name = prompt("Track name", track.name);
                        if (name?.trim()) update({ name: name.trim() });
                      }}
                    >
                      Rename
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => commit((old) => duplicateBeatTrack(old, track.id))}
                    >
                      Duplicate
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => update({ mute: !track.mute })}
                    >
                      Toggle mute
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => update({ solo: !track.solo })}
                    >
                      Toggle solo
                    </Button>
                    <Button
                      role="menuitem"
                      variant="ghost"
                      onClick={() => {
                        if (confirm(`Delete ${track.name} and its clips?`))
                          commit((old) => deleteBeatTrack(old, track.id));
                      }}
                    >
                      Delete
                    </Button>
                  </>
                );
              })()}
          </div>
        </>
      )}
    </>
  );
}
