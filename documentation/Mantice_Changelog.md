# Mantice changelog

[Return to the README](../README.md) · [Technical reference](Mantice_Technical_Reference.md)

Historical release notes migrated from the previous README; these document earlier versions rather than guaranteeing current browser support.

## What's New in V26.0

### Parameter Automation

Every parameter can now evolve over the duration of a render or stream. Open the **Automation** card and enable any global or per-layer parameter. Each row shows a compact inline breakpoint editor — up to three nodes with configurable timing (t%), value, and curve shape (linear / exponential / S-curve). Click the shape label to cycle through shapes; `+ mid` adds a midpoint at the largest gap; `− mid` removes it.

Five **global templates** (Journey, Arc, Breathe, Meditate, Sunrise) appear as quick-set pills at the top of the card — one click wires up a coherent automation across multiple parameters so you don't have to start from scratch.

The YAML format is backward-compatible: existing `{start, end, shape}` V1/V2 automation blocks are auto-promoted to V3 breakpoints on load.

### Just Intonation (JI) Tuning Mode

Enable **JI** in the Synth tab (or globally). Instead of snapping each layer root to 12-TET, all layer roots are derived from a single tonic via exact rational fractions (e.g. 3/2 for a perfect fifth, 5/4 for a major third). Intervals between layers are therefore pure — no beating on sustained drones. A `●` dot in the layer header confirms JI is active. Existing decimal-ratio presets still load without change.

### Audio Quality Improvements

- **4× oversampled master saturation** — the tanh waveshaper now runs at 4× internal sample rate to eliminate aliasing artefacts on harmonically rich material
- **True look-ahead limiter on render path** — replaces the per-chunk peak scaler; no more gain steps at chunk boundaries in exported files
- **Streaming click fixes** — five independent artefact sources eliminated: chunk-boundary gain jumps, AudioContext / engine sample-rate mismatch, air-state discontinuity across chunks, per-chunk noise rescaling, and chorus delay-line underflow

### UI Polish

- Spread & Blend controls moved under **Voice** (Synth tab), where they belong alongside the oscillator stack
- Generator panel compacted — FM/Sub controls on line 1, Harm/Chord/Maj on line 2; clean 2×3 mood grid

---

## What's New in V25.0

### Signal Chain Overhaul

- **Earth & Air moved post-reverb** — sub-bass rumble and breath texture are now added _after_ FDN Reverb so they remain dry and uncoloured by the room
- **Binaural moved last** — psychoacoustic L/R difference now reaches headphones without any further processing; carrier and detune modes both corrected
- **Streaming binaural** — binaural was silently absent from the real-time web preview; now fully implemented with energy-preserving `cos²/sin²` detune mode and proper carrier-pair sine generation
- **Preview = Export parity** — `DroneEngine` now delegates to `StreamingDroneEngine`, so CLI exports (`python main.py`) and the web "Render" button produce identical output

### Shimmer FX (Global)

- New global effect: **Shimmer** — two read heads on a circular buffer advance at `2^(semitones/12)` speed with Hann cross-fading (`sin²+cos²=1`); feedback creates an ever-building ethereal tail
- Selectable intervals: −12 / +5 / +7 / +12 / +19 / +24 semitones
- Position in chain: after FDN Reverb, before Earth & Air
- Tab added to **Global FX** card in UI (order: Reverb → Shimmer → Earth & Air → Binaural)

### Per-Layer Flanger & Phaser

- **Global Flanger removed** — flanger is now a per-layer effect with independent `flanger_wet/rate/depth/feedback`
- **Per-Layer Phaser added** — 4-stage all-pass phase modulator per layer with `phaser_wet/rate/depth/center_hz/feedback/stages`
- 9 presets migrated from global flanger to per-layer (Deep Orbit, Gear Meditation, Ice Cathedral, Solar Flare, Delta Pulse, Stellar Vowel, Liquid Chrome, Magnetic Sweep, Resonant Cave)

### Layer UI Reorganisation

- Layer parameters split into four sub-tabs: **Synth** / **Filter** / **Space** / **FX**
- FX tab contains: Chorus, Flanger, Phaser

---

## What's New in V21.0

### Subtractive Synthesis
- New layer type: **Subtractive** — dual detuned oscillator pairs (saw/square/triangle) + sine sub-oscillator one octave below
- Classic Reese bass character: set waveform=saw, detune=15–25 cents, sub_mix=0.4–0.6
- Per-layer **biquad filter** (LP/HP/BP) with resonance, applied after synthesis
- Filter **LFO** modulates cutoff with sine/triangle/square at configurable rate and depth

### UI Restructuring
- Layer parameters reorganised into sub-tabs: **Synth** / **Filter** / **Space** / **FX**
- New **Global FX** card consolidates Binaural, Reverb, and Earth & Air in one place
- **Add / Remove** layer buttons (max 5 layers)
- Solo toggle now correctly un-solos on second click
- Chorus label added in FX tab

### Generator Improvements
- Generator now picks **FM or Subtractive** layers per mood profile (checkboxes: ☑ FM ☑ Subtractive)
- Layers capped at 3, voices at 12 (FM) / 6 (Subtractive) for streaming safety
- Mood-specific subtractive character: waveform, detune range, filter type, LFO rate/depth

### New Presets
| Preset | Category | Showcase |
|--------|----------|----------|
| **Reese Protocol** | experimental | Saw Reese bass + LP filter sweep + sub floor |
| **Steel Cathedral** | cinematic | Triangle choir + LP/BP moving filters + hall reverb |

### Bug Fixes
- Mutate after Generate now works correctly (nested v2 structure reconstruction)
- `preset_loader.py`: filter and subtractive fields now survive normalisation

---

## What's New in V15.0

### Audio Engine

- **Harmonic overtones** — each voice generates configurable partials (1–16) with exponential decay
- **Filtered noise** — per-layer noise injection (white/pink/brown) for organic texture
- **Soft saturation** — master bus warmth via normalized tanh waveshaping
- **Elevation panning** — HRTF-inspired vertical positioning with 5 motion patterns and 800 Hz crossover filtering

### New Presets

| Preset | Category | Showcase |
|--------|----------|----------|
| Cathedral Ascension | sacred | 4-layer vertical journey, earth to heaven |
| Breath of the Forest | experimental | Organic noise textures, natural movement |
| Singing Bowls | ritual | 8 harmonics, metallic inharmonic ratios |

### UI (from V13–V14)

- Aurora ribbon visualization (per-layer, frequency-reactive)
- Log-scale spectrum analyzer (20 Hz – Nyquist)
- Transport buttons in header bar
- 50/50 visualizer/spectrum layout

---

## What's new in V10.0

### Web UI

A full browser-based interface for MANTICE — no Node.js, no build step. Just Python.

```bash
python main.py --gui
```

### Voice cap: max 20 voices per layer

All presets have been capped to a maximum of 20 voices per layer.

### Architecture

```
python main.py --gui          →  engine/web_server.py  →  browser
python main.py --name "Om"    →  same engine core      →  file export
```

---

## What's new in V9.0

### Binaural beats

Binaural beats produce a phantom rhythmic pulse perceived in the brain when
slightly different frequencies are played to each ear. Requires **headphones**.

**Two modes:**

| Mode | How it works | Best for |
|------|-------------|----------|
| `detune` | Each voice is split into L/R with ±beat_hz/2 offset | Organic, integrated with musical content |
| `carrier` | Adds a dedicated pure-sine pair at a specified carrier frequency | Clinical precision, independent of music |

**Preset YAML syntax:**

```yaml
binaural:
  enabled: true
  method: detune          # or "carrier"
  beat_hz: 6.0            # perceived beat frequency (Hz)
  # carrier-mode only:
  carrier_hz: 200.0       # base frequency for the sine pair
  carrier_amplitude: 0.15 # level of the carrier layer
```

**Brainwave frequency guide:**

| Beat Hz | Band | State |
|---------|------|-------|
| 0.5–4 | Delta | Deep sleep, healing |
| 4–8 | Theta | Meditation, creativity |
| 8–13 | Alpha | Relaxed focus |
| 13–30 | Beta | Alertness |
| 30–100 | Gamma | Peak awareness |

### New preset: Theta Gateway

A dedicated binaural meditation drone at 6 Hz (theta band) built on the
136.1 Hz Om frequency. Three layers with minimal drift let the binaural
beating dominate the perceptual field. 5-minute default duration.

Located at: `presets/sacred/Theta Gateway.yaml`

---

## What's new in V8.0

### Random preset generator
- **`--generate`** creates random presets with musically-constrained randomness.
- **`--mood`** biases generation toward a sonic character:
  `dark`, `bright`, `cinematic`, `classic`, `minimal`, `industrial`, `nature`
- **`--generate-count N`** produces multiple presets in one run.
- Output is ephemeral (not saved to disk) — use **Share Link** to preserve a generated preset permanently.
- Generated presets include `meta.origin: "generated"` for traceability.

### Preset mutation
- **`--mutate "Preset Name"`** loads an existing preset and creates a random
  variation, preserving the overall character while introducing controlled chaos.
- **`--amount 0.0–1.0`** controls how wild the mutation is:
  - 0.1 = subtle (slightly different root frequencies, minor drift changes)
  - 0.5 = moderate (reharmonised, different spatial placement)
  - 1.0 = wild (layers may be added/removed, quadrants reassigned)
- Combinable with `--generate-count` to produce multiple mutations at once.

### Usage examples

```bash
# Generate a random dark preset
python main.py --generate --mood dark

# Generate 5 cinematic presets
python main.py --generate --mood cinematic --generate-count 5

# Mutate an existing preset (subtle)
python main.py --mutate "Breathing Cathedral" --amount 0.2

# Mutate with heavy variation, produce 3 variants
python main.py --mutate "Cavern of Echoes" --amount 0.7 --generate-count 3

# Reproducible generation
python main.py --generate --mood minimal --seed 42

# Essential-style warm, stable FM drone
python main.py --generate --mood classic --seed 42
```

### 8 new presets filling key gaps

| Preset | Category | Sonic territory |
|--------|----------|-----------------|
| **Abyssal Dread** | cinematic | Dark, dissonant, horror/tension |
| **Event Horizon** | cinematic | Epic, massive, multi-layered |
| **Iron Foundry** | cinematic | Industrial, metallic, mechanical |
| **Glass Firmament** | experimental | Bright, crystalline, shimmering |
| **Magnetic Tape** | experimental | Warm, lo-fi, analog character |
| **Solar Wind** | experimental | Chaotic, 140 voices, extreme density |
| **Primordial Forest** | ritual | Organic, nature-inspired, air-heavy |
| **Om** | sacred | Minimal, pure tone, meditative |

Total preset count: **25** across 5 categories (sacred, experimental, cinematic, ritual, subharmonic).

## What's new in V7.0

### Real-time preview
- **`--preview`** streams audio directly to your speakers via sounddevice.
  Hear your drone within ~50ms of pressing Enter — no waiting for full render.
- **Chunk-based streaming engine** (`engine/streaming_engine.py`): all voices,
  filters, panners, and the FDN reverb maintain state across chunks for
  seamless, glitch-free playback.

### Hot-reload
- **Edit your preset while it plays.** The preview watches the YAML file for
  changes. When you save, it automatically crossfades (3 seconds) from the old
  sound to the new parameters — no restart needed.
- Workflow: open the preset in your editor, tweak values, save → hear the
  difference immediately.

### Infinite mode
- **`--infinite`** removes the duration limit. The drone plays forever until
  you press Ctrl+C. Perfect for meditation, focus, or live performance.
- Can be combined with hot-reload for a live sound design session.

### Usage examples

```bash
# Preview a preset (plays for its configured duration)
python main.py --preview --name "Cavern of Echoes"

# Infinite drone — runs forever
python main.py --preview --name "Breathing Cathedral" --infinite

# Preview with custom duration
python main.py --preview --preset presets/sacred/Solar\ Choir.yaml --duration 30

# Live design session: start preview, then edit the YAML in your editor
python main.py --preview --preset presets/experimental/Cavern\ of\ Echoes.yaml --infinite
# (edit and save the YAML file → audio crossfades automatically)
```

### New dependency
- `sounddevice` — lightweight PortAudio wrapper for audio I/O.
  Only required for `--preview` mode; offline rendering works without it.

## Earlier Versions (V1–V6)

| Version | Key Features |
|---------|-------------|
| V6 | Progress bar, multi-format export (WAV/FLAC/OGG/MP3) |
| V5 | FDN reverb (8-line feedback delay network, Hadamard mixing) |
| V4 | Preset inheritance (`inherits:` key with deep merge, chaining) |
| V3 | CLI: `--list`, `--name`, `--duration` flags |
| V2 | Removed BellEngine, YAML V2 presets as primary format |
| V1 | Spatial positioning, earth/air engines, per-layer envelopes, sosfilt filters, unified preset loader |

---
