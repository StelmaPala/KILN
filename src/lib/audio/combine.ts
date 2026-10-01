import { rand, randInt } from "./dsp";
import { renderSample, wrapSample, type RenderedSample } from "./engine";

export type CombineSource = {
  name: string;
  buffer: AudioBuffer;
};

const OUTPUT_LIMIT_SECONDS = 12;

export async function combineSamples(sources: CombineSource[]): Promise<RenderedSample[]> {
  if (sources.length === 0 || sources.length > 5) {
    throw new Error("Choose between one and five samples to combine.");
  }

  const outputs = await Promise.all([
    renderLayered(sources),
    renderChopped(sources),
    renderReversed(sources),
  ]);
  return outputs;
}

async function renderLayered(sources: CombineSource[]): Promise<RenderedSample> {
  const duration = Math.min(
    OUTPUT_LIMIT_SECONDS,
    Math.max(...sources.map((source) => source.buffer.duration)),
  );
  const buffer = await renderSample(duration, (ctx, dest) => {
    const gainPerSource = 0.76 / Math.sqrt(sources.length);
    sources.forEach(({ buffer: input }, index) => {
      const source = ctx.createBufferSource();
      source.buffer = input;
      source.playbackRate.value = 2 ** (choice([-5, -2, 0, 3, 5]) / 12);

      const gain = ctx.createGain();
      gain.gain.value = gainPerSource;
      const pan = ctx.createStereoPanner();
      pan.pan.value = sources.length === 1 ? 0 : -0.65 + (1.3 * index) / (sources.length - 1);
      source.connect(gain);
      gain.connect(pan);
      pan.connect(dest);
      source.start();
    });
  });

  return wrapSample(buffer, {
    title: "Łączenie · Warstwy",
    subtitle: sourceNames(sources),
    filename: "kiln-laczenie-warstwy.wav",
  });
}

async function renderChopped(sources: CombineSource[]): Promise<RenderedSample> {
  const bpm = randInt(96, 136);
  const duration = Math.min(OUTPUT_LIMIT_SECONDS, (8 * 60) / bpm);
  const stepDuration = 60 / bpm / 4;
  const buffer = await renderSample(duration, (ctx, dest) => {
    const steps = Math.floor(duration / stepDuration);
    for (let step = 0; step < steps; step++) {
      const input = sources[(step + Math.floor(step / 3)) % sources.length]!.buffer;
      const start = step * stepDuration;
      const segmentDuration = Math.min(stepDuration * (step % 4 === 0 ? 2 : 1), duration - start);
      const maxOffset = Math.max(0, input.duration - segmentDuration);
      const offset = Math.random() * maxOffset;
      const source = ctx.createBufferSource();
      source.buffer = input;
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.64, start + Math.min(0.004, segmentDuration / 4));
      gain.gain.setValueAtTime(0.64, Math.max(start + 0.004, start + segmentDuration - 0.008));
      gain.gain.linearRampToValueAtTime(0.0001, start + segmentDuration);
      pan.pan.value = rand(-0.35, 0.35);
      source.connect(gain);
      gain.connect(pan);
      pan.connect(dest);
      source.start(start, offset, segmentDuration);
    }
  });

  return wrapSample(buffer, {
    title: "Łączenie · Cięcia rytmiczne",
    subtitle: `${bpm} BPM · ${sourceNames(sources)}`,
    bpm,
    filename: "kiln-laczenie-ciecia-rytmiczne.wav",
  });
}

async function renderReversed(sources: CombineSource[]): Promise<RenderedSample> {
  const duration = Math.min(
    OUTPUT_LIMIT_SECONDS,
    Math.max(...sources.map((source) => source.buffer.duration)),
  );
  const buffer = await renderSample(duration, (ctx, dest) => {
    const gainPerSource = 0.7 / Math.sqrt(sources.length);
    sources.forEach(({ buffer: input }, index) => {
      const reversed = reverseBuffer(ctx, input);
      const source = ctx.createBufferSource();
      source.buffer = reversed;
      source.playbackRate.value = 2 ** (choice([-7, -3, 0, 2]) / 12);

      const filter = ctx.createBiquadFilter();
      filter.type = index % 2 === 0 ? "lowpass" : "highpass";
      filter.frequency.value = index % 2 === 0 ? rand(900, 5000) : rand(900, 2600);

      const gain = ctx.createGain();
      gain.gain.value = gainPerSource;
      const pan = ctx.createStereoPanner();
      pan.pan.value = sources.length === 1 ? 0 : -0.7 + (1.4 * index) / (sources.length - 1);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(pan);
      pan.connect(dest);
      source.start(index * 0.08);
    });
  });

  return wrapSample(buffer, {
    title: "Łączenie · Odwrócona tekstura",
    subtitle: sourceNames(sources),
    filename: "kiln-laczenie-odwrocona-tekstura.wav",
  });
}

function reverseBuffer(ctx: BaseAudioContext, input: AudioBuffer): AudioBuffer {
  const reversed = ctx.createBuffer(input.numberOfChannels, input.length, input.sampleRate);
  for (let channel = 0; channel < input.numberOfChannels; channel++) {
    const source = input.getChannelData(channel);
    const destination = reversed.getChannelData(channel);
    for (let frame = 0; frame < input.length; frame++) {
      destination[frame] = source[input.length - frame - 1] ?? 0;
    }
  }
  return reversed;
}

function sourceNames(sources: CombineSource[]): string {
  return sources
    .map((source) => source.name)
    .join(" + ")
    .slice(0, 80);
}

function choice<T>(values: readonly T[]): T {
  return values[Math.floor(Math.random() * values.length)]!;
}
