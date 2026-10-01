import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

type WaveformProps = {
  peaks: number[];
  progress?: number | null;
  generating?: boolean;
  className?: string;
};

export function Waveform({ peaks, progress = null, generating = false, className }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const styles = getComputedStyle(wrap);
      const wave = styles.getPropertyValue("--color-wave").trim() || "#efeae2";
      const muted = styles.getPropertyValue("--color-muted-foreground").trim() || "#948c82";
      const border = styles.getPropertyValue("--color-border").trim() || "#2c2924";

      ctx.strokeStyle = border;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      const n = peaks.length > 0 ? peaks.length : 64;
      const gap = 1.6;
      const barW = Math.max(1.4, (w - gap * (n - 1)) / n);
      const mid = h / 2;

      for (let i = 0; i < n; i++) {
        const raw = peaks[i] ?? (generating ? 0.12 + 0.08 * Math.sin(i / 4) : 0.06);
        const amp = Math.max(0.04, raw);
        const bh = Math.max(2.5, amp * (h * 0.86));
        const x = i * (barW + gap);
        const y = mid - bh / 2;
        const played = progress != null && i / n <= progress;
        ctx.fillStyle = peaks.length === 0 ? muted : wave;
        ctx.globalAlpha = played ? 1 : peaks.length === 0 ? 0.28 : 0.72 + amp * 0.28;
        const r = Math.min(2.2, barW / 2);
        ctx.beginPath();
        ctx.roundRect(x, y, barW, bh, r);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (progress != null && peaks.length > 0) {
        const px = Math.min(w, Math.max(0, progress * w));
        ctx.fillStyle = wave;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(px, 4, 1.5, h - 8);
        ctx.globalAlpha = 1;
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    const themeObserver = new MutationObserver(draw);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-appearance"],
    });
    return () => {
      ro.disconnect();
      themeObserver.disconnect();
    };
  }, [peaks, progress, generating]);

  return (
    <div
      ref={wrapRef}
      className={cn(
        "relative h-24 overflow-hidden rounded-sm bg-well",
        generating && "animate-pulse",
        className,
      )}
    >
      <canvas ref={canvasRef} className="block size-full" aria-hidden="true" />
    </div>
  );
}
