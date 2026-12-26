/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { encodePilotWav, renderGlacialPressure } from "./simple-drone.mjs";

export function prepareImpulse(context, source, kernel, trim) {
  if (source.sampleRate !== context.sampleRate * 2 || source.numberOfChannels !== 2) {
    throw new Error("The reverb impulse must be stereo at twice the export sample rate");
  }
  const trimming = trim > 0 && trim < 1;
  const frames = Math.floor(Math.ceil(source.length / 2) * (trimming ? trim : 1));
  const impulse = context.createBuffer(2, frames, context.sampleRate);
  const center = (kernel.length - 1) / 2;
  const fade = trimming ? Math.floor(0.1 * frames) : 0;
  for (let channel = 0; channel < 2; channel++) {
    const input = source.getChannelData(channel);
    const output = impulse.getChannelData(channel);
    for (let frame = 0; frame < frames; frame++) {
      let sample = 0;
      for (let k = 0; k < kernel.length; k++) {
        const index = 2 * frame + center - k;
        if (index >= 0 && index < input.length) sample += kernel[k] * input[index];
      }
      const remaining = frames - 1 - frame;
      output[frame] = remaining < fade ? sample * remaining / (fade - 1) : sample;
    }
  }
  return impulse;
}

export async function renderGlacialPressureWav(snapshot, initial, impulseWav) {
  return renderConvolvedWav(renderGlacialPressure(snapshot, initial), snapshot, initial, impulseWav);
}

export async function renderConvolvedWav(dry, snapshot, initial, impulseWav) {
  const rate = initial.sampleRate;
  const frames = dry[0].length;
  const decoder = new OfflineAudioContext(2, 1, rate * 2);
  const original = await decoder.decodeAudioData(impulseWav.slice(0));
  const context = new OfflineAudioContext(2, frames, rate);
  const { mix, decay_trim: trim } = snapshot.resolved_export_preset.reverb;
  const reverb = context.createConvolver();
  reverb.normalize = false;
  reverb.buffer = prepareImpulse(context, original, initial.irResampleKernel, trim);

  const source = context.createBufferSource();
  const buffer = context.createBuffer(2, frames, rate);
  dry.forEach((samples, channel) => buffer.copyToChannel(samples, channel));
  source.buffer = buffer;
  source.connect(reverb).connect(context.destination);
  source.start();
  const wetBuffer = await context.startRendering();
  const wet = dry.map((_, channel) => wetBuffer.getChannelData(channel));

  const energy = (channels) => {
    let squares = 0;
    for (const samples of channels) {
      for (const sample of samples) squares += sample * sample;
    }
    return Math.sqrt(squares / (2 * frames)) + 1e-10;
  };
  const wetGain = mix * energy(dry) / energy(wet);
  for (let channel = 0; channel < 2; channel++) {
    for (let i = 0; i < frames; i++) {
      dry[channel][i] = (1 - mix) * dry[channel][i] + wetGain * wet[channel][i];
    }
  }
  return encodePilotWav(dry, initial);
}
