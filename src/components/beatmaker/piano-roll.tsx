import { useEffect, useState, type ComponentProps } from "react";
import { PianoRollEditor } from "../piano-roll-editor";
import type { BeatClip } from "@/lib/beatmaker/types";

import { patternProgress, patternSeekBeat } from "./pattern-position";

type Props = Omit<ComponentProps<typeof PianoRollEditor>, "progress" | "transport"> & {
  arrangementClip: BeatClip;
  getPosition: () => number;
  onSeekBeat: (beat: number) => void;
  transport: Omit<NonNullable<ComponentProps<typeof PianoRollEditor>["transport"]>, "onSeek">;
};

// Only this editor subtree refreshes during playback. Mixer and workspace state stay untouched.
export function BeatPianoRoll({
  arrangementClip,
  getPosition,
  onSeekBeat,
  transport,
  ...editor
}: Props) {
  const length = editor.midi.bars * 4;
  const { open } = editor;
  const { start, duration, offset, loop } = arrangementClip;
  const [progress, setProgress] = useState(() =>
    patternProgress(arrangementClip, length, getPosition()),
  );
  useEffect(() => {
    if (!open) return;
    let frame = 0;
    let previous = -Infinity;
    const mapping = { start, duration, offset, loop };
    const tick = (time: number) => {
      // RAF follows visibility; cap React updates at 30 Hz and retain paused seek updates.
      if (time - previous >= 1000 / 30) {
        previous = time;
        const next = patternProgress(mapping, length, getPosition());
        setProgress((old) => (old === next ? old : next));
      }
      frame = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [open, start, duration, offset, loop, length, getPosition]);
  return (
    <PianoRollEditor
      {...editor}
      progress={progress}
      transport={{
        ...transport,
        onSeek: (fraction) => {
          const beat = patternSeekBeat(arrangementClip, length, fraction, getPosition());
          onSeekBeat(beat);
          setProgress(patternProgress(arrangementClip, length, beat));
        },
      }}
    />
  );
}
