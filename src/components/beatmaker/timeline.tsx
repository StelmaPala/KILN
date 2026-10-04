import { useEffect, useId, useRef, useState } from "react";
import type { BeatClip, BeatProject } from "@/lib/beatmaker/types";
import type { BeatTimelineProps } from "./types";
import "./timeline.css";

const HEADER = 150,
  RULER = 56,
  ROW = 68;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
// Offsets are source beats; audio consumes source time at its pitched rate.
const sourceRate = (clip: BeatClip) => (clip.type === "audio" ? 2 ** (clip.pitch / 12) : 1);
type Point = { x: number; y: number; beat: number; row: number };
type Gesture = {
  kind: "move" | "left" | "right" | "box" | "marker" | "loop-start" | "loop-end" | "seek";
  start: Point;
  last: Point;
  base: BeatProject;
  draft: BeatProject;
  ids: Set<string>;
  initial: Set<string>;
  anchor?: BeatClip;
  marker?: string;
  changed: boolean;
  duplicate: boolean;
};

/** Only the viewport is rasterized. The spacer represents the entire arrangement. */
export function BeatTimeline(props: BeatTimelineProps) {
  const latest = useRef(props);
  latest.current = props;
  const root = useRef<HTMLDivElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    head = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<Gesture | null>(null),
    dirty = useRef(true);
  const [size, setSize] = useState({ width: 800, height: 396 });
  const summary = useId();
  const px = 32 * Math.max(0.125, props.zoom);
  const bar = (props.project.timeSignature[0] * 4) / props.project.timeSignature[1];
  const total = Math.max(
    props.project.bars * bar,
    ...props.project.clips.map((c) => c.start + c.duration),
    4,
  );
  const snap = (n: number) =>
    latest.current.snap > 0 ? Math.round(n / latest.current.snap) * latest.current.snap : n;
  const point = (e: { clientX: number; clientY: number }): Point => {
    const r = canvas.current!.getBoundingClientRect();
    const x = e.clientX - r.left,
      y = e.clientY - r.top;
    return {
      x,
      y,
      beat: Math.max(0, (x - HEADER + (scroll.current?.scrollLeft || 0)) / px),
      row: Math.floor((y - RULER + (scroll.current?.scrollTop || 0)) / ROW),
    };
  };
  const hit = (p: Point) =>
    p.x >= HEADER && p.y >= RULER
      ? [...latest.current.project.clips]
          .reverse()
          .find(
            (c) =>
              c.trackId === latest.current.project.tracks[p.row]?.id &&
              p.beat >= c.start &&
              p.beat <= c.start + c.duration,
          )
      : undefined;
  const commit = (p: BeatProject) => latest.current.onChange({ ...p, updatedAt: Date.now() });
  const finish = (cancel = false) => {
    const g = gesture.current;
    gesture.current = null;
    if (g && !cancel) {
      if (g.changed) commit(g.draft);
      if (g.kind === "box" || (g.duplicate && g.changed)) latest.current.onSelect(g.ids);
    }
    dirty.current = true;
  };
  const draw = useRef<() => void>(() => {});
  draw.current = () => {
    const el = canvas.current,
      sc = scroll.current;
    if (!el || !sc) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const setup = (c: HTMLCanvasElement) => {
      const w = Math.round(size.width * dpr),
        h = Math.round(size.height * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    };
    setup(el);
    const styles = getComputedStyle(el),
      color = (key: string) => styles.getPropertyValue(`--color-${key}`).trim();
    const fg = color("foreground"),
      muted = color("muted-foreground"),
      border = color("border"),
      accent = color("primary");
    const g = gesture.current,
      p = g?.draft || latest.current.project,
      selected = g?.ids || latest.current.selected;
    const sx = sc.scrollLeft,
      sy = sc.scrollTop,
      x = (b: number) => HEADER + b * px - sx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = color("well");
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.save();
    ctx.beginPath();
    ctx.rect(HEADER, RULER, size.width - HEADER, size.height - RULER);
    ctx.clip();
    const stride = Math.max(1, Math.ceil(24 / (bar * px))) * bar;
    const onGrid = (beat: number, step: number) =>
      Math.abs(beat / step - Math.round(beat / step)) < 1e-7;
    const grid = (step: number, opacity: number, skip: (beat: number) => boolean) => {
      ctx.fillStyle = border;
      ctx.globalAlpha = opacity;
      const end = (sx + Math.max(0, size.width - HEADER)) / px;
      for (let index = Math.ceil(sx / px / step); index * step <= end; index++) {
        const beat = index * step;
        if (!skip(beat)) ctx.fillRect(Math.round(x(beat)), RULER, 1, size.height);
      }
      ctx.globalAlpha = 1;
    };
    const beatStep = 4 / p.timeSignature[1];
    const snapStep = latest.current.snap;
    if (snapStep > 0 && snapStep < beatStep && snapStep * px >= 8)
      grid(snapStep, 0.3, (beat) => onGrid(beat, beatStep) || onGrid(beat, bar));
    if (beatStep * px >= 8) grid(beatStep, 0.6, (beat) => onGrid(beat, bar));
    for (let beat = Math.floor(sx / px / stride) * stride; x(beat) < size.width; beat += stride) {
      ctx.fillStyle = border;
      ctx.fillRect(Math.round(x(beat)), RULER, 1, size.height);
    }
    p.tracks.forEach((t, i) => {
      const y = RULER + i * ROW - sy;
      if (y + ROW < RULER || y > size.height) return;
      ctx.fillStyle = border;
      ctx.fillRect(HEADER, y + ROW - 1, size.width, 1);
    });
    const rows = new Map(p.tracks.map((t, i) => [t.id, i]));
    for (const c of p.clips) {
      const row = rows.get(c.trackId);
      if (row === undefined) continue;
      const left = x(c.start),
        width = c.duration * px,
        y = RULER + row * ROW - sy + 5;
      if (left + width < HEADER || left > size.width || y + 58 < RULER || y > size.height) continue;
      ctx.save();
      ctx.globalAlpha = c.muted ? 0.45 : 1;
      ctx.fillStyle = color(selected.has(c.id) ? "accent" : "card");
      ctx.fillRect(left, y, width, 58);
      ctx.strokeStyle = selected.has(c.id) ? accent : border;
      ctx.strokeRect(left + 0.5, y + 0.5, width - 1, 57);
      ctx.beginPath();
      ctx.rect(
        Math.max(HEADER, left + 3),
        y + 2,
        Math.max(0, Math.min(size.width, left + width - 3) - Math.max(HEADER, left + 3)),
        54,
      );
      ctx.clip();
      ctx.fillStyle = fg;
      ctx.fillText(
        `${c.type === "midi" ? "\u266a " : p.tracks[row].type === "drums" ? "DRUM - " : ""}${c.name}${c.loop ? " - LOOP" : ""}`,
        left + 7,
        y + 15,
      );
      ctx.fillStyle = muted;
      const asset = p.assets[c.sourceId],
        midi = p.patterns[c.sourceId]?.midi;
      const sourceLength = midi ? midi.bars * 4 : asset ? (asset.duration * p.bpm) / 60 : 0;
      const rate = sourceRate(c);
      if (midi && sourceLength > 0) {
        const firstCycle = c.loop
          ? Math.floor((c.offset + Math.max(0, (HEADER - left) / px)) / sourceLength)
          : 0;
        const lastCycle = c.loop
          ? Math.ceil((c.offset + Math.min(c.duration, (size.width - left) / px)) / sourceLength)
          : 0;
        for (let cycle = firstCycle; cycle <= lastCycle; cycle++)
          for (const n of midi.notes) {
            if (n.muted) continue;
            const start = n.step / 4 + cycle * sourceLength - c.offset;
            if (start + n.durationSteps / 4 < 0 || start > c.duration) continue;
            ctx.fillRect(
              left + start * px,
              y + 24 + ((127 - n.pitch) / 127) * 25,
              Math.max(2, (n.durationSteps / 4) * px),
              2,
            );
          }
      } else if (asset && sourceLength > 0) {
        for (
          let screen = Math.max(HEADER, left);
          screen < Math.min(size.width, left + width);
          screen += 3
        ) {
          let source = c.offset + ((screen - left) / px) * rate;
          if (c.loop) source = ((source % sourceLength) + sourceLength) % sourceLength;
          if (source >= sourceLength) continue;
          const peak = Math.abs(
            asset.peaks[
              Math.min(
                asset.peaks.length - 1,
                Math.floor((source / sourceLength) * asset.peaks.length),
              )
            ] || 0,
          );
          ctx.fillRect(screen, y + 40 - peak * 13, 1, Math.max(1, peak * 26));
        }
      }
      if (!c.loop && sourceLength > 0 && c.offset + c.duration * rate > sourceLength) {
        const silent = left + (Math.max(0, sourceLength - c.offset) / rate) * px;
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = border;
        ctx.fillRect(silent, y + 20, width, 35);
        ctx.fillStyle = fg;
        ctx.fillText("SILENCE", silent + 5, y + 42);
      }
      ctx.restore();
    }
    if (g?.kind === "box") {
      const bx = x(Math.min(g.start.beat, g.last.beat)),
        by = RULER + Math.min(g.start.row, g.last.row) * ROW - sy;
      ctx.strokeStyle = accent;
      ctx.strokeRect(
        bx,
        by,
        Math.abs(g.start.beat - g.last.beat) * px,
        (Math.abs(g.start.row - g.last.row) + 1) * ROW,
      );
    }
    ctx.restore();
    ctx.fillStyle = color("card");
    ctx.fillRect(0, 0, HEADER, size.height);
    p.tracks.forEach((t, i) => {
      const y = RULER + i * ROW - sy;
      if (y + ROW <= RULER || y >= size.height) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, Math.max(RULER, y), HEADER, Math.min(ROW, y + ROW - RULER));
      ctx.clip();
      ctx.fillStyle = fg;
      ctx.font = '12px "Figtree", sans-serif';
      let name = t.name;
      if (ctx.measureText(name).width > 128) {
        while (name.length && ctx.measureText(name + "...").width > 128) name = name.slice(0, -1);
        name += "...";
      }
      ctx.fillText(name, 10, y + 22);
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = muted;
      ctx.fillText(t.type.toUpperCase(), 10, y + 47);
      for (const [label, active, xx] of [
        ["M", t.mute, 88],
        ["S", t.solo, 118],
      ] as const) {
        ctx.fillStyle = active ? accent : color("muted");
        ctx.fillRect(xx, y + 32, 26, 26);
        ctx.fillStyle = active ? color("primary-foreground") : fg;
        ctx.fillText(label, xx + 9, y + 49);
      }
      ctx.fillStyle = border;
      ctx.fillRect(0, y + ROW - 1, HEADER, 1);
      ctx.restore();
    });
    ctx.fillStyle = color("card");
    ctx.fillRect(0, 0, size.width, RULER);
    ctx.save();
    ctx.beginPath();
    ctx.rect(HEADER, 0, size.width - HEADER, RULER);
    ctx.clip();
    const loop = p.loopRegion;
    ctx.globalAlpha = loop.enabled ? 0.3 : 0.12;
    ctx.fillStyle = accent;
    ctx.fillRect(x(loop.start), 0, (loop.end - loop.start) * px, 12);
    ctx.globalAlpha = 1;
    for (const b of [loop.start, loop.end]) ctx.fillRect(x(b) - 3, 0, 6, 13);
    ctx.fillStyle = muted;
    ctx.font = '10px "IBM Plex Mono", monospace';
    for (let b = Math.floor(sx / px / stride) * stride; x(b) < size.width; b += stride) {
      ctx.fillText(String(Math.round(b / bar) + 1), x(b) + 4, 29);
      ctx.fillRect(x(b), 32, 1, 5);
    }
    p.markers.forEach((m) => {
      ctx.fillStyle = accent;
      ctx.fillRect(x(m.beat), 37, 2, 17);
      ctx.fillText(m.name, x(m.beat) + 5, 49);
    });
    ctx.restore();
    ctx.fillStyle = muted;
    ctx.fillText("TRACK / BARS", 10, 29);
    ctx.fillStyle = border;
    ctx.fillRect(HEADER - 1, 0, 1, size.height);
    ctx.fillRect(0, RULER - 1, size.width, 1);
    if (!p.tracks.length) {
      ctx.fillStyle = muted;
      ctx.fillText("Drop a sound here to create a track", HEADER + 20, RULER + 40);
    }
  };
  useEffect(() => {
    const el = scroll.current!;
    const ro = new ResizeObserver(() => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
      dirty.current = true;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    dirty.current = true;
  });
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      if (dirty.current) {
        dirty.current = false;
        draw.current();
      }
      const c = head.current,
        sc = scroll.current;
      if (c && sc) {
        const dpr = Math.min(devicePixelRatio || 1, 2),
          w = sc.clientWidth,
          h = sc.clientHeight;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const x =
            HEADER +
            latest.current.getPosition() * 32 * Math.max(0.125, latest.current.zoom) -
            sc.scrollLeft;
          if (x >= HEADER && x <= w) {
            ctx.fillStyle = getComputedStyle(c).getPropertyValue("--color-primary");
            ctx.fillRect(Math.round(x), 13, 2, h - 13);
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      const sc = scroll.current!;
      e.preventDefault();
      if (e.ctrlKey || e.altKey) {
        const local = Math.max(
          0,
          e.clientX - canvas.current!.getBoundingClientRect().left - HEADER,
        );
        const old = Math.max(0.125, latest.current.zoom),
          next = clamp(old * Math.exp(-e.deltaY * 0.002), 0.125, 8);
        const target = ((sc.scrollLeft + local) * next) / old - local;
        latest.current.onZoom(next);
        requestAnimationFrame(() => {
          sc.scrollLeft = target;
          dirty.current = true;
        });
      } else {
        sc.scrollLeft += e.shiftKey ? e.deltaY + e.deltaX : e.deltaX;
        if (!e.shiftKey) sc.scrollTop += e.deltaY;
      }
      dirty.current = true;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  return (
    <div className="beat-timeline" ref={root}>
      <div
        className="beat-timeline-scroll"
        ref={scroll}
        data-testid="beat-timeline-viewport"
        onScroll={() => {
          dirty.current = true;
        }}
      >
        <div className="beat-timeline-surface" style={{ width: size.width, height: size.height }}>
          <canvas
            ref={canvas}
            style={{ width: size.width, height: size.height }}
            data-testid="beat-timeline-canvas"
            role="img"
            tabIndex={0}
            aria-label="Beatmaker arrangement timeline"
            aria-describedby={summary}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = point(e),
                base = latest.current.project,
                c = hit(p);
              if (p.x < HEADER) {
                const t = base.tracks[p.row];
                if (
                  p.y >= RULER &&
                  t &&
                  (p.y - RULER + (scroll.current?.scrollTop || 0)) % ROW >= 32 &&
                  p.x >= 88
                ) {
                  const key = p.x < 116 ? "mute" : "solo";
                  commit({
                    ...base,
                    tracks: base.tracks.map((track) =>
                      track.id === t.id ? { ...track, [key]: !track[key] } : track,
                    ),
                  });
                }
                return;
              }
              const g: Gesture = {
                kind: "box",
                start: p,
                last: p,
                base,
                draft: base,
                ids: new Set(e.shiftKey ? latest.current.selected : []),
                initial: new Set(e.shiftKey ? latest.current.selected : []),
                changed: false,
                duplicate: false,
              };
              if (p.y < RULER) {
                const loop = base.loopRegion,
                  marker = base.markers.find((m) => Math.abs(m.beat - p.beat) * px < 9);
                if (p.y < 14 && Math.abs(p.beat - loop.start) * px < 9) g.kind = "loop-start";
                else if (p.y < 14 && Math.abs(p.beat - loop.end) * px < 9) g.kind = "loop-end";
                else if (p.y >= 36 && marker) {
                  g.kind = "marker";
                  g.marker = marker.id;
                } else {
                  g.kind = "seek";
                  latest.current.onSeek(Math.min(total, snap(p.beat)));
                }
              } else if (c) {
                if (latest.current.tool === "split") {
                  const at = snap(p.beat);
                  if (at > c.start && at < c.start + c.duration)
                    commit({
                      ...base,
                      clips: base.clips.flatMap((clip) =>
                        clip.id !== c.id
                          ? [clip]
                          : [
                              { ...clip, duration: at - clip.start },
                              {
                                ...clip,
                                id: crypto.randomUUID(),
                                start: at,
                                duration: clip.start + clip.duration - at,
                                offset: clip.offset + (at - clip.start) * sourceRate(clip),
                              },
                            ],
                      ),
                    });
                  return;
                }
                g.ids = new Set(latest.current.selected);
                if (!g.ids.has(c.id)) {
                  if (!e.shiftKey) g.ids.clear();
                  g.ids.add(c.id);
                } else if (e.shiftKey) {
                  g.ids.delete(c.id);
                  latest.current.onSelect(g.ids);
                  return;
                }
                latest.current.onSelect(g.ids);
                g.anchor = c;
                const edge = Math.min(7, (c.duration * px) / 4);
                g.kind = e.altKey
                  ? "move"
                  : (p.beat - c.start) * px < edge
                    ? "left"
                    : (c.start + c.duration - p.beat) * px < edge
                      ? "right"
                      : "move";
                if (e.altKey) {
                  g.duplicate = true;
                  const copies = base.clips
                    .filter((c) => g.ids.has(c.id))
                    .map((c) => ({ ...c, id: crypto.randomUUID() }));
                  g.anchor =
                    copies[
                      base.clips
                        .filter((c) => g.ids.has(c.id))
                        .findIndex((clip) => clip.id === c.id)
                    ];
                  g.ids = new Set(copies.map((c) => c.id));
                  g.base = { ...base, clips: [...base.clips, ...copies] };
                }
              } else latest.current.onSelect(g.ids);
              gesture.current = g;
              dirty.current = true;
            }}
            onPointerMove={(e) => {
              const p = point(e),
                g = gesture.current;
              if (!g) {
                const c = hit(p);
                const edge = c && Math.min(7, (c.duration * px) / 4);
                e.currentTarget.style.cursor =
                  p.x < HEADER
                    ? "pointer"
                    : p.y < RULER
                      ? "ew-resize"
                      : latest.current.tool === "split"
                        ? "crosshair"
                        : c
                          ? e.altKey
                            ? "copy"
                            : edge &&
                                ((p.beat - c.start) * px < edge ||
                                  (c.start + c.duration - p.beat) * px < edge)
                              ? "ew-resize"
                              : "move"
                          : "crosshair";
                return;
              }
              g.last = p;
              const min = 0.0625;
              if (g.kind === "seek") latest.current.onSeek(clamp(snap(p.beat), 0, total));
              else if (g.kind === "box") {
                g.ids = new Set(g.initial);
                for (const c of g.base.clips) {
                  const row = g.base.tracks.findIndex((t) => t.id === c.trackId);
                  if (
                    row >= Math.min(p.row, g.start.row) &&
                    row <= Math.max(p.row, g.start.row) &&
                    c.start <= Math.max(p.beat, g.start.beat) &&
                    c.start + c.duration >= Math.min(p.beat, g.start.beat)
                  )
                    g.ids.add(c.id);
                }
              } else if (g.kind === "marker") {
                g.draft = {
                  ...g.base,
                  markers: g.base.markers.map((m) =>
                    m.id === g.marker ? { ...m, beat: clamp(snap(p.beat), 0, total) } : m,
                  ),
                };
                g.changed = true;
              } else if (g.kind === "loop-start" || g.kind === "loop-end") {
                const loop = g.base.loopRegion;
                g.draft = {
                  ...g.base,
                  loopRegion: {
                    ...loop,
                    [g.kind === "loop-start" ? "start" : "end"]:
                      g.kind === "loop-start"
                        ? clamp(snap(p.beat), 0, loop.end - min)
                        : clamp(snap(p.beat), loop.start + min, total),
                  },
                };
                g.changed = true;
              } else if (g.anchor) {
                const clips = g.base.clips.filter((c) => g.ids.has(c.id)),
                  anchor = g.anchor;
                let delta =
                  snap(
                    (g.kind === "right" ? anchor.start + anchor.duration : anchor.start) +
                      p.beat -
                      g.start.beat,
                  ) - (g.kind === "right" ? anchor.start + anchor.duration : anchor.start);
                let rowDelta = p.row - g.start.row;
                if (g.kind === "move") {
                  delta = Math.max(delta, -Math.min(...clips.map((c) => c.start)));
                  const indices = clips.map((c) =>
                    g.base.tracks.findIndex((t) => t.id === c.trackId),
                  );
                  rowDelta = clamp(
                    rowDelta,
                    -Math.min(...indices),
                    g.base.tracks.length - 1 - Math.max(...indices),
                  );
                } else if (g.kind === "left")
                  delta = clamp(
                    delta,
                    Math.max(...clips.map((c) => -Math.min(c.start, c.offset / sourceRate(c)))),
                    Math.min(...clips.map((c) => c.duration - min)),
                  );
                else delta = Math.max(delta, Math.max(...clips.map((c) => min - c.duration)));
                g.draft = {
                  ...g.base,
                  clips: g.base.clips.map((c) =>
                    !g.ids.has(c.id)
                      ? c
                      : g.kind === "move"
                        ? {
                            ...c,
                            start: c.start + delta,
                            trackId:
                              g.base.tracks[
                                g.base.tracks.findIndex((t) => t.id === c.trackId) + rowDelta
                              ].id,
                          }
                        : g.kind === "left"
                          ? {
                              ...c,
                              start: c.start + delta,
                              offset: c.offset + delta * sourceRate(c),
                              duration: c.duration - delta,
                            }
                          : { ...c, duration: c.duration + delta },
                  ),
                };
                g.changed = delta !== 0 || (g.kind === "move" && rowDelta !== 0);
              }
              dirty.current = true;
            }}
            onPointerUp={(e) => {
              finish();
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                e.currentTarget.releasePointerCapture(e.pointerId);
            }}
            onPointerCancel={() => finish(true)}
            onLostPointerCapture={() => {
              if (gesture.current) finish(true);
            }}
            onDoubleClick={(e) => {
              const c = hit(point(e));
              if (c?.type === "midi") latest.current.onOpenMidi(c.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const p = point(e),
                c = hit(p),
                t = latest.current.project.tracks[p.row];
              if (c) latest.current.onClipContext(c, e.clientX, e.clientY);
              else if (t && p.y >= RULER) latest.current.onTrackContext(t, e.clientX, e.clientY);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id =
                e.dataTransfer.getData("application/x-kiln-material") ||
                e.dataTransfer.getData("text/plain");
              if (!id) return;
              const p = point(e);
              latest.current.onDropItem(
                id,
                p.y >= RULER ? latest.current.project.tracks[p.row]?.id : undefined,
                clamp(snap(p.beat), 0, total),
              );
            }}
          />
          <canvas
            ref={head}
            className="beat-timeline-playhead"
            style={{ width: size.width, height: size.height }}
            aria-hidden="true"
          />
        </div>
        <div
          className="beat-timeline-spacer"
          style={{
            width: HEADER + total * px + 32,
            height: Math.max(size.height, RULER + (props.project.tracks.length + 1) * ROW),
            marginTop: -size.height,
          }}
        />
      </div>
      <p id={summary} className="beat-sr-only">
        {props.project.bars} bars, {props.project.tracks.length} tracks,{" "}
        {props.project.clips.length} clips.{" "}
        {props.project.tracks
          .map((t) => `${t.name}, ${t.type}${t.mute ? ", muted" : ""}${t.solo ? ", solo" : ""}`)
          .join("; ")}
        . Drag clips to move, edges to trim, Alt-drag to duplicate. Drag empty space to select;
        Shift adds to selection. Double-click MIDI to edit. Right-click a clip or track for actions.
      </p>
    </div>
  );
}
