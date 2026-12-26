/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { createBassPreservingDrive, createOversampledDrive } from "./live-drive.mjs";
import { globalEffects } from "./effects.mjs";
import {
  createCatalogEngine, createBreathingCathedral, createGlacialPressure, createGrainCloud, createSimpleDrone, createTremorCartography,
} from "./simple-drone.mjs";

class DronePilotProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { snapshot, initial, volume, layerMix, oversampledDrive, variants = [] } }) {
    super();
    const createEngine = initial.catalog ? createCatalogEngine : {
      "Simple Drone": createSimpleDrone,
      "Glacial Pressure": createGlacialPressure,
      "Tremor Cartography": createTremorCartography,
      "Grain Cloud": createGrainCloud,
      "Breathing Cathedral": createBreathingCathedral,
    }[snapshot.synthesis_constructor.preset.meta.name];
    const preset = snapshot.synthesis_constructor.preset;
    if (initial.catalog) {
      const splitDrive = variants.includes("drive");
      const drive = (oversampledDrive || splitDrive) && (preset.saturation > 0 || initial.curves.saturation);
      const processor = drive && (splitDrive ? createBassPreservingDrive(sampleRate) : createOversampledDrive());
      this.engine = createCatalogEngine(snapshot, initial, sampleRate, processor, variants);
    } else {
      this.engine = createEngine(snapshot, initial, sampleRate);
    }
    this.engine.setMix(layerMix, true);
    this.peaks = new Float32Array(initial.layers.length);
    this.meterFrames = 0;
    this.intentionalSilence = layerMix?.every(control => control.muted);
    this.active = true;
    this.target = volume;
    this.gain = 0;
    this.smoothing = 1 - Math.exp(-1 / (0.015 * sampleRate));
    this.pendingControl = null;
    this.started = false;
    this.port.onmessage = ({ data }) => {
      if (data.type === "dispose") {
        this.active = false;
      } else if (data.type === "layer-mix") {
        this.engine.setMix(data.controls);
        this.intentionalSilence = data.controls.every(control => control.muted);
      } else if (data.type === "volume" && Number.isFinite(data.value)) {
        this.target = Math.max(0, Math.min(1, data.value));
        this.pendingControl = data.id;
      }
    };
  }

  process(_inputs, outputs) {
    if (!this.active) return false;
    const [left, right] = outputs[0];
    this.engine.render(left, right, this.peaks);
    this.meterFrames += left.length;
    if (this.meterFrames >= sampleRate / 10) {
      this.port.postMessage({type:"meters", peaks:this.peaks});
      this.peaks.fill(0);
      this.meterFrames = 0;
    }
    if (this.pendingControl !== null) {
      this.port.postMessage({ type: "volume", id: this.pendingControl });
      this.pendingControl = null;
    }
    let peak = 0;
    for (let i = 0; i < left.length; i++) {
      this.gain += (this.target - this.gain) * this.smoothing;
      if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) {
        left.fill(0);
        right.fill(0);
        throw new Error("Nonfinite Browser Audio output");
      }
      left[i] *= this.gain;
      right[i] *= this.gain;
      if (!this.started) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    }
    if (!this.started && (peak > 0.0001 || this.intentionalSilence)) {
      this.started = true;
      this.port.postMessage({ type: "started" });
    }
    return true;
  }
}

registerProcessor("mantice-drone-pilot", DronePilotProcessor);

class PostEffectsProcessor extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super();
    this.post = globalEffects(processorOptions, sampleRate, processorOptions.curve);
  }

  process([input], [output]) {
    if (!input.length) return false;
    for (let c = 0; c < 2; c++) {
      const apply = this.post[c];
      const source = input[c] || input[0];
      const target = output[c] || output[0];
      for (let i = 0; i < target.length; i++) target[i] = apply(source[i] || 0);
    }
    return true;
  }
}
registerProcessor("mantice-post-effects", PostEffectsProcessor);
