const container = document.getElementById("comparisons");
const versions = {
  gestures: "Smoothed gestures",
  drive: "Bass-preserving drive",
  reverb: "Damped late tail",
  grains: "Bounded grain drift",
  journey: "Bass-aware crossfade",
};

function element(tag, label, parent) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  parent.append(node);
  return node;
}

async function setup() {
  const {trials, renderPair} = await import("./dsp-trial-render.mjs");
  const manifest = await fetch("./dsp-audio/manifest.json").then(response => response.ok ? response.json() : null).catch(() => null);
  container.replaceChildren();
  let active;
  for (const trial of trials) {
    const row = element("section", "", container);
    element("h2", trial.title, row);
    element("p", trial.hint, row);
    const switches = element("div", "", row);
    switches.className = "switches";
    const buttons = ["A · Reference", "B · " + versions[trial.mode]].map(label => element("button", label, switches));
    const player = element("audio", "", row);
    player.controls = true;
    player.preload = "none";
    player.hidden = true;
    player.setAttribute("aria-label", trial.title);
    const status = element("div", "", row);
    status.className = "status";
    status.setAttribute("role", "status");
    const link = element("a", "Try this change on its own", row);
    link.href = "../?dsp=" + trial.mode;
    const cached = manifest?.[trial.id];
    let sources = cached && ["a", "b"].map(side => "./dsp-audio/" + trial.id + "-" + side + ".wav");
    let current = -1;
    player.addEventListener("play", () => {
      if (active && active !== player) active.pause();
      active = player;
    });
    for (const [i, button] of buttons.entries()) {
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", async () => {
        try {
          if (!sources) {
            if (active) active.pause();
            buttons.forEach(control => { control.disabled = true; });
            status.textContent = "Rendering both clips in your browser…";
            await new Promise(resolve => setTimeout(resolve, 50));
            const {blobs, stats} = await renderPair(trial.id);
            sources = blobs.map(blob => URL.createObjectURL(blob));
            status.textContent = stats.seconds + " s · 48 kHz stereo · seed " + stats.seed;
          }
          if (current !== i) {
            const position = player.ended ? 0 : player.currentTime;
            player.src = sources[i];
            player.currentTime = position;
            buttons.forEach((control, j) => control.setAttribute("aria-pressed", String(j === i)));
            current = i;
          }
          player.hidden = false;
          await player.play().catch(() => {
            if (player.error) throw Error("The audio clip could not be loaded.");
            status.textContent = "Press Play to hear the selected clip.";
          });
        } catch (error) {
          status.textContent = error.message;
        } finally {
          buttons.forEach(control => { control.disabled = false; });
        }
      });
    }
  }
}

setup().catch(error => { container.textContent = error.message; });
