import { connectVoice, matchImpulseRate, prepareLiveImpulse } from "../../engine/static/browser-audio/playback.mjs";
export { prepareLiveImpulse };

const workletUrl = new URL("../../engine/static/browser-audio/simple-drone-worklet.mjs", import.meta.url);
const crossfadeSeconds = 0.06;
const delay = (seconds) => new Promise(resolve => setTimeout(resolve, seconds * 1000));

export function setupLivePlayback(presets) {
  const play = document.querySelector("#play");
  const stop = document.querySelector("#stop");
  const selector = document.querySelector("#live-preset");
  const volume = document.querySelector("#volume");
  const status = document.querySelector("#live-status");
  const timing = document.querySelector("#live-timing");
  if (typeof AudioContext === "undefined" || !window.isSecureContext) {
    status.textContent = "Live playback requires Web Audio in a secure context.";
    return;
  }

  let session = null;
  let busy = false;
  let nextControlId = 0;

  function updateButtons() {
    const interrupted = session && session.context.state !== "running";
    play.textContent = interrupted ? "Resume" : "Play";
    play.disabled = busy || (session !== null && !interrupted);
    stop.disabled = busy || session === null;
    selector.disabled = busy || Boolean(interrupted);
  }

  function showState(current) {
    if (session !== current || busy) return;
    status.textContent = current.context.state === "running"
      ? `Playing ${current.voice.name} at ${current.context.sampleRate.toLocaleString()} Hz.`
      : "Playback paused. Press Resume to continue.";
    updateButtons();
  }

  function release(current, voice) {
    if (!current.voices.delete(voice)) return;
    voice.node.port.postMessage({ type: "dispose" });
    voice.node.port.close();
    for (const node of voice.nodes) node.disconnect();
  }

  async function close(current, fade = false) {
    if (session !== current) return;
    session = null;
    if (fade && current.context.state === "running") {
      current.output.gain.setTargetAtTime(0, current.context.currentTime, 0.006);
      await delay(0.035);
    }
    for (const voice of current.voices) release(current, voice);
    current.output.disconnect();
    if (current.context.state !== "closed") await current.context.close();
  }

  async function addVoice(current, key, requestedAt) {
    const { context } = current;
    const { snapshot, initial, impulse, prepareForRate } = presets[key];
    const reverb = snapshot.resolved_export_preset.reverb;
    if (impulse && !current.impulses.has(impulse)) {
      current.impulses.set(impulse, await matchImpulseRate(context, impulse));
    }
    if (session !== current) return null;
    const output = context.createGain();
    output.gain.value = 0;
    const node = new AudioWorkletNode(context, "mantice-drone-pilot", {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: {
        snapshot,
        initial: prepareForRate ? prepareForRate(context.sampleRate) : initial,
        volume: Number(volume.value),
      },
    });
    const name = snapshot.synthesis_constructor.preset.meta.name;
    const voice = { key, name, node, output, nodes: [node, output] };
    current.voices.add(voice);

    node.port.onmessage = ({ data }) => {
      if (session !== current || current.voice !== voice) return;
      if (data.type === "started") {
        timing.textContent = `First audible block: ${Math.round(performance.now() - requestedAt)} ms.`;
      } else if (data.type === "volume" && voice.control?.id === data.id) {
        timing.textContent = `Volume received: ${Math.round(performance.now() - voice.control.at)} ms.`;
      }
    };
    node.addEventListener("processorerror", async () => {
      if (session !== current || current.voice !== voice) return;
      await close(current);
      status.textContent = "Playback stopped after an audio processing error.";
      updateButtons();
    });

    try {
      voice.nodes.push(...connectVoice(
        context, node, output, current.impulses.get(impulse), reverb, initial.liveReverbRmsGain,
      ));

      output.connect(current.output);
      const old = current.voice;
      current.voice = voice;
      const now = context.currentTime;
      output.gain.setValueAtTime(old ? 0 : 1, now);
      if (old) {
        const end = now + crossfadeSeconds;
        output.gain.linearRampToValueAtTime(1, end);
        old.output.gain.setValueAtTime(1, now);
        old.output.gain.linearRampToValueAtTime(0, end);
        await delay(crossfadeSeconds + 0.03);
        release(current, old);
      }
      return voice;
    } catch (error) {
      release(current, voice);
      throw error;
    }
  }

  play.addEventListener("click", async () => {
    busy = true;
    updateButtons();
    const requestedAt = performance.now();
    let failed = false;
    try {
      if (session) {
        await session.context.resume();
      } else {
        timing.textContent = "";
        status.textContent = "Starting playback…";
        const context = new AudioContext();
        const current = {
          context, output: context.createGain(), voices: new Set(), impulses: new Map(), voice: null,
        };
        session = current;
        context.addEventListener("statechange", () => showState(current));
        // Invoke resume from the click handler before waiting for module loading.
        await Promise.all([context.resume(), context.audioWorklet.addModule(workletUrl)]);
        current.output.connect(context.destination);
        await addVoice(current, selector.value, requestedAt);
      }
    } catch (error) {
      failed = true;
      if (session && !session.voice) await close(session);
      status.textContent = error.message;
    } finally {
      busy = false;
      if (session && !failed) showState(session);
      updateButtons();
    }
  });

  selector.addEventListener("change", async () => {
    const current = session;
    if (!current || current.voice.key === selector.value) return;
    busy = true;
    timing.textContent = "";
    updateButtons();
    try {
      await addVoice(current, selector.value, performance.now());
    } catch (error) {
      selector.value = current.voice.key;
      status.textContent = error.message;
      return;
    } finally {
      busy = false;
      updateButtons();
    }
    showState(current);
  });

  stop.addEventListener("click", async () => {
    busy = true;
    updateButtons();
    try {
      await close(session, true);
      status.textContent = "Stopped.";
    } finally {
      busy = false;
      updateButtons();
    }
  });

  volume.addEventListener("input", () => {
    const voice = session?.voice;
    if (!voice) return;
    const id = ++nextControlId;
    voice.control = { id, at: performance.now() };
    voice.node.port.postMessage({ type: "volume", value: Number(volume.value), id });
  });

  document.addEventListener("visibilitychange", () => {
    if (session) showState(session);
  });
  updateButtons();
}
