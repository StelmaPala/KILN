import { useEffect, useRef } from "react";
import { getAnalyser } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";

export function LiveScope({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let raf = 0;
    let data: Uint8Array<ArrayBuffer> | null = null;

    const tick = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        raf = requestAnimationFrame(tick);
        return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const styles = getComputedStyle(wrap);
      const wave = styles.getPropertyValue("--color-wave").trim() || "#efeae2";
      const muted = styles.getPropertyValue("--color-muted-foreground").trim() || "#948c82";

      let analyser: AnalyserNode | null = null;
      try {
        analyser = getAnalyser();
      } catch {
        analyser = null;
      }

      ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (analyser) {
        if (!data || data.length !== analyser.fftSize) {
          data = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        analyser.getByteTimeDomainData(data);
        const slice = w / data.length;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] ?? 128) / 128.0;
          const y = (v * h) / 2;
          const x = i * slice;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = wave;
        ctx.globalAlpha = 0.85;
      } else {
        ctx.moveTo(0, h / 2);
        ctx.lineTo(w, h / 2);
        ctx.strokeStyle = muted;
        ctx.globalAlpha = 0.5;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      ref={wrapRef}
      className={cn("h-10 overflow-hidden rounded-sm bg-well", className)}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="block size-full" />
    </div>
  );
}
