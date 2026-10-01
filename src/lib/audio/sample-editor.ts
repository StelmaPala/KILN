import { extractPeaks, NOTE_NAMES } from "./dsp";
import type { RenderedSample } from "./engine";

export type SampleEditSettings = {
  pitch: number;
  speed: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  gain: number;
  trimStart: number;
  trimEnd: number;
  low: number;
  lowMid: number;
  mid: number;
  highMid: number;
  high: number;
  eqQ: number;
  drive: number;
  driveTone: number;
  driveMix: number;
  compression: number;
  compressorAttack: number;
  compressorRelease: number;
  compressorRatio: number;
  reverb: number;
  reverbDecay: number;
  reverbTone: number;
  reverbPreDelay: number;
  delay: number;
  delayTime: number;
  delayFeedback: number;
  delayTone: number;
  eqEnabled: boolean;
  driveEnabled: boolean;
  compressionEnabled: boolean;
  reverbEnabled: boolean;
  delayEnabled: boolean;
  chorusEnabled: boolean;
  chorus: number;
  chorusRate: number;
  chorusDepth: number;
  flangerEnabled: boolean;
  flangerRate: number;
  flangerDepth: number;
  flangerFeedback: number;
  flangerMix: number;
  bitcrushEnabled: boolean;
  bitcrush: number;
};

export type SpectrumPoint = { frequency: number; levelDb: number };

export const DEFAULT_SAMPLE_EDIT_SETTINGS: SampleEditSettings = {
  pitch: 0,
  speed: 100,
  attack: 0,
  decay: 0.12,
  sustain: 100,
  release: 0.08,
  gain: 100,
  trimStart: 0,
  trimEnd: 100,
  low: 0,
  lowMid: 0,
  mid: 0,
  highMid: 0,
  high: 0,
  eqQ: 0.8,
  drive: 0,
  driveTone: 8000,
  driveMix: 100,
  compression: -18,
  compressorAttack: 0.004,
  compressorRelease: 0.16,
  compressorRatio: 4,
  reverb: 0,
  reverbDecay: 1.8,
  reverbTone: 8000,
  reverbPreDelay: 20,
  delay: 0,
  delayTime: 0.3,
  delayFeedback: 35,
  delayTone: 10000,
  eqEnabled: false,
  driveEnabled: false,
  compressionEnabled: false,
  reverbEnabled: false,
  delayEnabled: false,
  chorusEnabled: false,
  chorus: 28,
  chorusRate: 0.8,
  chorusDepth: 55,
  flangerEnabled: false,
  flangerRate: 0.35,
  flangerDepth: 45,
  flangerFeedback: 25,
  flangerMix: 35,
  bitcrushEnabled: false,
  bitcrush: 8,
};

export async function renderEditedSample(
  sample: RenderedSample,
  settings: SampleEditSettings,
): Promise<RenderedSample> {
  const pitchRate = 2 ** (settings.pitch / 12);
  const playbackRate = pitchRate * (settings.speed / 100);
  const trimStart = Math.max(0, Math.min(99.9, settings.trimStart));
  const trimEnd = Math.max(trimStart + 0.1, Math.min(100, settings.trimEnd));
  const sourceOffset = (trimStart / 100) * sample.buffer.duration;
  const sourceDuration = ((trimEnd - trimStart) / 100) * sample.buffer.duration;
  const duration = sourceDuration / playbackRate;
  const tail = Math.max(
    settings.reverbEnabled && settings.reverb > 0
      ? settings.reverbDecay + settings.reverbPreDelay / 1000
      : 0,
    settings.delayEnabled && settings.delay > 0
      ? settings.delayTime *
          Math.min(
            12,
            Math.max(
              1,
              Math.ceil(Math.log(0.001) / Math.log(Math.max(0.01, settings.delayFeedback / 100))),
            ),
          ) +
          0.05
      : 0,
    settings.release,
  );
  const frameCount = Math.ceil((duration + tail + 0.08) * sample.buffer.sampleRate);
  const offline = new OfflineAudioContext(
    sample.buffer.numberOfChannels,
    Math.max(1, frameCount),
    sample.buffer.sampleRate,
  );
  const source = offline.createBufferSource();
  source.buffer = sample.buffer;
  source.playbackRate.value = playbackRate;

  const envelope = offline.createGain();
  const end = duration;
  const attackEnd = Math.min(settings.attack, end);
  const decayEnd = Math.min(attackEnd + settings.decay, end);
  const sustain = settings.sustain / 100;
  const releaseStart = Math.max(decayEnd, end - settings.release);
  envelope.gain.setValueAtTime(0.0001, 0);
  if (attackEnd > 0) {
    envelope.gain.linearRampToValueAtTime(1, attackEnd);
  } else {
    envelope.gain.setValueAtTime(1, 0);
  }
  if (decayEnd > attackEnd) {
    envelope.gain.linearRampToValueAtTime(sustain, decayEnd);
  }
  if (releaseStart > decayEnd) {
    envelope.gain.setValueAtTime(sustain, releaseStart);
  }
  if (settings.release > 0 && end > releaseStart) {
    envelope.gain.linearRampToValueAtTime(0.0001, end);
  }

  const low = offline.createBiquadFilter();
  low.type = "lowshelf";
  low.frequency.value = 120;
  low.gain.value = settings.eqEnabled ? settings.low : 0;
  const lowMid = offline.createBiquadFilter();
  lowMid.type = "peaking";
  lowMid.frequency.value = 400;
  lowMid.Q.value = settings.eqQ;
  lowMid.gain.value = settings.eqEnabled ? settings.lowMid : 0;
  const mid = offline.createBiquadFilter();
  mid.type = "peaking";
  mid.frequency.value = 1200;
  mid.Q.value = settings.eqQ;
  mid.gain.value = settings.eqEnabled ? settings.mid : 0;
  const highMid = offline.createBiquadFilter();
  highMid.type = "peaking";
  highMid.frequency.value = 4000;
  highMid.Q.value = settings.eqQ;
  highMid.gain.value = settings.eqEnabled ? settings.highMid : 0;
  const high = offline.createBiquadFilter();
  high.type = "highshelf";
  high.frequency.value = 10000;
  high.gain.value = settings.eqEnabled ? settings.high : 0;

  const shaper = offline.createWaveShaper();
  const curve = new Float32Array(1024);
  const amount = 1 + settings.drive / 8;
  for (let i = 0; i < curve.length; i++) {
    const value = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(value * amount) / Math.tanh(amount);
  }
  shaper.curve = curve;
  shaper.oversample = "4x";
  const driveTone = offline.createBiquadFilter();
  driveTone.type = "lowpass";
  driveTone.frequency.value = settings.driveTone;
  const driveDry = offline.createGain();
  const driveWet = offline.createGain();
  driveDry.gain.value = 1 - settings.driveMix / 100;
  driveWet.gain.value = settings.driveMix / 100;
  const driveSum = offline.createGain();

  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.value = settings.compressionEnabled ? settings.compression : 0;
  compressor.knee.value = 12;
  compressor.ratio.value = settings.compressionEnabled ? settings.compressorRatio : 1;
  compressor.attack.value = settings.compressorAttack;
  compressor.release.value = settings.compressorRelease;

  const bitCrusher =
    settings.bitcrushEnabled && settings.bitcrush > 0 ? offline.createWaveShaper() : null;
  if (bitCrusher) {
    const bits = Math.max(2, 16 - Math.round(settings.bitcrush * 0.14));
    const levels = 2 ** (bits - 1);
    const quantizeCurve = new Float32Array(4096);
    for (let index = 0; index < quantizeCurve.length; index += 1) {
      const input = (index * 2) / (quantizeCurve.length - 1) - 1;
      quantizeCurve[index] = Math.round(input * levels) / levels;
    }
    bitCrusher.curve = quantizeCurve;
    bitCrusher.oversample = "none";
  }

  const master = offline.createGain();
  master.gain.value = settings.gain / 100;
  source.connect(envelope);
  envelope.connect(low);
  low.connect(lowMid);
  lowMid.connect(mid);
  mid.connect(highMid);
  if (settings.driveEnabled && settings.drive > 0) {
    highMid.connect(high).connect(shaper);
    shaper.connect(driveTone);
    high.connect(driveDry).connect(driveSum);
    driveTone.connect(driveWet).connect(driveSum);
    driveSum.connect(compressor);
  } else {
    highMid.connect(high).connect(compressor);
  }
  compressor.connect(bitCrusher ?? master);
  if (bitCrusher) bitCrusher.connect(master);
  master.connect(offline.destination);

  if (settings.reverbEnabled && settings.reverb > 0) {
    const convolver = offline.createConvolver();
    const reverbAmount = settings.reverb / 100;
    convolver.buffer = createImpulse(offline, settings.reverbDecay);
    const tone = offline.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = settings.reverbTone;
    const preDelay = offline.createDelay(0.1);
    preDelay.delayTime.value = settings.reverbPreDelay / 1000;
    const wet = offline.createGain();
    wet.gain.value = reverbAmount;
    compressor.connect(preDelay).connect(convolver);
    convolver.connect(tone).connect(wet);
    wet.connect(master);
  }

  if (settings.delayEnabled && settings.delay > 0) {
    const delay = offline.createDelay(1);
    const delayAmount = settings.delay / 100;
    delay.delayTime.value = settings.delayTime;
    const feedback = offline.createGain();
    feedback.gain.value = Math.min(0.92, settings.delayFeedback / 100);
    const tone = offline.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = settings.delayTone;
    const wet = offline.createGain();
    wet.gain.value = delayAmount;
    compressor.connect(delay);
    delay.connect(tone);
    tone.connect(wet);
    wet.connect(master);
    tone.connect(feedback);
    feedback.connect(delay);
  }

  if (settings.chorusEnabled && settings.chorus > 0) {
    const delay = offline.createDelay(0.06);
    const lfo = offline.createOscillator();
    const modulation = offline.createGain();
    const wet = offline.createGain();
    delay.delayTime.value = 0.018;
    modulation.gain.value = (settings.chorusDepth / 100) * 0.009;
    lfo.frequency.value = settings.chorusRate;
    wet.gain.value = (settings.chorus / 100) * 0.5;
    lfo.connect(modulation).connect(delay.delayTime);
    compressor.connect(delay).connect(wet).connect(master);
    lfo.start(0);
  }

  if (settings.flangerEnabled && settings.flangerDepth > 0) {
    const delay = offline.createDelay(0.03);
    const feedback = offline.createGain();
    const lfo = offline.createOscillator();
    const modulation = offline.createGain();
    const wet = offline.createGain();
    delay.delayTime.value = 0.003;
    feedback.gain.value = Math.min(0.8, settings.flangerFeedback / 100);
    lfo.frequency.value = settings.flangerRate;
    modulation.gain.value = (settings.flangerDepth / 100) * 0.0025;
    wet.gain.value = settings.flangerMix / 100;
    lfo.connect(modulation).connect(delay.delayTime);
    compressor.connect(delay).connect(wet).connect(master);
    delay.connect(feedback).connect(delay);
    lfo.start(0);
  }

  source.start(0, sourceOffset, sourceDuration);
  const buffer = await offline.startRendering();
  const nextBpm =
    sample.bpm == null ? undefined : Math.round(sample.bpm * (settings.speed / 100) * pitchRate);
  const scale = transposeScale(sample.scale, settings.pitch);
  const subtitle = transposeNote(sample.subtitle, settings.pitch);
  return {
    ...sample,
    buffer,
    peaks: extractPeaks(buffer, 160),
    duration: buffer.duration,
    bpm: nextBpm,
    scale,
    subtitle,
  };
}

function createImpulse(context: OfflineAudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const envelope = (1 - i / length) ** 2.4;
      data[i] = (Math.random() * 2 - 1) * envelope;
    }
  }
  return impulse;
}

export function measureSample(buffer: AudioBuffer): { peakDb: number; rmsDb: number } {
  let peak = 0;
  let sumSquares = 0;
  let count = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      const value = data[i] ?? 0;
      peak = Math.max(peak, Math.abs(value));
      sumSquares += value * value;
      count++;
    }
  }
  const toDb = (value: number) => (value > 0 ? 20 * Math.log10(value) : -Infinity);
  return {
    peakDb: toDb(peak),
    rmsDb: toDb(Math.sqrt(sumSquares / Math.max(1, count))),
  };
}

export function sampleSpectrum(buffer: AudioBuffer, size = 4096): SpectrumPoint[] {
  const data = buffer.getChannelData(0);
  const start = Math.max(0, Math.floor((data.length - size) / 2));
  const available = Math.min(size, data.length - start);
  const bins = 64;
  const spectrum = new Array<SpectrumPoint>(bins);
  for (let bin = 0; bin < bins; bin++) {
    const frequency = 20 * 1000 ** (bin / (bins - 1));
    const frequencyBin = Math.min(
      size / 2 - 1,
      Math.max(1, Math.round((frequency * size) / buffer.sampleRate)),
    );
    const omega = (2 * Math.PI * frequencyBin) / size;
    let real = 0;
    let imaginary = 0;
    let windowSum = 0;
    for (let i = 0; i < available; i++) {
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, available - 1));
      const value = (data[start + i] ?? 0) * window;
      windowSum += window;
      real += value * Math.cos(omega * i);
      imaginary -= value * Math.sin(omega * i);
    }
    const amplitude = (2 * Math.sqrt(real * real + imaginary * imaginary)) / Math.max(1, windowSum);
    spectrum[bin] = {
      frequency,
      levelDb: amplitude > 0 ? Math.max(-120, 20 * Math.log10(amplitude)) : -120,
    };
  }
  return spectrum;
}

function transposeScale(scale: string | undefined, semitones: number): string | undefined {
  if (!scale || semitones === 0) return scale;
  const match = scale.match(/^([A-G](?:#)?)(.*)$/);
  if (!match) return scale;
  const key = NOTE_NAMES.indexOf(match[1] as (typeof NOTE_NAMES)[number]);
  if (key < 0) return scale;
  const transposed = (((key + semitones) % 12) + 12) % 12;
  return `${NOTE_NAMES[transposed]}${match[2]}`;
}

function transposeNote(note: string | undefined, semitones: number): string | undefined {
  if (!note || semitones === 0) return note;
  const match = note.match(/^([A-G](?:#)?)(-?\d+)$/);
  if (!match) return note;
  const noteIndex = NOTE_NAMES.indexOf(match[1] as (typeof NOTE_NAMES)[number]);
  if (noteIndex < 0) return note;
  const midi = (Number(match[2]) + 1) * 12 + noteIndex + semitones;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${octave}`;
}
