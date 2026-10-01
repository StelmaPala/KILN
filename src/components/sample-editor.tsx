import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Download, LoaderCircle, Play, Repeat, Save, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Waveform } from "@/components/waveform";
import { useI18n } from "@/lib/i18n";
import {
  DEFAULT_SAMPLE_EDIT_SETTINGS,
  measureSample,
  renderEditedSample,
  sampleSpectrum,
  type SpectrumPoint,
  type SampleEditSettings,
} from "@/lib/audio/sample-editor";
import {
  downloadWav,
  getAnalyser,
  playBuffer,
  setPlaybackLoop,
  stopPlayback,
  type RenderedSample,
} from "@/lib/audio/engine";

type SampleEditorProps = {
  open: boolean;
  sample: RenderedSample;
  title: string;
  onClose: () => void;
  onSave: (sample: RenderedSample, mode: "overwrite" | "copy") => Promise<boolean>;
};

export function SampleEditor({ open, sample, title, onClose, onSave }: SampleEditorProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const saveChoiceRef = useRef<HTMLDialogElement>(null);
  const renderId = useRef(0);
  const [settings, setSettings] = useState<SampleEditSettings>(DEFAULT_SAMPLE_EDIT_SETTINGS);
  const [preview, setPreview] = useState(sample);
  const [rendering, setRendering] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveChoiceOpen, setSaveChoiceOpen] = useState(false);
  const [expandedSpectrum, setExpandedSpectrum] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const metrics = useMemo(() => measureSample(preview.buffer), [preview.buffer]);
  const spectrum = useMemo(() => sampleSpectrum(preview.buffer), [preview.buffer]);
  const [liveMetrics, setLiveMetrics] = useState(metrics);
  const [liveSpectrum, setLiveSpectrum] = useState(spectrum);

  useEffect(() => {
    if (!playing) {
      setLiveMetrics(metrics);
      setLiveSpectrum(spectrum);
      return;
    }

    const analyser = getAnalyser();
    const frequencyData = new Float32Array(analyser.frequencyBinCount);
    const waveformData = new Float32Array(analyser.fftSize);
    let frame = 0;
    let lastUpdate = 0;
    let active = true;

    const updateAnalysis = (timestamp: number) => {
      if (!active) return;
      frame = window.requestAnimationFrame(updateAnalysis);
      if (timestamp - lastUpdate < 45) return;
      lastUpdate = timestamp;

      analyser.getFloatFrequencyData(frequencyData);
      analyser.getFloatTimeDomainData(waveformData);

      const nextSpectrum = new Array<SpectrumPoint>(64);
      for (let i = 0; i < nextSpectrum.length; i++) {
        const frequency = 20 * 1000 ** (i / (nextSpectrum.length - 1));
        const bin = Math.min(
          frequencyData.length - 1,
          Math.max(1, Math.round((frequency * analyser.fftSize) / analyser.context.sampleRate)),
        );
        nextSpectrum[i] = { frequency, levelDb: frequencyData[bin] ?? -120 };
      }

      let peak = 0;
      let sumSquares = 0;
      for (const value of waveformData) {
        peak = Math.max(peak, Math.abs(value));
        sumSquares += value * value;
      }
      const toDb = (value: number) => (value > 0 ? 20 * Math.log10(value) : -Infinity);
      const nextMetrics = {
        peakDb: toDb(peak),
        rmsDb: toDb(Math.sqrt(sumSquares / waveformData.length)),
      };
      setLiveSpectrum(nextSpectrum);
      setLiveMetrics(nextMetrics);
    };

    frame = window.requestAnimationFrame(updateAnalysis);
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
    };
  }, [metrics, playing, spectrum]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = saveChoiceRef.current;
    if (!dialog) return;
    if (saveChoiceOpen && !dialog.open) dialog.showModal();
    if (!saveChoiceOpen && dialog.open) dialog.close();
  }, [saveChoiceOpen]);

  useEffect(() => {
    if (!open) return;
    const currentRender = ++renderId.current;
    setRendering(true);
    const timeout = window.setTimeout(() => {
      setError(null);
      void renderEditedSample(sample, settings)
        .then((edited) => {
          if (renderId.current === currentRender) {
            stopPlayback();
            setPlaying(false);
            setPreview(edited);
          }
        })
        .catch((reason: unknown) => {
          if (renderId.current === currentRender) {
            setError(
              reason instanceof Error
                ? reason.message
                : t("Nie udało się przetworzyć próbki.", "Could not process the sample."),
            );
          }
        })
        .finally(() => {
          if (renderId.current === currentRender) setRendering(false);
        });
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [open, sample, settings, t]);

  useEffect(() => {
    if (!open) return;
    setSettings(DEFAULT_SAMPLE_EDIT_SETTINGS);
    setPreview(sample);
    setError(null);
  }, [open, sample]);

  useEffect(
    () => () => {
      renderId.current++;
      stopPlayback();
    },
    [],
  );

  const update = (key: keyof SampleEditSettings, value: number) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const updateTrim = (key: "trimStart" | "trimEnd", value: number) => {
    setSettings((current) => {
      const next = { ...current, [key]: Math.max(0, Math.min(100, value)) };
      if (key === "trimStart") next.trimStart = Math.min(next.trimStart, next.trimEnd - 0.1);
      else next.trimEnd = Math.max(next.trimEnd, next.trimStart + 0.1);
      return next;
    });
  };

  const toggleSetting = (
    key:
      | "eqEnabled"
      | "driveEnabled"
      | "compressionEnabled"
      | "reverbEnabled"
      | "delayEnabled"
      | "chorusEnabled"
      | "flangerEnabled"
      | "bitcrushEnabled",
  ) => setSettings((current) => ({ ...current, [key]: !current[key] }));

  const closeExpandedSpectrum = useCallback(() => setExpandedSpectrum(false), []);

  const close = () => {
    stopPlayback();
    setPlaying(false);
    setSaveChoiceOpen(false);
    onClose();
  };

  const togglePreview = async () => {
    if (playing) {
      stopPlayback();
      setPlaying(false);
      return;
    }
    try {
      const playback = await playBuffer(preview.buffer, { loop: loopEnabled });
      setPlaying(true);
      void playback.ended.then(() => {
        setPlaying(false);
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("Nie udało się odtworzyć próbki.", "Could not play the sample."),
      );
    }
  };

  const toggleLoop = () => {
    setLoopEnabled((enabled) => {
      const next = !enabled;
      if (playing) {
        setPlaybackLoop(next);
      }
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (await onSave(preview, "overwrite")) {
        close();
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("Nie udało się zapisać zmian.", "Could not save changes."),
      );
    } finally {
      setSaving(false);
      setSaveChoiceOpen(false);
    }
  };

  const saveCopy = async () => {
    setSaving(true);
    setError(null);
    try {
      if (await onSave(preview, "copy")) close();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : t("Nie udało się zapisać kopii próbki.", "Could not save a copy of the sample."),
      );
    } finally {
      setSaving(false);
      setSaveChoiceOpen(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        if (expandedSpectrum) closeExpandedSpectrum();
        else close();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
      className="m-auto flex h-[94dvh] max-h-[900px] w-[min(1100px,calc(100%-1rem))] max-w-none flex-col overflow-hidden rounded-xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/75"
      aria-label={t(`Edytor próbki ${title}`, `Sample editor: ${title}`)}
    >
      <div className="z-10 flex shrink-0 items-start justify-between gap-4 border-b border-border bg-background/95 px-4 py-4 backdrop-blur sm:px-6">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("Edytor próbki", "Sample editor")}
          </p>
          <h2 className="mt-1 truncate font-display text-xl font-semibold">{title}</h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={close}
          aria-label={t("Zamknij edytor", "Close editor")}
        >
          <X />
        </Button>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2 overflow-hidden p-3 sm:gap-4 sm:p-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.85fr)] lg:grid-rows-1">
        <section className="min-h-0 min-w-0 space-y-2 overflow-hidden lg:space-y-4">
          <div className="rounded-xl border border-border bg-card p-3 sm:p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold">
                  {t("Fala próbki", "Sample waveform")}
                </h3>
                <p className="mt-1 hidden text-xs text-muted-foreground sm:block">
                  {t(
                    "Podgląd przetworzonego dźwięku aktualizuje się po zmianie parametrów.",
                    "The processed audio preview updates when you change the settings.",
                  )}
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {preview.duration.toFixed(2)} s
              </span>
            </div>
            <Waveform peaks={preview.peaks} className="h-16 sm:h-32 lg:h-44" />
            <div className="mt-2 flex items-center gap-3 sm:mt-3">
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                {t("WEJ", "IN")} · {((settings.trimStart / 100) * sample.duration).toFixed(2)} s
              </span>
              <TrimRange
                start={settings.trimStart}
                end={settings.trimEnd}
                onStartChange={(value) => updateTrim("trimStart", value)}
                onEndChange={(value) => updateTrim("trimEnd", value)}
              />
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                {t("WYJ", "OUT")} · {((settings.trimEnd / 100) * sample.duration).toFixed(2)} s
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 sm:mt-3">
              <Button
                type="button"
                variant="secondary"
                className="w-10 px-0 sm:w-auto sm:px-4"
                onClick={() => void togglePreview()}
                aria-label={
                  playing ? t("Zatrzymaj odsłuch", "Stop playback") : t("Odsłuchaj", "Play preview")
                }
              >
                {playing ? <Square /> : <Play />}
                <span className="hidden sm:inline">
                  {playing
                    ? t("Zatrzymaj odsłuch", "Stop playback")
                    : t("Odsłuchaj", "Play preview")}
                </span>
              </Button>
              <Button
                type="button"
                variant={loopEnabled ? "default" : "outline"}
                className="w-10 px-0 sm:w-auto sm:px-4"
                onClick={toggleLoop}
                aria-pressed={loopEnabled}
                aria-label={
                  loopEnabled
                    ? t("Wyłącz zapętlenie sampla", "Disable sample looping")
                    : t("Zapętl sample", "Loop sample")
                }
              >
                <Repeat />
                <span className="hidden sm:inline">
                  {t(
                    `Pętla ${loopEnabled ? "włączona" : "wyłączona"}`,
                    `Loop ${loopEnabled ? "on" : "off"}`,
                  )}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-10 px-0 sm:w-auto sm:px-4"
                onClick={() => downloadWav(preview.buffer, preview.filename)}
                disabled={rendering}
                aria-label={t("Pobierz podgląd WAV", "Download WAV preview")}
              >
                <Download />
                <span className="hidden sm:inline">{t("Pobierz podgląd", "Download preview")}</span>
              </Button>
              {rendering ? (
                <span className="hidden items-center gap-2 text-sm text-muted-foreground sm:inline-flex">
                  <LoaderCircle className="size-4 animate-spin" />
                  {t("Przetwarzanie…", "Processing…")}
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid min-h-0 grid-cols-2 gap-2 sm:gap-4">
            <section className="min-w-0 rounded-xl border border-border bg-card p-2 sm:p-4">
              <div className="mb-1 flex items-center justify-between gap-2 sm:mb-2">
                <h3 className="font-display text-xs font-semibold sm:text-sm">
                  {t("Widmo", "Spectrum")}
                </h3>
                <span className="font-mono text-[10px] text-muted-foreground">20 Hz – 20 kHz</span>
              </div>
              <SpectrumChart
                values={liveSpectrum}
                expanded={expandedSpectrum}
                onExpand={() => setExpandedSpectrum(true)}
                onClose={closeExpandedSpectrum}
                live={playing}
              />
            </section>
            <section className="min-w-0 rounded-xl border border-border bg-card p-2 sm:p-4">
              <h3 className="font-display text-xs font-semibold sm:text-sm">
                {t("Poziom sygnału", "Signal level")}
              </h3>
              <div className="mt-2 space-y-2 sm:mt-3 sm:space-y-3">
                <Meter label={t("Szczyt", "Peak")} value={liveMetrics.peakDb} />
                <Meter label={t("Średnia RMS", "RMS average")} value={liveMetrics.rmsDb} />
              </div>
              <p className="mt-3 hidden text-xs text-muted-foreground sm:block">
                {playing
                  ? t(
                      "Widmo i poziom sygnału aktualizują się na żywo podczas odsłuchu.",
                      "Spectrum and signal level update live during playback.",
                    )
                  : t(
                      "Wartości w dBFS dla aktualnego podglądu.",
                      "dBFS values for the current preview.",
                    )}
              </p>
            </section>
          </div>
          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
        </section>

        <section className="min-h-0 min-w-0 space-y-4 overflow-y-auto pr-1">
          <div className="rounded-xl border border-border bg-card p-4">
            <h3 className="font-display text-base font-semibold">
              {t("Tonacja i tempo", "Pitch and tempo")}
            </h3>
            <div className="mt-4 space-y-5">
              <RangeControl
                label={t("Transpozycja", "Transposition")}
                value={settings.pitch}
                min={-24}
                max={24}
                step={1}
                format={(value) =>
                  t(
                    `${value > 0 ? "+" : ""}${value} półtonów`,
                    `${value > 0 ? "+" : ""}${value} semitones`,
                  )
                }
                onChange={(value) => update("pitch", value)}
              />
              <RangeControl
                label={
                  sample.bpm == null
                    ? t("Tempo / szybkość", "Tempo / speed")
                    : t(`Tempo · bazowo ${sample.bpm} BPM`, `Tempo · base ${sample.bpm} BPM`)
                }
                value={settings.speed}
                min={50}
                max={200}
                step={1}
                format={(value) =>
                  `${value}%${sample.bpm == null ? "" : ` · ${Math.round(sample.bpm * (value / 100) * 2 ** (settings.pitch / 12))} BPM`}`
                }
                onChange={(value) => update("speed", value)}
              />
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              {t(
                "Zmiana wysokości i szybkości odtwarzania wpływa również na długość próbki.",
                "Changing pitch and playback speed also affects the sample duration.",
              )}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <h3 className="font-display text-base font-semibold">
              {t("Obwiednia i poziom", "Envelope and level")}
            </h3>
            <div className="mt-4 space-y-5">
              <RangeControl
                label={t("Atak", "Attack")}
                value={settings.attack}
                min={0}
                max={2}
                step={0.01}
                format={(v) => `${v.toFixed(2)} s`}
                onChange={(v) => update("attack", v)}
              />
              <RangeControl
                label={t("Zanik", "Decay")}
                value={settings.decay}
                min={0.01}
                max={3}
                step={0.01}
                format={(v) => `${v.toFixed(2)} s`}
                onChange={(v) => update("decay", v)}
              />
              <RangeControl
                label={t("Podtrzymanie", "Sustain")}
                value={settings.sustain}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("sustain", v)}
              />
              <RangeControl
                label={t("Zwolnienie", "Release")}
                value={settings.release}
                min={0}
                max={5}
                step={0.01}
                format={(v) => `${v.toFixed(2)} s`}
                onChange={(v) => update("release", v)}
              />
              <RangeControl
                label={t("Głośność", "Volume")}
                value={settings.gain}
                min={0}
                max={150}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("gain", v)}
              />
            </div>
          </div>
          <div className="space-y-3">
            <h3 className="px-1 font-display text-base font-semibold">{t("Efekty", "Effects")}</h3>
            <EffectCard
              title={t("Graficzny korektor EQ", "Graphic EQ")}
              enabled={settings.eqEnabled}
              onToggle={() => toggleSetting("eqEnabled")}
            >
              <EqualizerCurve
                low={settings.low}
                lowMid={settings.lowMid}
                mid={settings.mid}
                highMid={settings.highMid}
                high={settings.high}
                onChange={(band, value) => update(band, value)}
              />
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <RangeControl
                  label={t("Dół · 120 Hz", "Low · 120 Hz")}
                  value={settings.low}
                  min={-12}
                  max={12}
                  step={0.5}
                  format={formatDb}
                  onChange={(v) => update("low", v)}
                />
                <RangeControl
                  label={t("Niski środek · 400 Hz", "Low mid · 400 Hz")}
                  value={settings.lowMid}
                  min={-12}
                  max={12}
                  step={0.5}
                  format={formatDb}
                  onChange={(v) => update("lowMid", v)}
                />
                <RangeControl
                  label={t("Środek · 1.2 kHz", "Mid · 1.2 kHz")}
                  value={settings.mid}
                  min={-12}
                  max={12}
                  step={0.5}
                  format={formatDb}
                  onChange={(v) => update("mid", v)}
                />
                <RangeControl
                  label={t("Wysoki środek · 4 kHz", "High mid · 4 kHz")}
                  value={settings.highMid}
                  min={-12}
                  max={12}
                  step={0.5}
                  format={formatDb}
                  onChange={(v) => update("highMid", v)}
                />
                <RangeControl
                  label={t("Góra · 10 kHz", "High · 10 kHz")}
                  value={settings.high}
                  min={-12}
                  max={12}
                  step={0.5}
                  format={formatDb}
                  onChange={(v) => update("high", v)}
                />
              </div>
              <RangeControl
                label={t("Q · szerokość pasm", "Q · band width")}
                value={settings.eqQ}
                min={0.3}
                max={5}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) => update("eqQ", v)}
              />
            </EffectCard>
            <EffectCard
              title={t("Przester / overdrive", "Distortion / overdrive")}
              enabled={settings.driveEnabled}
              onToggle={() => toggleSetting("driveEnabled")}
            >
              <RangeControl
                label={t("Drive / nasycenie", "Drive / saturation")}
                value={settings.drive}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("drive", v)}
              />
              <RangeControl
                label={t("Miks", "Mix")}
                value={settings.driveMix}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("driveMix", v)}
              />
              <RangeControl
                label={t("Barwa · filtr górny", "Tone · high-cut filter")}
                value={settings.driveTone}
                min={1000}
                max={16000}
                step={100}
                format={formatHertz}
                onChange={(v) => update("driveTone", v)}
              />
            </EffectCard>
            <EffectCard
              title={t("Kompresor", "Compressor")}
              enabled={settings.compressionEnabled}
              onToggle={() => toggleSetting("compressionEnabled")}
            >
              <RangeControl
                label={t("Próg", "Threshold")}
                value={settings.compression}
                min={-60}
                max={0}
                step={1}
                format={(v) => `${v} dB`}
                onChange={(v) => update("compression", v)}
              />
              <RangeControl
                label={t("Współczynnik", "Ratio")}
                value={settings.compressorRatio}
                min={1}
                max={20}
                step={0.5}
                format={(v) => `${v}:1`}
                onChange={(v) => update("compressorRatio", v)}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <RangeControl
                  label={t("Atak", "Attack")}
                  value={settings.compressorAttack}
                  min={0.001}
                  max={0.1}
                  step={0.001}
                  format={(v) => `${(v * 1000).toFixed(0)} ms`}
                  onChange={(v) => update("compressorAttack", v)}
                />
                <RangeControl
                  label={t("Zwolnienie", "Release")}
                  value={settings.compressorRelease}
                  min={0.02}
                  max={1}
                  step={0.01}
                  format={(v) => `${(v * 1000).toFixed(0)} ms`}
                  onChange={(v) => update("compressorRelease", v)}
                />
              </div>
            </EffectCard>
            <EffectCard
              title={t("Chorus", "Chorus")}
              enabled={settings.chorusEnabled}
              onToggle={() => toggleSetting("chorusEnabled")}
            >
              <RangeControl
                label={t("Miks", "Mix")}
                value={settings.chorus}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("chorus", v)}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <RangeControl
                  label={t("Częstotliwość", "Rate")}
                  value={settings.chorusRate}
                  min={0.05}
                  max={5}
                  step={0.05}
                  format={(v) => `${v.toFixed(2)} Hz`}
                  onChange={(v) => update("chorusRate", v)}
                />
                <RangeControl
                  label={t("Głębia", "Depth")}
                  value={settings.chorusDepth}
                  min={0}
                  max={100}
                  step={1}
                  format={(v) => `${v}%`}
                  onChange={(v) => update("chorusDepth", v)}
                />
              </div>
            </EffectCard>
            <EffectCard
              title={t("Flanger", "Flanger")}
              enabled={settings.flangerEnabled}
              onToggle={() => toggleSetting("flangerEnabled")}
            >
              <div className="space-y-4">
                <RangeControl
                  label={t("Częstotliwość", "Rate")}
                  value={settings.flangerRate}
                  min={0.05}
                  max={5}
                  step={0.05}
                  format={(v) => `${v.toFixed(2)} Hz`}
                  onChange={(v) => update("flangerRate", v)}
                />
                <RangeControl
                  label={t("Głębia", "Depth")}
                  value={settings.flangerDepth}
                  min={0}
                  max={100}
                  step={1}
                  format={(v) => `${v}%`}
                  onChange={(v) => update("flangerDepth", v)}
                />
                <RangeControl
                  label={t("Sprzężenie zwrotne", "Feedback")}
                  value={settings.flangerFeedback}
                  min={0}
                  max={80}
                  step={1}
                  format={(v) => `${v}%`}
                  onChange={(v) => update("flangerFeedback", v)}
                />
                <RangeControl
                  label={t("Miks", "Mix")}
                  value={settings.flangerMix}
                  min={0}
                  max={100}
                  step={1}
                  format={(v) => `${v}%`}
                  onChange={(v) => update("flangerMix", v)}
                />
              </div>
            </EffectCard>
            <EffectCard
              title={t("Redukcja bitów", "Bitcrusher")}
              enabled={settings.bitcrushEnabled}
              onToggle={() => toggleSetting("bitcrushEnabled")}
            >
              <RangeControl
                label={t("Redukcja bitów", "Bit reduction")}
                value={settings.bitcrush}
                min={0}
                max={100}
                step={1}
                format={(v) => `${Math.max(2, 16 - Math.round(v * 0.14))} bit`}
                onChange={(v) => update("bitcrush", v)}
              />
            </EffectCard>
            <EffectCard
              title={t("Echo", "Delay")}
              enabled={settings.delayEnabled}
              onToggle={() => toggleSetting("delayEnabled")}
            >
              <RangeControl
                label={t("Miks", "Mix")}
                value={settings.delay}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("delay", v)}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <RangeControl
                  label={t("Czas", "Time")}
                  value={settings.delayTime}
                  min={0.05}
                  max={1}
                  step={0.01}
                  format={(v) => `${Math.round(v * 1000)} ms`}
                  onChange={(v) => update("delayTime", v)}
                />
                <RangeControl
                  label={t("Sprzężenie zwrotne", "Feedback")}
                  value={settings.delayFeedback}
                  min={0}
                  max={90}
                  step={1}
                  format={(v) => `${v}%`}
                  onChange={(v) => update("delayFeedback", v)}
                />
              </div>
              <RangeControl
                label={t("Barwa · filtr powtórek", "Tone · repeats filter")}
                value={settings.delayTone}
                min={800}
                max={16000}
                step={100}
                format={formatHertz}
                onChange={(v) => update("delayTone", v)}
              />
            </EffectCard>
            <EffectCard
              title={t("Pogłos", "Reverb")}
              enabled={settings.reverbEnabled}
              onToggle={() => toggleSetting("reverbEnabled")}
            >
              <RangeControl
                label={t("Miks", "Mix")}
                value={settings.reverb}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v}%`}
                onChange={(v) => update("reverb", v)}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <RangeControl
                  label={t("Zanik", "Decay")}
                  value={settings.reverbDecay}
                  min={0.2}
                  max={8}
                  step={0.1}
                  format={(v) => `${v.toFixed(1)} s`}
                  onChange={(v) => update("reverbDecay", v)}
                />
                <RangeControl
                  label={t("Tłumienie · filtr górny", "Damping · high cut")}
                  value={settings.reverbTone}
                  min={1000}
                  max={16000}
                  step={100}
                  format={formatHertz}
                  onChange={(v) => update("reverbTone", v)}
                />
              </div>
              <RangeControl
                label={t("Wstępne opóźnienie", "Pre-delay")}
                value={settings.reverbPreDelay}
                min={0}
                max={100}
                step={1}
                format={(v) => `${v} ms`}
                onChange={(v) => update("reverbPreDelay", v)}
              />
            </EffectCard>
          </div>
        </section>
      </div>

      <div className="flex shrink-0 flex-row gap-2 border-t border-border bg-background/95 p-3 backdrop-blur sm:justify-end sm:px-6">
        <Button
          type="button"
          variant="outline"
          className="flex-1 sm:flex-none"
          onClick={close}
          disabled={saving}
        >
          {t("Anuluj", "Cancel")}
        </Button>
        <Button
          type="button"
          className="flex-1 sm:flex-none"
          onClick={() => setSaveChoiceOpen(true)}
          disabled={saving || rendering}
        >
          <Save />
          {t("Zapisz zmiany", "Save changes")}
        </Button>
      </div>

      <dialog
        ref={saveChoiceRef}
        aria-labelledby="sample-save-choice-title"
        aria-describedby="sample-save-choice-description"
        onCancel={(event) => {
          event.preventDefault();
          if (!saving) setSaveChoiceOpen(false);
        }}
        onClick={(event) => {
          if (event.target === saveChoiceRef.current && !saving) setSaveChoiceOpen(false);
        }}
        className="m-auto w-[min(440px,calc(100%-2rem))] rounded-xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/75"
      >
        <div className="space-y-3 p-5">
          <h3 id="sample-save-choice-title" className="font-display text-lg font-semibold">
            {t("Jak zapisać zmiany?", "How would you like to save your changes?")}
          </h3>
          <p id="sample-save-choice-description" className="text-sm text-muted-foreground">
            {t(
              `Nadpisz „${title}” albo dodaj edytowaną wersję jako nową próbkę do Biblioteki.`,
              `Overwrite “${title}” or add the edited version to the Library as a new sample.`,
            )}
          </p>
          <div className="flex flex-col gap-2 pt-2">
            <Button type="button" onClick={() => void save()} disabled={saving || rendering}>
              {saving ? <LoaderCircle className="animate-spin" /> : <Save />}
              {t("Nadpisz oryginał", "Overwrite original")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void saveCopy()}
              disabled={saving || rendering}
            >
              {t("Zapisz jako nową próbkę", "Save as a new sample")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSaveChoiceOpen(false)}
              disabled={saving}
            >
              {t("Wróć do edycji", "Back to editing")}
            </Button>
          </div>
        </div>
      </dialog>
    </dialog>
  );
}

function formatDb(value: number) {
  return `${value > 0 ? "+" : ""}${value} dB`;
}

function formatHertz(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;
}

function TrimRange({
  start,
  end,
  onStartChange,
  onEndChange,
}: {
  start: number;
  end: number;
  onStartChange: (value: number) => void;
  onEndChange: (value: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className="relative h-5 min-w-0 flex-1"
      style={{
        backgroundImage: `linear-gradient(to right, var(--color-muted) 0%, var(--color-muted) ${start}%, var(--color-primary) ${start}%, var(--color-primary) ${end}%, var(--color-muted) ${end}%, var(--color-muted) 100%)`,
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
        backgroundSize: "100% 3px",
      }}
    >
      <input
        type="range"
        min={0}
        max={Math.max(0, end - 0.1)}
        step={0.1}
        value={start}
        onChange={(event) => onStartChange(Number(event.target.value))}
        className="pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-primary [&::-moz-range-track]:h-1 [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary"
        aria-label={t("Początek sampla", "Sample start")}
        aria-valuetext={`${start.toFixed(1)}%`}
      />
      <input
        type="range"
        min={Math.min(100, start + 0.1)}
        max={100}
        step={0.1}
        value={end}
        onChange={(event) => onEndChange(Number(event.target.value))}
        className="pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-primary [&::-moz-range-track]:h-1 [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary"
        aria-label={t("Koniec sampla", "Sample end")}
        aria-valuetext={`${end.toFixed(1)}%`}
      />
    </div>
  );
}

function EffectCard({
  title,
  enabled,
  onToggle,
  children,
}: {
  title: string;
  enabled: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h4 className="font-display text-sm font-semibold">{title}</h4>
        <Button
          type="button"
          variant={enabled ? "default" : "outline"}
          size="sm"
          onClick={onToggle}
          aria-pressed={enabled}
          aria-label={
            enabled
              ? t(`Wyłącz efekt ${title}`, `Disable ${title} effect`)
              : t(`Włącz efekt ${title}`, `Enable ${title} effect`)
          }
        >
          {enabled ? t("Włączony", "On") : t("Wyłączony", "Off")}
        </Button>
      </div>
      <div className={`space-y-4 ${enabled ? "" : "opacity-65"}`}>{children}</div>
    </section>
  );
}

function EqualizerCurve({
  low,
  lowMid,
  mid,
  highMid,
  high,
  onChange,
}: {
  low: number;
  lowMid: number;
  mid: number;
  highMid: number;
  high: number;
  onChange: (band: "low" | "lowMid" | "mid" | "highMid" | "high", value: number) => void;
}) {
  const { t } = useI18n();
  const draggingBand = useRef<"low" | "lowMid" | "mid" | "highMid" | "high" | null>(null);
  const updatePoint = (
    clientY: number,
    svg: SVGSVGElement,
    band: "low" | "lowMid" | "mid" | "highMid" | "high",
  ) => {
    const bounds = svg.getBoundingClientRect();
    const y = ((clientY - bounds.top) / bounds.height) * 130;
    onChange(band, Math.round(Math.max(-12, Math.min(12, (65 - y) * (24 / 100))) * 2) / 2);
  };
  const pointY = (value: number) => 65 - value * (100 / 24);
  const pointX = (frequency: number) => (300 * Math.log(frequency / 20)) / Math.log(1000);
  const points: {
    band: "low" | "lowMid" | "mid" | "highMid" | "high";
    x: number;
    y: number;
    label: string;
    value: number;
  }[] = [
    {
      band: "low",
      x: pointX(120),
      y: pointY(low),
      label: t("EQ dół · 120 Hz", "EQ low · 120 Hz"),
      value: low,
    },
    {
      band: "lowMid",
      x: pointX(400),
      y: pointY(lowMid),
      label: t("EQ niski środek · 400 Hz", "EQ low mid · 400 Hz"),
      value: lowMid,
    },
    {
      band: "mid",
      x: pointX(1200),
      y: pointY(mid),
      label: t("EQ środek · 1.2 kHz", "EQ mid · 1.2 kHz"),
      value: mid,
    },
    {
      band: "highMid",
      x: pointX(4000),
      y: pointY(highMid),
      label: t("EQ wysoki środek · 4 kHz", "EQ high mid · 4 kHz"),
      value: highMid,
    },
    {
      band: "high",
      x: pointX(10000),
      y: pointY(high),
      label: t("EQ góra · 10 kHz", "EQ high · 10 kHz"),
      value: high,
    },
  ];
  const curve =
    points.reduce((path, point, index) => {
      if (index === 0) return `M 0 ${point.y}`;
      const previous = points[index - 1]!;
      const distance = point.x - previous.x;
      return `${path} C ${previous.x + distance / 3} ${previous.y} ${point.x - distance / 3} ${point.y} ${point.x} ${point.y}`;
    }, "") + ` L 300 ${points.at(-1)!.y}`;
  return (
    <div className="rounded-lg border border-border bg-background/60 p-2">
      <svg
        viewBox="0 0 300 130"
        className="h-32 w-full touch-none"
        role="group"
        aria-label={t(
          "Graficzna krzywa pięciopasmowego korektora EQ",
          "Five-band graphic EQ curve",
        )}
        onPointerMove={(event) => {
          if (draggingBand.current) {
            updatePoint(event.clientY, event.currentTarget, draggingBand.current);
          }
        }}
        onPointerUp={() => {
          draggingBand.current = null;
        }}
        onPointerCancel={() => {
          draggingBand.current = null;
        }}
      >
        <defs>
          <linearGradient id="sample-eq-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[15, 40, 65, 90, 115].map((y) => (
          <line
            key={y}
            x1="0"
            x2="300"
            y1={y}
            y2={y}
            stroke="currentColor"
            opacity={y === 65 ? 0.28 : 0.09}
          />
        ))}
        {points.map(({ band, x }) => (
          <line key={band} x1={x} x2={x} y1="10" y2="120" stroke="currentColor" opacity="0.1" />
        ))}
        <path
          d={`${curve} L 300 130 L 0 130 Z`}
          fill="url(#sample-eq-fill)"
          className="text-primary"
        />
        <path
          d={curve}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          className="text-primary"
        />
        {points.map(({ band, x, y, label, value }) => (
          <g
            key={band}
            role="slider"
            aria-label={label}
            aria-valuemin={-12}
            aria-valuemax={12}
            aria-valuenow={value}
            tabIndex={0}
            onPointerDown={(event) => {
              const svg = event.currentTarget.ownerSVGElement;
              if (!svg) return;
              draggingBand.current = band;
              svg.setPointerCapture(event.pointerId);
              updatePoint(event.clientY, svg, band);
            }}
            onFocus={() => {
              draggingBand.current = null;
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              const current = value;
              onChange(
                band,
                Math.max(-12, Math.min(12, current + (event.key === "ArrowUp" ? 0.5 : -0.5))),
              );
            }}
          >
            <circle cx={x} cy={y} r="12" fill="transparent" />
            <circle
              cx={x}
              cy={y}
              r="5"
              fill="currentColor"
              className="text-primary"
              stroke="hsl(var(--background))"
              strokeWidth="2"
            />
          </g>
        ))}
        <text x="2" y="127" fill="currentColor" fontSize="8" opacity="0.6">
          20 Hz
        </text>
        <text x="266" y="127" fill="currentColor" fontSize="8" opacity="0.6">
          20 kHz
        </text>
      </svg>
      <div className="flex justify-between px-1 font-mono text-[10px] text-muted-foreground">
        {points.map(({ band, value }) => (
          <span key={band}>{formatDb(value)}</span>
        ))}
      </div>
    </div>
  );
}

function RangeControl({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <label className="text-sm text-muted-foreground">{label}</label>
        <span className="font-mono text-xs tabular-nums text-foreground">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full"
        aria-label={label}
      />
    </div>
  );
}

function SpectrumChart({
  values,
  expanded,
  onExpand,
  onClose,
  live,
}: {
  values: SpectrumPoint[];
  expanded: boolean;
  onExpand: () => void;
  onClose: () => void;
  live: boolean;
}) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const expandedCanvasRef = useRef<HTMLCanvasElement>(null);
  const [cursorFrequency, setCursorFrequency] = useState<number | null>(null);
  useEffect(() => {
    if (!expanded) setCursorFrequency(null);
  }, [expanded]);
  useEffect(() => {
    if (!expanded) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [expanded, onClose]);
  const peak = values.reduce(
    (best, point) => (point.levelDb > best.levelDb ? point : best),
    values[0] ?? { frequency: 20, levelDb: -120 },
  );
  const selected =
    cursorFrequency == null
      ? peak
      : values.reduce(
          (best, point) =>
            Math.abs(Math.log(point.frequency / cursorFrequency)) <
            Math.abs(Math.log(best.frequency / cursorFrequency))
              ? point
              : best,
          values[0] ?? peak,
        );

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const left = expanded ? 58 : 4;
    const right = expanded ? 16 : 4;
    const normalized = Math.max(
      0,
      Math.min(1, (event.clientX - bounds.left - left) / (bounds.width - left - right)),
    );
    setCursorFrequency(20 * 1000 ** normalized);
  };

  useEffect(() => {
    const draw = (canvas: HTMLCanvasElement | null, detailed: boolean) => {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const style = getComputedStyle(canvas);
      const wave = style.getPropertyValue("--color-wave").trim() || "#efeae2";
      const grid = style.getPropertyValue("--color-border").trim() || "#2c2924";
      const muted = style.getPropertyValue("--color-muted-foreground").trim() || "#948c82";
      const plot = {
        left: detailed ? 58 : 4,
        right: width - (detailed ? 16 : 4),
        top: detailed ? 18 : 4,
        bottom: height - (detailed ? 34 : 4),
      };
      const plotWidth = plot.right - plot.left;
      const plotHeight = plot.bottom - plot.top;
      const minDb = -96;
      const maxDb = 0;
      const xFor = (frequency: number) =>
        plot.left + (Math.log(frequency / 20) / Math.log(1000)) * plotWidth;
      const yFor = (db: number) =>
        plot.bottom -
        ((Math.max(minDb, Math.min(maxDb, db)) - minDb) / (maxDb - minDb)) * plotHeight;

      context.font = detailed ? "11px ui-monospace, monospace" : "9px ui-monospace, monospace";
      context.textBaseline = "middle";
      context.lineWidth = 1;
      context.strokeStyle = grid;
      context.fillStyle = muted;
      if (detailed) {
        for (const db of [0, -12, -24, -36, -48, -60, -72, -84, -96]) {
          const y = yFor(db);
          context.globalAlpha = db === 0 || db === -96 ? 0.9 : 0.55;
          context.beginPath();
          context.moveTo(plot.left, y);
          context.lineTo(plot.right, y);
          context.stroke();
          context.globalAlpha = 1;
          context.textAlign = "right";
          context.fillText(`${db} dB`, plot.left - 8, y);
        }
        for (const frequency of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
          const x = xFor(frequency);
          context.globalAlpha = 0.45;
          context.beginPath();
          context.moveTo(x, plot.top);
          context.lineTo(x, plot.bottom);
          context.stroke();
          context.globalAlpha = 1;
          context.textAlign = frequency === 20 ? "left" : frequency === 20000 ? "right" : "center";
          context.textBaseline = "top";
          context.fillText(formatFrequency(frequency), x, plot.bottom + 9);
          context.textBaseline = "middle";
        }
      } else {
        for (let row = 1; row < 4; row++) {
          const y = plot.top + (plotHeight * row) / 4;
          context.globalAlpha = 0.6;
          context.beginPath();
          context.moveTo(plot.left, y);
          context.lineTo(plot.right, y);
          context.stroke();
        }
        context.globalAlpha = 1;
      }

      if (values.length > 1) {
        const curvePoints = values.map((point, index) => {
          const previous = values[Math.max(0, index - 1)]!;
          const next = values[Math.min(values.length - 1, index + 1)]!;
          return {
            x: xFor(point.frequency),
            y: yFor(previous.levelDb * 0.2 + point.levelDb * 0.6 + next.levelDb * 0.2),
          };
        });
        const gradient = context.createLinearGradient(0, plot.top, 0, plot.bottom);
        gradient.addColorStop(0, wave);
        gradient.addColorStop(1, wave);
        context.beginPath();
        traceSmoothCurve(context, curvePoints);
        context.lineTo(curvePoints[curvePoints.length - 1]!.x, plot.bottom);
        context.lineTo(curvePoints[0]!.x, plot.bottom);
        context.closePath();
        context.fillStyle = gradient;
        context.globalAlpha = 0.18;
        context.fill();
        context.globalAlpha = 1;
        context.beginPath();
        traceSmoothCurve(context, curvePoints);
        context.strokeStyle = wave;
        context.lineWidth = detailed ? 2 : 1.5;
        context.lineJoin = "round";
        context.lineCap = "round";
        context.stroke();
      }

      if (expanded && cursorFrequency != null) {
        const x = xFor(selected.frequency);
        const y = yFor(selected.levelDb);
        context.setLineDash([4, 4]);
        context.strokeStyle = wave;
        context.globalAlpha = 0.85;
        context.beginPath();
        context.moveTo(x, plot.top);
        context.lineTo(x, plot.bottom);
        context.moveTo(plot.left, y);
        context.lineTo(plot.right, y);
        context.stroke();
        context.setLineDash([]);
        context.globalAlpha = 1;
        context.beginPath();
        context.arc(x, y, 4, 0, Math.PI * 2);
        context.fillStyle = wave;
        context.fill();
      }
    };

    draw(canvasRef.current, false);
    draw(expandedCanvasRef.current, true);
    const resizeObserver = new ResizeObserver(() => {
      draw(canvasRef.current, false);
      draw(expandedCanvasRef.current, true);
    });
    if (canvasRef.current) resizeObserver.observe(canvasRef.current);
    if (expandedCanvasRef.current) resizeObserver.observe(expandedCanvasRef.current);
    return () => resizeObserver.disconnect();
  }, [cursorFrequency, expanded, selected, values]);

  return (
    <>
      <button
        type="button"
        onClick={onExpand}
        className="group relative block w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        aria-label={t("Powiększ wykres widma", "Expand spectrum chart")}
      >
        <canvas ref={canvasRef} className="h-16 w-full sm:h-24 xl:h-32" aria-hidden="true" />
        <span className="absolute bottom-1 right-2 rounded bg-background/85 px-1.5 py-0.5 text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {t("Kliknij, aby powiększyć", "Click to enlarge")}
        </span>
      </button>
      {expanded ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 backdrop-blur-sm sm:p-6"
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
          role="dialog"
          aria-modal="true"
          aria-label={t("Powiększona analiza widma", "Expanded spectrum analysis")}
        >
          <section className="relative w-full max-w-6xl rounded-xl border border-border bg-background p-4 shadow-2xl sm:p-6">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="absolute right-4 top-4 sm:right-6 sm:top-6"
            >
              {t("Zamknij", "Close")}
            </Button>
            <div className="min-h-11 pr-32">
              <h3 className="font-display text-lg font-semibold">
                {t("Analiza widma", "Spectrum analysis")}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {live
                  ? t("Analiza w czasie rzeczywistym", "Real-time analysis")
                  : t("Analiza aktualnego sampla", "Analysis of the current sample")}
              </p>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <SpectrumReadout
                label={t("Częstotliwość", "Frequency")}
                value={formatFrequency(selected.frequency)}
              />
              <SpectrumReadout
                label={t("Poziom", "Level")}
                value={`${selected.levelDb.toFixed(1)} dBFS`}
              />
              <SpectrumReadout
                label={t("Najsilniejszy pik", "Strongest peak")}
                value={`${formatFrequency(peak.frequency)} · ${peak.levelDb.toFixed(1)} dBFS`}
              />
            </div>
            <canvas
              ref={expandedCanvasRef}
              className="mt-4 h-[min(58dvh,520px)] w-full touch-none rounded-lg bg-card"
              onPointerMove={handlePointerMove}
              onPointerLeave={() => setCursorFrequency(null)}
              aria-label={t(
                "Widmo częstotliwości: porusz kursorem, aby odczytać częstotliwość i poziom",
                "Frequency spectrum: move the pointer to read frequency and level",
              )}
            />
            <div className="mt-2 flex justify-between text-xs text-muted-foreground">
              <span>20 Hz</span>
              <span>
                {t("Częstotliwość · skala logarytmiczna", "Frequency · logarithmic scale")}
              </span>
              <span>20 kHz</span>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

function SpectrumReadout({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-mono text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function traceSmoothCurve(
  context: CanvasRenderingContext2D,
  points: Array<{ x: number; y: number }>,
): void {
  const first = points[0];
  if (!first) return;
  context.moveTo(first.x, first.y);
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    const midpointX = (previous.x + current.x) / 2;
    const midpointY = (previous.y + current.y) / 2;
    context.quadraticCurveTo(previous.x, previous.y, midpointX, midpointY);
  }
  const last = points[points.length - 1]!;
  context.quadraticCurveTo(last.x, last.y, last.x, last.y);
}

function formatFrequency(frequency: number): string {
  if (frequency >= 1000) return `${(frequency / 1000).toFixed(frequency >= 10000 ? 1 : 2)} kHz`;
  return `${Math.round(frequency)} Hz`;
}

function Meter({ label, value }: { label: string; value: number }) {
  const visible = Number.isFinite(value) ? value : -96;
  const fill = Math.max(0, Math.min(100, ((visible + 60) / 60) * 100));
  return (
    <div>
      <div className="mb-1 flex justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono tabular-nums">{visible.toFixed(1)} dBFS</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-[width]"
          style={{ width: `${fill}%` }}
        />
      </div>
    </div>
  );
}
