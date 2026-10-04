import type { BeatProject, BeatLibraryItem, BeatClip, BeatTrack } from "@/lib/beatmaker/types";

export type BeatTimelineProps = {
  project: BeatProject;
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onChange: (project: BeatProject) => void;
  snap: number;
  zoom: number;
  onZoom: (zoom: number) => void;
  getPosition: () => number;
  onSeek: (beat: number) => void;
  onDropItem: (id: string, trackId: string | undefined, beat: number) => void;
  onOpenMidi: (clipId: string) => void;
  onClipContext: (clip: BeatClip, x: number, y: number) => void;
  onTrackContext: (track: BeatTrack, x: number, y: number) => void;
  tool: "select" | "split";
};
export type BeatLibraryProps = {
  items: BeatLibraryItem[];
  onAdd: (id: string) => void;
  onPreview: (id: string) => void;
  onFavorite: (id: string) => void;
  filterSourceId?: string;
};
