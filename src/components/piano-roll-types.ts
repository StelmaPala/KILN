import type { MidiClip, MidiClipNote, MidiTrackName } from "@/lib/audio/midi-file";

export type PianoTool = "draw" | "select" | "delete" | "slice" | "mute" | "paint";
export type PianoRollCanvasProps = {
  midi: MidiClip;
  selected: Set<string>;
  onSelect: (ids: Set<string>) => void;
  onChange: (clip: MidiClip) => void;
  tool: PianoTool;
  snap: number;
  zoomX: number;
  zoomY: number;
  track: MidiTrackName;
  ghost: boolean;
  scalePitches: number[];
  highlightScale: boolean;
  snapScale: boolean;
  fold: boolean;
  chord: number[];
  progress: number;
  onSeek: (position: number) => void;
  onAudition: (note: MidiClipNote) => void;
  onContext: (id: string, x: number, y: number) => void;
  velocityMode: "draw" | "ramp";
};

export type MidiEditorTransport = {
  paused: boolean;
  loop: boolean;
  onStop: () => void;
  onSeek: (position: number) => void;
  onLoop: (loop: boolean) => void;
};
