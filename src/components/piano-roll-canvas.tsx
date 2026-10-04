import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { MidiClip, MidiClipNote } from "@/lib/audio/midi-file";
import type { PianoRollCanvasProps } from "./piano-roll-types";
import "./piano-roll.css";

const KEY = 60,
  HEADER = 30,
  VELOCITY = 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const id = (n: MidiClipNote) => n.id!;
const name = (pitch: number) =>
  `${["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][pitch % 12]}${Math.floor(pitch / 12) - 1}`;
type Point = { x: number; y: number; step: number; pitch: number; row: number };
type Gesture = {
  pointer: number;
  element: HTMLCanvasElement;
  kind:
    | "draw"
    | "paint"
    | "move"
    | "left"
    | "right"
    | "select"
    | "delete"
    | "mute"
    | "slice"
    | "velocity"
    | "key"
    | "seek"
    | "idle";
  start: Point;
  last: Point;
  base: MidiClip;
  draft: MidiClip;
  ids: Set<string>;
  selection: Set<string>;
  anchor?: MidiClipNote;
  visited: Set<string>;
  changed: boolean;
  additive: boolean;
  toggle: boolean;
};

/** A bounded canvas surface; scroll extent is represented by one empty spacer. */
export function PianoRollCanvas(props: PianoRollCanvasProps) {
  const latest = useRef(props);
  latest.current = props;
  const root = useRef<HTMLDivElement>(null),
    scroll = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    velocity = useRef<HTMLCanvasElement>(null),
    playhead = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<Gesture | null>(null),
    frame = useRef(0),
    headFrame = useRef(0);
  const renderRef = useRef<() => void>(() => {}),
    headRef = useRef<() => void>(() => {});
  const auditionTime = useRef(0),
    auditionPitch = useRef(-1);
  const [size, setSize] = useState({ width: 600, height: 380 });
  const summaryId = useId();
  const stepWidth = 12 * Math.max(0.2, props.zoomX),
    rowHeight = 18 * Math.max(0.4, props.zoomY);
  const total = Math.max(16, Math.ceil(props.midi.bars) * 16);
  const pitches = useMemo(() => {
    const all = Array.from({ length: 128 }, (_, i) => 127 - i);
    if (!props.fold || !props.scalePitches.length) return all;
    return all.filter((pitch) => props.scalePitches.includes(pitch % 12));
  }, [props.fold, props.scalePitches]);
  const rows = useMemo(() => new Map(pitches.map((p, i) => [p, i])), [pitches]);
  const colors = useRef<Record<string, string>>({});
  const hover = useRef<{ point: Point; alt: boolean } | null>(null);
  const toolCursor =
    props.tool === "delete" ? "not-allowed" : props.tool === "mute" ? "pointer" : "crosshair";
  const cursorAt = (p: Point, alt = false) => {
    if (p.y < HEADER) return p.x < KEY ? "default" : "pointer";
    if (p.x < KEY) return "pointer";
    if (latest.current.tool !== "draw" && latest.current.tool !== "select") return toolCursor;
    const note = hit(p);
    if (!note) return toolCursor;
    if (alt) return "copy";
    const offset = (p.step - note.step) * stepWidth;
    const width = note.durationSteps * stepWidth,
      edge = Math.min(6, width / 4);
    return offset < edge || offset > width - edge ? "ew-resize" : "move";
  };
  const invalidate = () => {
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        renderRef.current();
        headRef.current();
      });
  };
  const snap = (v: number) =>
    latest.current.snap > 0 ? Math.round(v / latest.current.snap) * latest.current.snap : v;
  const minimum = () => (latest.current.snap > 0 ? Math.min(latest.current.snap, total) : 0.0625);
  const pitchSnap = (pitch: number) => {
    pitch = clamp(Math.round(pitch), 0, 127);
    const p = latest.current;
    if (!p.snapScale || !p.scalePitches.length) return pitch;
    for (let d = 0; d < 12; d++)
      for (const candidate of [pitch - d, pitch + d])
        if (candidate >= 0 && candidate <= 127 && p.scalePitches.includes(candidate % 12))
          return candidate;
    return pitch;
  };
  const audition = (note: MidiClipNote) => {
    const now = performance.now();
    if (now - auditionTime.current < 75 && auditionPitch.current === note.pitch) return;
    if (now - auditionTime.current < 45) return;
    auditionTime.current = now;
    auditionPitch.current = note.pitch;
    latest.current.onAudition(note);
  };
  const point = (event: ReactPointerEvent<HTMLCanvasElement>, lane = false): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    const row = clamp(
      Math.floor((y - HEADER + (scroll.current?.scrollTop ?? 0)) / rowHeight),
      0,
      pitches.length - 1,
    );
    return {
      x,
      y,
      row,
      pitch: pitches[row],
      step: clamp((x - KEY + (scroll.current?.scrollLeft ?? 0)) / stepWidth, 0, total),
      ...(lane ? { y: clamp(y, 8, VELOCITY - 8) } : {}),
    };
  };
  const hit = (p: Point, notes = latest.current.midi.notes, lane = false) => {
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      if (n.track !== latest.current.track) continue;
      if (
        lane
          ? Math.abs(n.step - p.step) * stepWidth <= 7
          : n.pitch === p.pitch && p.step >= n.step && p.step <= n.step + n.durationSteps
      )
        return n;
    }
  };
  const context = (element: HTMLCanvasElement | null, width: number, height: number) => {
    if (!element) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * dpr),
      h = Math.round(height * dpr);
    if (element.width !== w || element.height !== h) {
      element.width = w;
      element.height = h;
    }
    const ctx = element.getContext("2d");
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    }
    return ctx;
  };
  headRef.current = () => {
    const ctx = context(playhead.current, size.width, size.height);
    if (!ctx) return;
    const x =
      KEY +
      clamp(latest.current.progress, 0, 1) * total * stepWidth -
      (scroll.current?.scrollLeft ?? 0);
    if (x < KEY || x > size.width) return;
    ctx.fillStyle = colors.current.primary;
    ctx.fillRect(Math.round(x), HEADER, 1.5, size.height - HEADER);
    ctx.beginPath();
    ctx.moveTo(x - 4, HEADER - 7);
    ctx.lineTo(x + 4, HEADER - 7);
    ctx.lineTo(x, HEADER);
    ctx.fill();
  };
  renderRef.current = () => {
    const ctx = context(canvas.current, size.width, size.height),
      vc = context(velocity.current, size.width, VELOCITY);
    if (!ctx || !vc) return;
    const c = colors.current,
      sx = scroll.current?.scrollLeft ?? 0,
      sy = scroll.current?.scrollTop ?? 0;
    const p = latest.current,
      g = gesture.current,
      notes = g?.draft.notes ?? p.midi.notes;
    const selection = g?.ids.size && g.kind !== "select" ? g.ids : p.selected;
    ctx.fillStyle = c.well;
    ctx.fillRect(0, 0, size.width, size.height);
    vc.fillStyle = c.well;
    vc.fillRect(0, 0, size.width, VELOCITY);
    ctx.font = `10px ${c.font}`;
    vc.font = `10px ${c.font}`;
    ctx.save();
    ctx.beginPath();
    ctx.rect(KEY, HEADER, size.width - KEY, size.height - HEADER);
    ctx.clip();
    for (
      let r = Math.max(0, Math.floor(sy / rowHeight));
      r < Math.min(pitches.length, Math.ceil((sy + size.height) / rowHeight));
      r++
    ) {
      const pitch = pitches[r],
        y = HEADER + r * rowHeight - sy;
      ctx.fillStyle = [1, 3, 6, 8, 10].includes(pitch % 12) ? c.well : c.card;
      ctx.fillRect(KEY, y, size.width, rowHeight);
      if (p.highlightScale && p.scalePitches.includes(pitch % 12)) {
        ctx.globalAlpha = 0.07;
        ctx.fillStyle = c.primary;
        ctx.fillRect(KEY, y, size.width, rowHeight);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = c.border;
      ctx.fillRect(KEY, Math.round(y + rowHeight) - 1, size.width, 1);
    }
    let subdivision = p.snap > 0 ? p.snap : 0.25;
    while (subdivision * stepWidth < 10) subdivision *= 2;
    for (
      let step = Math.floor(sx / stepWidth / subdivision) * subdivision;
      step <= Math.min(total, (sx + size.width) / stepWidth);
      step += subdivision
    ) {
      const x = Math.round(KEY + step * stepWidth - sx);
      ctx.globalAlpha = step % 16 === 0 ? 1 : step % 4 === 0 ? 0.7 : 0.35;
      ctx.fillStyle = c.border;
      ctx.fillRect(x, HEADER, 1, size.height);
      ctx.globalAlpha = 1;
      if (step % 4 === 0) {
        vc.fillStyle = c.border;
        vc.fillRect(x, 0, 1, VELOCITY);
      }
    }
    for (const n of notes) {
      if (n.track !== p.track && !p.ghost) continue;
      const r = rows.get(n.pitch);
      if (r === undefined) continue;
      const x = KEY + n.step * stepWidth - sx,
        w = Math.max(3, n.durationSteps * stepWidth - 1),
        y = HEADER + r * rowHeight - sy;
      if (x + w < KEY || x > size.width) continue;
      const active = n.track === p.track,
        selected = selection.has(id(n));
      const fill = selected
        ? c.primary
        : n.track === "melody"
          ? c.primary
          : n.track === "bass"
            ? c.foreground
            : c.mutedForeground;
      if (y + rowHeight >= HEADER && y < size.height) {
        ctx.globalAlpha = !active ? 0.16 : n.muted ? 0.3 : selected ? 1 : 0.72;
        ctx.fillStyle = fill;
        ctx.fillRect(x, y + 2, w, rowHeight - 4);
        ctx.globalAlpha = 1;
        if (selected && active) {
          ctx.strokeStyle = c.foreground;
          ctx.strokeRect(x + 0.5, y + 2.5, w - 1, rowHeight - 5);
        }
        if (active && w > 28 && rowHeight > 13) {
          ctx.fillStyle = c.primaryForeground;
          ctx.fillText(
            `${n.muted ? "× " : ""}${name(n.pitch)}`,
            Math.max(KEY + 2, x + 4),
            y + rowHeight * 0.68,
            w - 6,
          );
        }
      }
      if (active && x >= KEY - 6) {
        vc.globalAlpha = n.muted ? 0.3 : selected ? 1 : 0.65;
        vc.fillStyle = fill;
        const h = clamp(n.velocity, 0, 1) * (VELOCITY - 16);
        vc.fillRect(x, VELOCITY - 8 - h, Math.max(3, Math.min(w, 7)), h);
        vc.globalAlpha = 1;
      }
    }
    if (g?.kind === "select") {
      const x1 = KEY + g.start.step * stepWidth - sx,
        x2 = KEY + g.last.step * stepWidth - sx;
      const y1 = HEADER + Math.min(g.start.row, g.last.row) * rowHeight - sy,
        y2 = HEADER + (Math.max(g.start.row, g.last.row) + 1) * rowHeight - sy;
      ctx.fillStyle = c.primary;
      ctx.globalAlpha = 0.15;
      ctx.fillRect(
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.max(1, Math.abs(x2 - x1)),
        Math.abs(y2 - y1),
      );
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.primary;
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    }
    ctx.restore();
    // Frozen keys and ruler are painted after the scrolling content.
    ctx.fillStyle = c.card;
    ctx.fillRect(0, HEADER, KEY, size.height);
    for (
      let r = Math.max(0, Math.floor(sy / rowHeight));
      r < Math.min(pitches.length, Math.ceil((sy + size.height) / rowHeight));
      r++
    ) {
      const pitch = pitches[r],
        y = HEADER + r * rowHeight - sy;
      if (y + rowHeight < HEADER) continue;
      const black = [1, 3, 6, 8, 10].includes(pitch % 12);
      ctx.fillStyle = black ? c.well : c.muted;
      ctx.fillRect(0, y + 1, black ? KEY - 13 : KEY - 1, rowHeight - 1);
      ctx.fillStyle = c.mutedForeground;
      if (rowHeight >= 13) ctx.fillText(name(pitch), 8, y + rowHeight * 0.68);
    }
    ctx.fillStyle = c.card;
    ctx.fillRect(0, 0, size.width, HEADER);
    ctx.save();
    ctx.beginPath();
    ctx.rect(KEY, 0, size.width - KEY, HEADER);
    ctx.clip();
    // The clip extent is the available whole-bar loop region in this contract.
    ctx.fillStyle = c.primary;
    ctx.globalAlpha = 0.18;
    ctx.fillRect(KEY - sx, 0, total * stepWidth, 5);
    ctx.globalAlpha = 1;
    const barStride = Math.max(1, Math.ceil(36 / (16 * stepWidth)));
    for (let bar = Math.floor(sx / stepWidth / 16); bar < total / 16; bar++) {
      const x = KEY + bar * 16 * stepWidth - sx;
      if (x > size.width) break;
      if (bar % barStride === 0) {
        ctx.fillStyle = c.mutedForeground;
        ctx.fillText(String(bar + 1), x + 5, 21);
        ctx.fillStyle = c.border;
        ctx.fillRect(x, 5, 1, HEADER - 5);
      }
    }
    ctx.restore();
    ctx.fillStyle = c.mutedForeground;
    ctx.fillText("NOTE", 8, 20);
    vc.fillStyle = c.card;
    vc.fillRect(0, 0, KEY, VELOCITY);
    vc.fillStyle = c.mutedForeground;
    vc.fillText("VEL", 8, 20);
    vc.fillText("127", 8, 38);
    vc.fillText("1", 8, VELOCITY - 8);
  };

  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const resize = () => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
      invalidate();
    };
    const theme = () => {
      const style = getComputedStyle(root.current!);
      colors.current = Object.fromEntries(
        [
          "well",
          "card",
          "muted",
          "border",
          "foreground",
          "primary",
          "primaryForeground",
          "mutedForeground",
        ].map((key) => [
          key,
          style
            .getPropertyValue(`--color-${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`)
            .trim() || style.color,
        ]),
      );
      colors.current.font = style.getPropertyValue("--font-mono") || "monospace";
      invalidate();
    };
    theme();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    const mutation = new MutationObserver(theme);
    mutation.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-appearance"],
    });
    const wheel = (event: WheelEvent) => {
      if (event.shiftKey) {
        event.preventDefault();
        element.scrollLeft += (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 18 : 1);
      }
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      mutation.disconnect();
      element.removeEventListener("wheel", wheel);
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(headFrame.current);
      frame.current = 0;
      headFrame.current = 0;
    };
  }, []);
  const cursorRef = useRef(cursorAt);
  cursorRef.current = cursorAt;
  useEffect(() => {
    if (canvas.current && !gesture.current)
      canvas.current.style.cursor = hover.current
        ? cursorRef.current(hover.current.point, hover.current.alt)
        : toolCursor;
  }, [props.tool, props.zoomX, toolCursor]);
  useEffect(() => {
    invalidate();
  }, [
    props.midi,
    props.selected,
    props.track,
    props.ghost,
    props.snap,
    props.highlightScale,
    props.scalePitches,
    stepWidth,
    rowHeight,
    pitches,
    size,
  ]);
  useEffect(() => {
    if (headFrame.current) cancelAnimationFrame(headFrame.current);
    headFrame.current = requestAnimationFrame(() => {
      headFrame.current = 0;
      headRef.current();
    });
  }, [props.progress]);
  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const notes = latest.current.midi.notes.filter((n) => n.track === latest.current.track);
    const center = notes.length ? notes.reduce((sum, n) => sum + n.pitch, 0) / notes.length : 60;
    const row = pitches.reduce(
      (best, pitch, i) => (Math.abs(pitch - center) < Math.abs(pitches[best] - center) ? i : best),
      0,
    );
    element.scrollTop = Math.max(0, row * rowHeight - (element.clientHeight - HEADER) / 2);
    invalidate();
  }, [pitches, props.track, rowHeight]);

  const makeNote = (step: number, pitch: number): MidiClipNote => ({
    id: crypto.randomUUID(),
    track: latest.current.track,
    step: clamp(snap(step), 0, total - minimum()),
    durationSteps: minimum(),
    pitch: pitchSnap(pitch),
    velocity: 0.8,
  });
  const update = (p: Point) => {
    const g = gesture.current;
    if (!g) return;
    const previous = g.last;
    g.last = p;
    if (g.kind === "key") {
      if (p.pitch !== previous.pitch) audition(makeNote(0, p.pitch));
      return;
    }
    if (g.kind === "seek") {
      latest.current.onSeek(p.step / total);
      return;
    }
    if (g.kind === "select") {
      invalidate();
      return;
    }
    if (g.kind === "draw") {
      const duration = clamp(snap(p.step - g.start.step), minimum(), total - g.anchor!.step);
      g.draft = {
        ...g.draft,
        notes: g.draft.notes.map((n) => (g.ids.has(id(n)) ? { ...n, durationSteps: duration } : n)),
      };
    } else if (["move", "left", "right"].includes(g.kind)) {
      const selected = g.base.notes.filter((n) => g.ids.has(id(n)));
      if (!selected.length) return;
      const movedHorizontally = Math.abs(p.step - g.start.step) * stepWidth > 2;
      let delta = movedHorizontally
        ? snap(g.anchor!.step + p.step - g.start.step) - g.anchor!.step
        : 0;
      if (g.kind === "right")
        delta = movedHorizontally
          ? snap(g.anchor!.step + g.anchor!.durationSteps + p.step - g.start.step) -
            (g.anchor!.step + g.anchor!.durationSteps)
          : 0;
      const minStart = selected.reduce((v, n) => Math.min(v, n.step), Infinity);
      const maxEnd = selected.reduce((v, n) => Math.max(v, n.step + n.durationSteps), 0);
      const minDuration = selected.reduce((v, n) => Math.min(v, n.durationSteps), Infinity);
      const minLength = Math.min(minimum(), minDuration);
      delta =
        g.kind === "move"
          ? clamp(delta, -minStart, total - maxEnd)
          : g.kind === "left"
            ? clamp(delta, -minStart, minDuration - minLength)
            : clamp(delta, minLength - minDuration, total - maxEnd);
      const minPitch = selected.reduce((v, n) => Math.min(v, n.pitch), 127),
        maxPitch = selected.reduce((v, n) => Math.max(v, n.pitch), 0);
      const pitchDelta = clamp(p.pitch - g.start.pitch, -minPitch, 127 - maxPitch);
      g.draft = {
        ...g.base,
        notes: g.base.notes.map((n) =>
          !g.ids.has(id(n))
            ? n
            : g.kind === "move"
              ? {
                  ...n,
                  step: n.step + delta,
                  pitch: pitchDelta ? pitchSnap(n.pitch + pitchDelta) : n.pitch,
                }
              : g.kind === "left"
                ? { ...n, step: n.step + delta, durationSteps: n.durationSteps - delta }
                : { ...n, durationSteps: n.durationSteps + delta },
        ),
      };
      const moved = g.draft.notes.find((n) => id(n) === id(g.anchor!));
      if (moved && moved.pitch !== auditionPitch.current) audition(moved);
      g.changed = g.changed || delta !== 0 || (g.kind === "move" && pitchDelta !== 0);
    } else if (g.kind === "paint") {
      const grid = latest.current.snap || 0.25;
      const a = Math.floor(Math.min(previous.step, p.step) / grid),
        b = Math.floor(Math.max(previous.step, p.step) / grid);
      const added: MidiClipNote[] = [];
      for (let cell = a; cell <= b; cell++) {
        const step = cell * grid,
          key = `${step}:${p.pitch}`;
        if (step >= total || g.visited.has(key)) continue;
        g.visited.add(key);
        for (const interval of new Set([0, ...latest.current.chord])) {
          const n = makeNote(step, p.pitch + interval);
          n.durationSteps = Math.min(grid, total - n.step);
          added.push(n);
          g.ids.add(id(n));
        }
      }
      if (added.length) {
        g.draft = { ...g.draft, notes: [...g.draft.notes, ...added] };
        audition(added[0]);
        g.changed = true;
      }
    } else if (g.kind === "delete" || g.kind === "mute") {
      const lo = Math.min(previous.step, p.step),
        hi = Math.max(previous.step, p.step);
      const affected = g.draft.notes.filter(
        (n) =>
          n.track === latest.current.track &&
          n.pitch >= Math.min(previous.pitch, p.pitch) &&
          n.pitch <= Math.max(previous.pitch, p.pitch) &&
          n.step <= hi &&
          n.step + n.durationSteps >= lo &&
          !g.visited.has(id(n)),
      );
      const ids = new Set(affected.map(id));
      affected.forEach((n) => g.visited.add(id(n)));
      if (ids.size) {
        g.draft = {
          ...g.draft,
          notes:
            g.kind === "delete"
              ? g.draft.notes.filter((n) => !ids.has(id(n)))
              : g.draft.notes.map((n) => (ids.has(id(n)) ? { ...n, muted: !n.muted } : n)),
        };
        g.changed = true;
      }
    } else if (g.kind === "velocity") {
      const value = (y: number) => clamp((VELOCITY - 8 - y) / (VELOCITY - 16), 1 / 127, 1);
      const ramp = latest.current.velocityMode === "ramp",
        lo = Math.min(g.start.step, p.step),
        hi = Math.max(g.start.step, p.step);
      const delta = value(p.y) - value(g.start.y);
      const source = ramp || g.ids.size > 1 ? g.base.notes : g.draft.notes;
      g.draft = {
        ...g.base,
        notes: source.map((n) => {
          if (n.track !== latest.current.track) return n;
          if (ramp) {
            if (
              n.step < lo - 0.3 ||
              n.step > hi + 0.3 ||
              (g.selection.size > 0 && !g.selection.has(id(n)))
            )
              return n;
            const t =
              Math.abs(p.step - g.start.step) < 0.001
                ? 0
                : clamp((n.step - g.start.step) / (p.step - g.start.step), 0, 1);
            return { ...n, velocity: value(g.start.y) + t * (value(p.y) - value(g.start.y)) };
          }
          if (g.ids.size > 1)
            return g.ids.has(id(n)) ? { ...n, velocity: clamp(n.velocity + delta, 1 / 127, 1) } : n;
          return n.step >= Math.min(previous.step, p.step) - 7 / stepWidth &&
            n.step <= Math.max(previous.step, p.step) + 7 / stepWidth
            ? { ...n, velocity: value(p.y) }
            : n;
        }),
      };
      g.changed = true;
    }
    invalidate();
  };
  const down = (event: ReactPointerEvent<HTMLCanvasElement>, lane = false) => {
    if (event.button !== 0 || gesture.current) return;
    event.preventDefault();
    root.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = point(event, lane),
      current = latest.current,
      n = hit(p, current.midi.notes, lane);
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const g: Gesture = {
      pointer: event.pointerId,
      element: event.currentTarget,
      kind: "select",
      start: p,
      last: p,
      base: current.midi,
      draft: current.midi,
      ids: new Set(),
      selection: new Set(current.selected),
      anchor: n,
      visited: new Set(),
      changed: false,
      additive,
      toggle: event.ctrlKey || event.metaKey,
    };
    gesture.current = g;
    if (!lane && p.x < KEY && p.y < HEADER) {
      g.kind = "idle";
      return;
    }
    if (!lane && p.x < KEY) {
      g.kind = "key";
      audition({ ...makeNote(0, p.pitch), pitch: p.pitch });
      return;
    }
    if (!lane && p.y < HEADER) {
      g.kind = "seek";
      current.onSeek(p.step / total);
      return;
    }
    if (lane) {
      if (p.x < KEY) {
        gesture.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
        return;
      }
      g.kind = "velocity";
      g.ids =
        n && current.selected.has(id(n))
          ? new Set(
              current.midi.notes
                .filter((note) => note.track === current.track && current.selected.has(id(note)))
                .map(id),
            )
          : new Set(n ? [id(n)] : []);
      update(p);
      return;
    }
    if (current.tool === "delete" || current.tool === "mute") {
      g.kind = current.tool;
      update(p);
      return;
    }
    if (current.tool === "slice") {
      g.kind = "slice";
      const cut = snap(p.step);
      if (n && cut > n.step && cut < n.step + n.durationSteps) {
        g.draft = {
          ...current.midi,
          notes: current.midi.notes.flatMap((note) =>
            note === n
              ? [
                  { ...n, durationSteps: cut - n.step },
                  {
                    ...n,
                    id: crypto.randomUUID(),
                    step: cut,
                    durationSteps: n.step + n.durationSteps - cut,
                  },
                ]
              : [note],
          ),
        };
        g.changed = true;
      }
      invalidate();
      return;
    }
    if (current.tool === "paint") {
      g.kind = "paint";
      update(p);
      return;
    }
    if (n) {
      const selected = additive
        ? new Set(current.selected)
        : current.selected.has(id(n))
          ? new Set(current.selected)
          : new Set<string>();
      if (g.toggle && selected.has(id(n))) selected.delete(id(n));
      else selected.add(id(n));
      current.onSelect(selected);
      if (!selected.has(id(n))) {
        g.kind = "idle";
        invalidate();
        return;
      }
      g.ids = new Set(
        current.midi.notes
          .filter((note) => note.track === current.track && selected.has(id(note)))
          .map(id),
      );
      const localX = (p.step - n.step) * stepWidth,
        width = n.durationSteps * stepWidth,
        edge = Math.min(6, width / 4);
      g.kind = localX < edge ? "left" : localX > width - edge ? "right" : "move";
      if (event.altKey) {
        const copies = current.midi.notes
          .filter((note) => g.ids.has(id(note)))
          .map((note) => ({ ...note, id: crypto.randomUUID() }));
        const source = current.midi.notes.filter((note) => g.ids.has(id(note)));
        g.anchor = copies[source.findIndex((note) => id(note) === id(n))];
        g.ids = new Set(copies.map(id));
        g.base = { ...current.midi, notes: [...current.midi.notes, ...copies] };
        g.draft = g.base;
        g.kind = "move";
        g.changed = true;
        current.onSelect(g.ids);
      }
      audition(n);
      invalidate();
      return;
    }
    if (current.tool === "select" || additive) {
      if (!additive) current.onSelect(new Set());
      invalidate();
      return;
    }
    g.kind = "draw";
    const added = [...new Set([0, ...current.chord])].map((interval) =>
      makeNote(p.step, p.pitch + interval),
    );
    g.anchor = added[0];
    g.ids = new Set(added.map(id));
    g.start.step = g.anchor.step;
    g.draft = { ...current.midi, notes: [...current.midi.notes, ...added] };
    g.changed = true;
    current.onSelect(new Set(g.ids));
    audition(added[0]);
    invalidate();
  };
  const finish = (cancel = false) => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    g.element.style.cursor = g.element === velocity.current ? "crosshair" : cursorAt(g.last);
    if (g.element.hasPointerCapture(g.pointer)) g.element.releasePointerCapture(g.pointer);
    if (cancel) latest.current.onSelect(g.selection);
    else if (g.kind === "select") {
      const selected = g.additive ? new Set(g.selection) : new Set<string>();
      for (const n of g.base.notes) {
        const row = rows.get(n.pitch);
        if (row === undefined || n.track !== latest.current.track) continue;
        if (
          n.step + n.durationSteps >= Math.min(g.start.step, g.last.step) &&
          n.step <= Math.max(g.start.step, g.last.step) &&
          row >= Math.min(g.start.row, g.last.row) &&
          row <= Math.max(g.start.row, g.last.row)
        ) {
          if (g.toggle && selected.has(id(n))) selected.delete(id(n));
          else selected.add(id(n));
        }
      }
      latest.current.onSelect(selected);
    } else if (g.changed) {
      latest.current.onChange(g.draft);
      if (g.kind === "delete")
        latest.current.onSelect(
          new Set([...latest.current.selected].filter((key) => !g.visited.has(key))),
        );
      else if (g.kind === "paint") latest.current.onSelect(new Set(g.ids));
    }
    invalidate();
  };
  const handlers = (lane = false) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      down(e, lane);
      const kind = gesture.current?.kind;
      if (kind)
        e.currentTarget.style.cursor =
          kind === "left" || kind === "right"
            ? "ew-resize"
            : kind === "move"
              ? e.altKey
                ? "copy"
                : "grabbing"
              : lane
                ? "crosshair"
                : cursorAt(point(e), e.altKey);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const p = point(e, lane);
      if (gesture.current?.pointer === e.pointerId) update(p);
      else if (!gesture.current) {
        if (!lane) hover.current = { point: p, alt: e.altKey };
        e.currentTarget.style.cursor = lane
          ? p.x < KEY
            ? "default"
            : "crosshair"
          : cursorAt(p, e.altKey);
      }
    },
    onPointerLeave: () => {
      if (!lane) hover.current = null;
    },
    onPointerUp: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (gesture.current?.pointer === e.pointerId) {
        update(point(e, lane));
        finish();
      }
    },
    onPointerCancel: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (gesture.current?.pointer === e.pointerId) finish(true);
    },
    onLostPointerCapture: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (gesture.current?.pointer === e.pointerId) finish(true);
    },
  });
  return (
    <div
      ref={root}
      className="piano-roll-viewport"
      data-testid="piano-roll-viewport"
      tabIndex={0}
      aria-describedby={summaryId}
      onKeyDown={(event) => {
        if (event.key === "Escape" && gesture.current) {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        }
      }}
    >
      <div ref={scroll} className="piano-roll-scroll" onScroll={invalidate}>
        <div className="piano-roll-surface" style={{ width: size.width, height: size.height }}>
          <canvas
            ref={canvas}
            role="img"
            aria-label="Piano Roll"
            data-testid="piano-roll-canvas"
            style={{ width: size.width, height: size.height }}
            {...handlers()}
            onContextMenu={(event) => {
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              const row = clamp(
                Math.floor(
                  (event.clientY - rect.top - HEADER + (scroll.current?.scrollTop ?? 0)) /
                    rowHeight,
                ),
                0,
                pitches.length - 1,
              );
              const n = hit({
                x: event.clientX - rect.left,
                y: event.clientY - rect.top,
                row,
                pitch: pitches[row],
                step:
                  (event.clientX - rect.left - KEY + (scroll.current?.scrollLeft ?? 0)) / stepWidth,
              });
              if (n && event.clientX - rect.left >= KEY && event.clientY - rect.top >= HEADER)
                latest.current.onContext(id(n), event.clientX, event.clientY);
            }}
          />
          <canvas
            ref={playhead}
            className="piano-roll-playhead"
            aria-hidden="true"
            style={{ width: size.width, height: size.height }}
          />
        </div>
        <div
          aria-hidden="true"
          style={{
            width: Math.max(size.width, KEY + total * stepWidth),
            height: Math.max(size.height, HEADER + pitches.length * rowHeight),
            marginTop: -size.height,
            pointerEvents: "none",
          }}
        />
      </div>
      <canvas
        ref={velocity}
        className="piano-roll-velocity"
        role="img"
        aria-label="Note velocities"
        data-testid="velocity-canvas"
        style={{ width: size.width }}
        {...handlers(true)}
      />
      <span id={summaryId} className="piano-roll-summary">
        {props.midi.notes.length} notes. {props.midi.bars} bars. Active track: {props.track}.{" "}
        {props.selected.size} selected. Drag to edit; Shift or Control to select multiple; Alt-drag
        to duplicate. Escape cancels the current gesture.
      </span>
    </div>
  );
}
