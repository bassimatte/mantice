# Mantice Browser-Audio Migration

## Goal

Develop and validate browser-side synthesis in parallel with the production Mantice site and Railway service. Production remains on `main` and the existing server engine until browser audio passes parity and reliability checks.

## Workflow

1. Verify the `mantice-dev` Railway deployment tracks GitHub `dev`.
2. Isolate shared-preset writes so the dev service cannot write to production `main`.
3. Capture fixed-seed reference renders and parameters from the current engine.
4. Develop the browser engine on a feature branch based on `dev`, retaining the server engine as the default/fallback.
5. Compare both engines with identical preset parameters and seeds; test on desktop and mobile.
6. Roll out only after sound-quality and reliability checks pass; keep production unchanged until then.

## Step 2 — Isolate shared-preset writes

### Before action

- Intent: replace the hard-coded shared-content Git branch with a configurable setting that defaults to `main` for production compatibility.
- Dev configuration: set `GITHUB_BRANCH=dev` on the `mantice-dev` Railway service before enabling write actions there. Until that is deployed and verified, avoid sharing, renaming, or deleting presets from the dev service.
- Safety boundary: change application configuration/tests/documentation only; do not edit shared preset data, push commits, or alter production Railway settings.
- Expected result: production continues targeting `main` by default; dev can target `dev` explicitly.
- Inspection result before implementation: local checkout is `dev` at `f0a7a5f`, synchronized with `origin/dev`; the only working-tree change is this migration log. `engine/web_server.py` currently assigns `GITHUB_BRANCH = "main"` directly.

### After implementation and verification

- Backend now reads `GITHUB_BRANCH` from the environment, trims whitespace, and falls back to `main` when unset/blank.
- Added unit coverage for default, explicit `dev`, whitespace trimming, and blank-value fallback.
- Added Railway staging instructions to `README.md`.
- In-memory Python syntax compilation passed for `engine/web_server.py` and `test_shared_name_policy.py`; `git diff --check` passed.
- After installing the declared server requirements into `/private/tmp/mantice-step2-venv`, `/private/tmp/mantice-step2-venv/bin/python -m unittest test_shared_name_policy.py` passed: 6 tests, including the branch default/override checks. The system Python and repository dependencies were not modified.
- No shared preset files or production Railway settings were changed. Changes remain uncommitted and unpushed on local `dev`.
- User reports setting `GITHUB_BRANCH=dev` on the `mantice-dev` Railway service. This setting has not yet been independently verified in Railway.
- Still required before dev shared-preset writes are safe: deploy this code to `mantice-dev`, verify the deployed revision reads the setting, and confirm the deployment is healthy. Until then, avoid sharing, renaming, or deleting presets from the dev service.

### Commit/push action plan

- User authorized committing and pushing these Step 2 changes to `dev`.
- Intended files: this migration log, `README.md`, `engine/web_server.py`, and `test_shared_name_policy.py` only.
- Planned destination: GitHub `dev` only. Do not push or modify `main`.
- Pre-push gate: focused test passed (6 tests); verify staging contains only the intended files and `git diff --check` passes.
- Pre-commit checkpoint: exactly the four intended files are staged; staged diff check passes. Next action: create a local commit on `dev`, then record its hash before pushing.

### After local commit

- The Step 2 implementation and migration log have been committed locally on `dev`.
- Commit `76e91f1` (`Isolate shared preset writes on dev`) was pushed successfully to `origin/dev`.
- Production `main` was not changed. User reports `GITHUB_BRANCH=dev` is set on `mantice-dev`; the Railway deployment and runtime setting still need dashboard verification.
- Until that deployment is confirmed healthy and running `76e91f1`, avoid sharing, renaming, or deleting presets from the dev service.

### Railway verification checkpoint — 2026-12-07

- Verified that the local checkout and GitHub `dev` both point to `31f861b` and that `76e91f1` is in its history. The working tree was clean before this documentation update. The isolation code reads `GITHUB_BRANCH`, trims whitespace, and defaults to `main` for an unset or blank value.
- The operator reports setting `GITHUB_BRANCH=dev` on `mantice-dev`. Step 2 remains pending until the operator confirms the Railway service tracks `bassimatte/mantice` on `dev`, has `GITHUB_BRANCH=dev`, and is running a healthy active deployment at `76e91f1` or a later `dev` commit containing it. Record the deployed SHA when available. Keep shared-preset share, rename, and delete actions on hold until confirmation.

### Step 3 — Planned after Railway confirmation

- Record the Railway confirmation here and log the render procedure before rendering. Use the existing Python server engine as the reference and default. Capture 30 seconds of stereo audio at 22,050 Hz for Simple Drone (`41001`), Glacial Pressure (`41002`), Tremor Cartography (`41003`), Grain Cloud (`41004`), and Breathing Cathedral (`41005`).
- Save the exact render parameter snapshots and measurement manifest. Keep temporary WAV files outside Git. Record the render results, verification, and next step here. Start no browser-engine replacement in Step 3. Obtain separate approval before committing, pushing, merging, or deploying.

### Railway confirmation and capture procedure

- The operator confirmed that `mantice-dev` tracks `dev`, has `GITHUB_BRANCH=dev`, and is running a healthy deployment containing `76e91f1`. The exact deployed SHA was not provided. This closes the Step 2 verification gate by operator confirmation.
- Prepare an isolated Python environment under `/tmp` using the server requirements. Capture locally from the checked-out `dev` revision through the existing standard WAV export endpoint with its default loudness normalization. Use the built-in YAML presets and the server's UI parameter conversion, overriding duration to 30 seconds. Redirect exports to `/tmp` in the capture process.
- Before accepting the capture, render each preset twice and compare WAV SHA-256 hashes. Check stereo, 22,050 Hz, PCM-16, 661,500 frames, finite samples, and nonzero signal. Save the exact request and synthesis constructor parameters with the preset provenance and record loudness, peak, and channel RMS in the measurement manifest.

- The server dependencies installed in the temporary environment, and the local export capture started at `31f861b`. Once all five repeat checks pass, copy the five JSON parameter snapshots and measurement manifest into `documentation/browser_audio_reference/`. Verify the hashes again against the copied snapshots and temporary WAVs, then check the working tree for unintended changes.

### Step 3 — Capture results

- Captured all five references from the existing Python export endpoint at `dev` commit `31f861b`. Every WAV is 30 seconds, stereo PCM-16 at 22,050 Hz, with 661,500 frames and finite, nonzero signal in both channels. Each repeated render matched its reference byte for byte.
- Saved the exact export requests, resolved export presets, and synthesis constructor parameters in [the reference directory](browser_audio_reference/). The [measurement manifest](browser_audio_reference/measurement-manifest.json) records runtime versions, measurement definitions, WAV and snapshot hashes, integrated loudness, sample peak, estimated true peak, and RMS by channel. Rechecked the copied snapshot hashes, the source YAML hashes, and both WAV hashes for each preset.
- Reference WAVs are temporary at `/tmp/mantice-step3.NpksrY/reference/exports/`. Repeat WAVs are in `/tmp/mantice-step3.NpksrY/repeat/exports/`. The capture ran locally and made no Railway changes. The Python engine remains the reference and default.
- Next step for review is to use these snapshots and measurements to define browser parity criteria, including tolerances for loudness, peak, and stereo balance, and a listening comparison for each preset. Keep the standard export settings and fixed seeds for the comparisons. Browser implementation and any commit, push, merge, or deploy are pending separate direction.

### Parity test specification — Sample rates

- Standard export compatibility uses 22,050 Hz. Compare 30-second stereo browser exports against the existing Python references using the same preset snapshots and fixed seeds.
- Live browser playback uses the actual sample rate reported by the active `AudioContext.sampleRate`. Record that rate with the browser and device for each run, and check playback stability and responsiveness at that rate.
- Both sample-rate targets are confirmed. Next, define the numeric tolerances and listening checks for export comparisons and the pass criteria for live playback before implementing browser synthesis.

### Accepted parity gates

- Every preset must pass individually. Standard export must produce a stereo PCM-16 WAV with exactly 661,500 frames at 22,050 Hz and signal in both channels. Compared with Python, integrated loudness must be within 1 LUFS, estimated true peak within 1.5 dB and at or below −0.9 dBTP, and the difference between left and right RMS levels within 1 dB. Two exports with the same seed and settings must produce identical PCM in the same browser build and environment. Record spectral differences for diagnosis.
- Listen to the full 30-second pairs at matched loudness with engine labels hidden. Check pitch, tone, movement, stereo placement, and sense of space. A reproducible audible regression fails the pair. Recheck suspected differences with loudness matching disabled.
- Test live at the active audio context rate in desktop Chrome, Firefox, and Safari, iOS Safari, and Android Chrome. Start within 500 ms once assets are ready and deliver live control changes to the engine within 100 ms before intentional smoothing. Run each preset for two minutes without audible glitches, dropouts, or unexpected stops. Run the most demanding preset for ten minutes and check for sustained memory growth. Test repeated Play/Stop, preset changes, and background/foreground recovery. Playback should resume where permitted or offer a clear resume action, with no duplicate audio or stale play state.

### Next implementation checkpoint — Simple Drone

- Start with a local offline comparison harness that reads the recorded request and measurements for Simple Drone at seed 41001. Verify the harness against the Python reference before using it for the first browser WAV.
- Port the Simple Drone signal path exercised by the saved snapshot. It uses two seeded FM layers with harmonics and drift, stereo motion, and chorus on Octave Shimmer, followed by export saturation and loudness processing. The resolved export preset has no reverb. Build the DSP so the offline renderer and the later AudioWorklet can share it.
- Complete the export measurement and listening checks before wiring live playback. Keep Python as the default. Record each implementation plan and its outcome here on local `dev`.

### Comparison tool — Before implementation

- Add a local Python CLI that uses the capture manifest, verifies the snapshot and Python WAV hashes, and recomputes the recorded metrics using the existing loudness function and the recorded peak and RMS methods. Support a reference-only check and a candidate comparison with two WAVs for exact PCM repeatability. Report the accepted numeric gates and leave listening and live playback to their separate checks.
- Verify Simple Drone against the original temporary reference. Exercise passing and failing candidate paths with temporary WAVs outside Git.

### Comparison tool — Results

- Added `compare_browser_audio.py`. With the server Python dependencies installed, run `python compare_browser_audio.py --reference "/path/to/Simple Drone.wav"` for reference verification. Add `--candidate first.wav --repeat second.wav` for the numeric export gates and exact PCM repeatability check. Use `--preset "Preset Name"` for another manifest entry. The CLI emits JSON and exits with 0 for pass, 1 for a failed numeric or repeatability gate, and 2 for invalid input or reference verification failure.
- All five original Python captures reproduced the manifest measurements within its recorded precision and passed comparison against their repeated captures. The CLI rejected an attenuated candidate, different repeat PCM, and a mono candidate. The original and test WAVs stayed outside Git.
- Next, implement Simple Drone offline synthesis and export on local `dev`, using seed 41001 and the recorded snapshot. Run both browser exports through the comparison tool, then perform the listening check.

### Simple Drone offline pilot — Before implementation

- Extract the initial voice state for seed 41001 and filter coefficients from the unchanged Python engine into a pilot fixture. The JavaScript pilot will synthesize audio frame by frame from that state and the recorded parameters. The fixture contains no rendered samples. General seed generation and variable-rate filters are deferred until after this fixed-reference pilot.
- Implement two FM layers, layer low-pass filtering, stereo drift, chorus, master filtering and compression, and the offline export saturation, loudness gain, peak ceiling, and WAV encoding. Keep synthesis callable in blocks with persistent state for later AudioWorklet integration.
- Add a standalone browser page for offline export without changing the Mantice UI or server routing. Render twice in Chromium and run the existing WAV comparison tool. Keep WAVs outside Git and record the results and any remaining listening checks.

### Simple Drone offline pilot — Results

- Added the standalone [export page](browser_audio_reference/simple-drone-pilot.html), the JavaScript DSP module, and the seed-41001 initial-state fixture. The renderer synthesizes fresh PCM on each export. This pilot uses the Python-generated initial voice state and coefficients at 22,050 Hz. General seed and sample-rate support remain future work.
- Two downloads from independent pages in headless Chromium 156.0.8078.79 were byte-identical and passed all numeric export gates. The browser measured −18.000 LUFS, −7.999 dBTP estimated, and a −0.00051 dB stereo balance delta from Python. The WAV SHA-256 was `3fdf4cb6fdacbafcc359bbfb23a2a4c2cb2cc1a17973554e325b6363b40a6207`. The two WAVs are temporary in `/tmp/mantice-browser-pilot.A9IB0q/`.
- As a spectral diagnostic, Welch band-energy differences were under 0.005 dB per channel in the measured 20–140 Hz, 140–400 Hz, and 400–1,500 Hz bands. Rendering 4,096 synthesis frames in 128-frame blocks produced exactly the same samples as one call to render all 4,096 frames.
- Next, perform the agreed full-length, level-matched listening comparison. The numeric checks pass. Listening and live browser playback are still pending. Python remains the default, and the pilot changes are local and uncommitted on `dev`.

### Simple Drone offline pilot — Listening result

- On 2026-12-08, the operator reported hearing no difference between the Python reference and the browser export. Record this as a listening pass for Simple Drone. The listening setup and whether the engine labels were hidden were not reported.
- With all numeric checks passed and no audible difference reported, the next implementation is an opt-in Simple Drone AudioWorklet pilot on local `dev`. Use the live audio context's actual sample rate to derive oscillator and modulation timing, delay lengths, and filter coefficients. Recheck the 22,050 Hz offline export and run the live playback gates separately. Keep Python as the default.

### Simple Drone AudioWorklet pilot — Before implementation

- Add opt-in live controls to the standalone pilot on local `dev`. Reuse the block renderer with runtime Butterworth coefficients, oscillator timing, and chorus lengths derived from the worklet rate. Preserve the existing coefficient path for standard WAV export.
- Add a worklet with smoothed volume, an onset ramp, and acknowledgments for the first audible block and volume application. Test context suspension and recovery, repeated Play/Stop, native-rate audio, and the offline export regression. Keep the existing Mantice and Railway entry points unchanged.

### Simple Drone AudioWorklet pilot — Implementation

- Added Play, Stop, Resume, and volume to the [standalone browser pilot](browser_audio_reference/simple-drone-pilot.html). To run it locally, serve the repository root with `python -m http.server 8873 --bind 127.0.0.1` and open `http://127.0.0.1:8873/documentation/browser_audio_reference/simple-drone-pilot.html`.
- The worklet uses the Simple Drone synthesis and master dynamics at the context rate with an initial gain ramp and smoothed volume. Full-buffer export saturation, loudness normalization, and WAV encoding remain in the offline export. The pilot still uses the saved seed-41001 voice state.
- Headless Chromium measured a first audible rendering block after 80 ms at the native 44,100 Hz and 329 ms at a requested 48,000 Hz. Volume acknowledgments arrived after 4 ms and 7 ms respectively. These are measurements from UI event to worklet acknowledgment, including message delivery, rather than physical speaker latency.
- At both rates an OfflineAudioContext rendered two seconds of distinct left/right signal without empty 128-frame blocks. JavaScript block rendering also produced identical samples for whole-buffer and split calls at 22,050, 44,100, 48,000, and 96,000 Hz. The two fresh 22,050 Hz browser WAVs matched the previous browser hash and passed all export comparison checks.
- In the native-rate run, Chromium's audio clock advanced 120.14 seconds in real time while the test exercised volume changes. Both rates passed explicit context suspension and Resume, plus repeated Play/Stop with each stopped context closed. This automated test did not assess audible device glitches or real mobile backgrounding.
- The next validation is a hands-on playback check on desktop and mobile, including real background recovery and the longer memory check. Preset switching is outside this single-preset pilot and should be tested when more browser presets are available. Python remains the default. Changes are local and uncommitted on `dev`; Railway and production were untouched.

### Simple Drone live preview — Operator feedback

- On 2026-12-08, the operator reported that the hosted private preview worked. Record this as a successful hands-on smoke test. Device, browser, timing, test duration, and background recovery were not specified, so the complete live playback checks remain open.
- Next, capture the device and browser details, verify foreground playback and recovery after switching away, and run the ten-minute check. Then map Glacial Pressure against its Python snapshot at seed 41002 and use the same offline measurement and listening gates for its first browser export.

### Glacial Pressure offline pilot — Before implementation

- The operator confirmed live Simple Drone works and noted its volume is low. Leave the live gain as-is for now. Keep the device matrix and extended live checks open.
- Reuse the fixed-seed offline synthesis and export path for Glacial Pressure. Extend it for its subtractive saw layer, low-pass and high-pass layer filters, stereo width, and master EQ. Capture the seed-41002 voice initialization and filter coefficients from Python. Use the existing cathedral IR with the Python resampler, decay trim, and wet/dry RMS matching.
- Produce two fresh Glacial Pressure WAVs from a standalone browser page and check the agreed export gates. Recheck the Simple Drone WAV hash and keep its worklet path available. Stage only pilot assets in the existing private preview if available so the operator can do the listening comparison.

### Glacial Pressure offline pilot — Results

- Added the standalone [export page](browser_audio_reference/glacial-pressure-pilot.html), seed-41002 synthesis state, layer DSP, and an OfflineAudioContext convolver using the existing cathedral asset. The browser applies the reference IR resampling, decay fade, and wet RMS matching before export normalization.
- Chromium generated two byte-identical Glacial Pressure WAVs matching the 30-second stereo PCM-16 contract at 22,050 Hz. All numeric gates passed. The browser render measured −18.000 LUFS and −6.499 dBTP estimated. Relative to Python, estimated true peak moved −0.259 dB and stereo balance +0.031 dB. Welch band-energy comparisons over 20–140, 140–400, and 400–1,500 Hz differed by at most 0.152 dB per channel.
- Simple Drone reproduced its previous WAV hash and Play/Stop passed a fresh Chromium smoke test. Both pilots were also exercised through the existing private preview. Glacial Pressure WAVs and the randomized A/B listening pair are temporary and outside Git.
- Next is the full 30-second Glacial Pressure listening comparison with engine labels hidden. If it passes, plan the live version separately, including the treatment of reverb in real time. Changes remain local and uncommitted on `dev`. Python remains the default.

### Glacial Pressure offline pilot — Listening result

- On 2026-12-08, the operator reported that the two unlabeled Glacial Pressure clips sounded identical. Record this as a listening pass alongside the numeric export pass.
- Next, plan opt-in Glacial Pressure live playback at the active audio context rate. Preserve the cathedral character with a real-time reverb path, then verify Play/Stop, volume, recovery, and switching between Glacial Pressure and Simple Drone. Keep Python as the default.

### Glacial Pressure live pilot — Before implementation

- Add Glacial Pressure to the standalone pilot's live preset selector. Reuse the synthesis engine in the AudioWorklet and adapt its band and master filters, oscillator timing, and chorus lengths to the actual audio context rate.
- Use the existing cathedral impulse in a real-time ConvolverNode with the saved trim and mix. Calibrate a fixed wet gain from the export reference's RMS ratio so the live graph can stream continuously. Leave the existing Simple Drone volume and the standard export paths in place.
- Crossfade preset changes within one audio context, release retired worklet graphs, and verify Play/Stop, volume, suspend/Resume, repeated switching, active-rate stereo synthesis, and the two offline exports. Update the existing private preview with the verified pilot assets.

### Glacial Pressure live pilot — Implementation

- Added the live preset selector to the existing standalone pilot. Glacial Pressure uses the same AudioWorklet processor at the browser's context rate, with filters mapped to that rate. The live cathedral convolver uses the source impulse, a 0.8 decay trim, a 0.25 mix, and a fixed wet RMS gain of 0.0387926790 derived from the Python reference. Live startup and volume behavior remain separate from full-buffer export mastering.
- Switching uses a 60 ms crossfade within one AudioContext. The outgoing worklet and its effect nodes are released after the crossfade. Stop closes the current context.
- Both browser WAV exports matched their previous hashes. Glacial Pressure passed the numeric comparison again, and Simple Drone's Play/Stop passed a fresh Chromium smoke test. The pilot assets were refreshed in the existing private preview.
- Headless Chromium measured Glacial Pressure's first audible worklet block at 133 ms at native 44,100 Hz and 352 ms at requested 48,000 Hz, with volume acknowledgments at 6 ms and 5 ms, respectively. These are browser acknowledgment measurements. The tests verified a trimmed cathedral impulse in the live graph at each rate.
- Native 44,100 Hz playback advanced 120.26 seconds with live volume changes and nonzero output sampled throughout. At both 44,100 and 48,000 Hz, Chromium passed six live switches, explicit suspension/Resume, and repeated Play/Stop. Each completed switch left one connected worklet, and stopped audio contexts closed. Block-continuity checks also passed at 22,050, 44,100, 48,000, and 96,000 Hz.
- Next, listen to the transition both ways on desktop and phone, try actual background recovery, and complete the longer memory and device checks. These automated results do not establish audible transition quality or mobile background behavior. Then proceed with the Tremor Cartography offline port. Python remains the default. Changes are local and uncommitted on `dev`, with Railway and production untouched.

### Tremor Cartography offline pilot — Before implementation

- The operator reported that the two-preset live pilot worked. Record a successful live smoke test. Extended device and memory checks remain open.
- Port Tremor Cartography at seed 41003. Decode its three bundled tables at their source rate, normalize and band-limit them, and reproduce the saved scan motion, tremor, stereo routing, Earth and Air, and Infinite convolution. Capture the seeded voice initialization from the existing Python engine. Use deterministic browser noise for the low-level Air layer and compare its audible result.
- Render twice in Chromium, run the numeric parity gates, and rerun the previous export regressions. Use the private preview for a randomized listening pair if the numeric checks pass. Keep WAVs outside Git and leave live Tremor playback for the next gate.

### Tremor Cartography offline pilot — Results

- Added the standalone [export page](browser_audio_reference/tremor-cartography-pilot.html), seeded oscillator state, and browser wavetable DSP. The browser decodes the three original bundled tables, normalizes their frames, applies harmonic limits using FFT, interpolates phase and frame position, and applies the saved scan motion. Earth and Air feed the master before Infinite convolution and export mastering. Air uses a seeded browser Gaussian generator, which yields a different low-level noise sequence from NumPy.
- Two independent Chromium WAVs at seed 41003 were byte-identical with SHA-256 `8e4e80c8ff18077b84a6aecdfb32294aa75424f51a9f27d658108dc901158fb0`. All numeric export gates passed. The browser measured −18.870749 LUFS and −1.485137 dBTP estimated. It differed from Python by 0.000022 LUFS, 0.000015 dB estimated true peak, and 0.000148 dB stereo balance in absolute terms. Welch band-energy comparisons over 20–140, 140–400, and 400–1,500 Hz differed by less than 0.00045 dB per channel.
- Simple Drone and Glacial Pressure reproduced their previous export hashes. The Simple Drone live Play/Stop smoke test also passed. Repeated the browser checks against the staged private preview and verified that both temporary unlabeled listening clips are served. All WAVs stayed outside Git.
- Next is the blind full-length listening comparison, with attention to the wavetable movement, tectonic bass, and Infinite reverb. If it passes, plan Tremor Cartography live playback and measure wavetable preparation and real-time cost. Work remains local and uncommitted on `dev` and Python remains the default.

### Tremor Cartography live pilot — Before implementation

- The operator reported hearing no difference between the unlabeled Tremor Cartography renders. Record a listening pass alongside the export measurements.
- Add Tremor Cartography to the existing live selector. Decode and band-limit its tables on the page before Play, pass prepared tables to the existing worklet, and synthesize at the device rate. Use the Infinite impulse and calibrate its live wet gain from the Python export. Cache each preset's impulse separately so crossfades preserve the correct reverb.
- Test startup, volume, sustained playback, context recovery, and switching among the three presets. Recheck all three prior offline hashes and update the private preview. Keep Python as the default and leave Railway untouched.
- The first cold 48 kHz start took 516 ms, above the 500 ms gate. Move impulse decoding into asset preparation and render only the rate conversion when required at Play. Repeat the startup and switching checks after the change.

### Tremor Cartography live pilot — Implementation

- Added Tremor Cartography to the existing live selector. The page prepares 8 MiB of band-limited tables before enabling that preset. The worklet receives prepared samples and renders at the context rate. The live graph uses the 12-second Infinite impulse, the saved 0.44 mix, and a fixed wet RMS gain of 0.0270276842 derived from the Python reference. Impulses are decoded before Play, resampled only when the device rate differs, and cached by preset within the context.
- After moving the decode off the Play path, Chromium measured wavetable preparation at 244–256 ms, first audible worklet blocks at 129 ms at native 44,100 Hz and 474 ms at requested 48,000 Hz, and volume acknowledgments at 3 ms and 4 ms respectively. These are browser timings. Four seconds of isolated worklet output rendered offline at 16,000, 44,100, and 48,000 Hz without silent blocks, with finite stereo output, in 228–551 ms on the Cloud machine.
- The private preview is updated. All three offline WAVs matched their earlier browser hashes and the Tremor Cartography numeric checks still pass. The initial 48 kHz timing miss was recorded before the latency fix.
- Native 44,100 Hz playback advanced 120.20 seconds with changing volume and nonzero output sampled throughout. Both rates passed six switches across all three presets, verified reuse of the correct 12.0-second Infinite and 4.8-second cathedral buffers, and passed explicit suspension/Resume and repeated Play/Stop. Each completed switch left one connected worklet. Both stopped contexts closed.
- Next, listen to Tremor Cartography and switch among the presets on a physical device. Mobile background recovery and the extended memory check remain open. After the live smoke test, proceed with the Grain Cloud offline port at seed 41004. All changes remain local and uncommitted on `dev`; Railway and production were untouched.

### Grain Cloud offline pilot — Before implementation

- Port Grain Cloud at seed 41004 while the remaining Tremor Cartography device checks stay open. Reuse the standard export and cathedral convolution. Decode the two bundled Vorbis samples, port their mono resampling and source filter, reproduce NumPy's seeded grain scheduling with the saved position curves, and add the elevation processing used by all three layers.
- Verify two independent 30-second stereo downloads at 22,050 Hz against Python, rerun the previous export regressions, and prepare the blind listening pair in the existing private preview if the numeric checks pass. Keep the samples and generated WAVs out of new Git artifacts.

### Grain Cloud offline pilot — Results

- Added the standalone [export page](browser_audio_reference/grain-cloud-pilot.html), seeded FM state, and browser granular renderer. It decodes the existing bowl and bowed-glass samples in Chromium, mixes and resamples them for the standard export, and reproduces the seeded grain scheduling, pitch ratios, Hann envelopes, and saved position curves. The three layers use the reference elevation motion and stereo processing before the cathedral convolution and export mastering.
- Two independent Chromium WAVs at seed 41004 were byte-identical with SHA-256 `da5c8720b64755be860f9b39646e9006e8fabfb15a897ce5461ca139a5e58a43`. All numeric export gates passed. The browser measured −18.000001 LUFS and −3.213195 dBTP estimated. Relative to Python, estimated true peak moved +0.00614 dB and stereo balance −0.00962 dB. Welch band-energy comparisons over 20–140, 140–400, and 400–1,500 Hz differed by less than 0.015 dB per channel.
- Simple Drone, Glacial Pressure, and Tremor Cartography reproduced their previous export hashes. The preview reproduced both Grain Cloud WAVs and served the unlabeled listening pair. Generated WAVs remain outside Git.
- Next is the blind full-length listening comparison, with attention to the grain envelopes, bowl and glass textures, stereo movement, and cathedral ambience. If it passes, plan the Grain Cloud live worklet path and check scheduling cost and sample preparation. Changes remain local and uncommitted on `dev`; Python remains the default and Railway was untouched.

### Breathing Cathedral offline pilot — Before implementation

- Proceed with the independent Breathing Cathedral export while the Grain Cloud listening result is pending. Reuse the ported FM, elevation, Earth, Air, master, and cathedral convolution stages. Capture the seeded FM voice state and reproduce the reference Air noise stream with the existing NumPy-compatible generator.
- Render two Chromium WAVs at seed 41005 and check the agreed numeric gates. Rerun the four existing export regressions and put an unlabeled listening pair in the private preview if the gates pass. Keep Python as the default and generated WAVs outside Git.

### Breathing Cathedral offline pilot — Results

- Added the standalone [export page](browser_audio_reference/breathing-cathedral-pilot.html) and seed-41005 FM state. The browser reuses the FM, elevation, Earth, and cathedral convolution stages and uses the NumPy-compatible normal generator for this preset's Air noise.
- Two independent Chromium downloads were byte-identical with SHA-256 `4acac13948628b5dcb0ba9c493b7a51ba476b9924e15c08dca26a1e016f11a1b` and passed all numeric export gates. The browser render measured −18.968645 LUFS and −0.999980 dBTP estimated. It differed from Python by 0.004682 LUFS and 0.000177 dB of stereo balance, with the same estimated true peak. Welch band-energy comparisons over 20–140, 140–400, and 400–1,500 Hz differed by less than 0.004 dB per channel.
- All four previous Chromium export hashes matched. The first parallel browser run was interrupted, so the renders were rerun sequentially. Restored and checked the private preview routes for both listening pairs after the Cloud reconnection. WAVs remain outside Git.
- Next, complete the blind listening checks for Grain Cloud and Breathing Cathedral before adding either to the live pilot. All five presets have passed numeric offline parity. Work remains local and uncommitted on `dev`, with Python as default and Railway untouched.

### Listening preview — Recovery plan

- The operator reported that the Grain Cloud and Breathing Cathedral clips were unavailable. All four temporary WAVs are still present. The Cloud preview port had no listener. Restore the private preview and provide a single listening page that loads each WAV into the browser's audio player with its A/B label.
- Restored the listener on port 3000 and added the temporary listening page. Chromium loaded and played all four 30-second clips. Starting another clip paused the previous one. The A/B labels are unchanged. Both listening results are pending.

### Grain Cloud and Breathing Cathedral live pilot — Before implementation

- The operator gave the go-ahead after the listening page was restored. Treat this as approval to continue with both presets. Individual listening observations were not reported.
- Add both presets to the existing AudioWorklet pilot. Grain Cloud will prepare source samples before Play and sustain grain scheduling at the context rate, holding the final automation position after 30 seconds. Breathing Cathedral will reuse the existing native-rate FM and environment paths. Calibrate each cathedral wet gain from its Python export.
- Verify native-rate playback, switching, resume, stop, and the five offline regression hashes. Refresh the existing private preview without changing the Mantice default or Railway.

### Grain Cloud and Breathing Cathedral live pilot — Implementation

- Added both presets to the existing live selector. Grain Cloud prepares its filtered samples before enabling Play and schedules grains at the context rate. It keeps emitting grains after the 30-second position curves finish. Isolated granular tests confirmed output past 41 seconds at 44.1 and 48 kHz. Breathing Cathedral uses the shared native-rate FM and environment stages.
- Both presets use the full six-second cathedral impulse and share its decoded buffer within a context. The fixed wet RMS gains measured from Python were 0.0410746173 for Grain Cloud and 0.0442257543 for Breathing Cathedral. Glacial Pressure retains its trimmed cathedral impulse and Tremor Cartography retains Infinite.
- Chromium reported first audible worklet blocks at 88–168 ms for Grain Cloud and 96–105 ms for fresh Breathing Cathedral starts across 44.1 and 48 kHz. Observed volume acknowledgments took 3–11 ms. Five switches, explicit suspension/Resume, and teardown passed at both rates. All five offline WAVs matched their earlier browser hashes.
- In parallel two-minute foreground Chromium runs at the native 44.1 kHz rate, audio clocks advanced 119.48 seconds for Grain Cloud and 119.49 seconds for Breathing Cathedral while output was sampled and volume changed every ten seconds. Both contexts closed on Stop. This automated run measured signal in the browser. Physical-device listening, mobile background recovery, browser coverage, and the ten-minute memory check remain open.
- Next, try both presets and preset transitions in the private preview on a physical device. Keep the five fixed-seed presets as regressions when planning opt-in integration into the normal Mantice UI. Python remains the default. Changes are local and uncommitted on `dev`, and Railway and production were untouched.

### Five-preset live pilot — Operator feedback

- The operator reported that the live pilot worked very well. Record this as a successful hands-on smoke test. Device details, mobile background behavior, and the ten-minute memory run remain unreported.
- Next, finish the outstanding device checks and design opt-in integration in the normal Mantice interface on local dev. Start with the five validated preset snapshots, retain Python as the default and fallback, and check that switching engines or handling a worklet failure leaves one active audio path. General seed and editable-preset support remain separate milestones.

### Mantice UI integration — Before implementation

- Add an in-session opt-in Browser Audio transport choice to the normal same-origin Mantice UI. Python remains selected by default. Allowlist the five official preset paths and compare their loaded parameters with the recorded snapshots. Use Python for edited or unsupported presets, explicit alternate seeds, and journeys. Keep standard server exports on their current path.
- Reuse the pilot worklet and reverb graph with the normal monitor, spectrum, Play/Stop, and status controls. Cancel stale asynchronous starts and stop the outgoing route before starting its replacement. Check worklet setup and runtime failure fallback through the real UI.
- Run the local FastAPI app on dev with `GITHUB_BRANCH=dev`. Test default Python playback, all five browser presets, active preset and engine changes, monitor controls, Stop during startup, and fault recovery. Keep Railway unchanged.

### Mantice UI integration — Results

- Added Settings → Playback engine → Browser Audio to the normal same-origin Mantice UI. Python is selected on each page load. The backend checks the five allowlisted official presets against their reference parameter snapshots, and Browser Audio plays those snapshots with the fixed seeds. Editing synthesis or seed settings, loading an unsupported preset, and starting a journey use Python. WAV exports still use the server render endpoint.
- Reused the pilot worklet and reverb graph with the normal monitor, spectrum, status, and transport. Browser playback detaches the worklet before closing its context. Stale starts are ignored after another transport action. Browser initialization failures and processor errors fall back to Python and identify the reason in Settings.
- Chromium against local FastAPI verified default Python streaming, opt-in and engine changes during playback, switching across all five browser presets, mute and unmute, suspend/Resume, unsupported and edited preset fallback, custom seed fallback, injected worklet module and processor failures, and Stop during delayed initialization. Each completed transition left one open audio context. The standalone pilot still played and switched with the shared reverb code. Unknown preset and impulse identifiers returned HTTP 404. The 69 focused Python tests and diff checks passed.
- The web and static frontend copies remain synchronized on local `dev`. No commit, push, merge, or deploy was made. Next, exercise the integrated UI on physical desktop and mobile devices and finish the ten-minute memory check before considering a Railway dev deployment. Python remains the default.

### Integrated playback baseline — Before verification

- Use the existing local `dev` checkout. Run the integrated transport regressions and a ten-minute Tremor Cartography playback sample in Chromium. Sample browser heap and audio state during playback. Keep physical-device checks separate.
- Preserve the verified pilot as a commit on `dev`. Check GitHub access for a dev-only push. Railway deployment and billing verification require confirmed dev service access.
- The 69 focused Python tests and the normal-interface Chromium regression passed on the current checkout. The ten-minute playback sample has started. Commit this verified integration baseline while the playback sample runs against the same code.
- Committed the verified integration as `1ebb20e` and pushed it to GitHub `dev`. Railway access and the deployed SHA remain unverified.

### Browser-generated FM seeds — Before implementation

- Add CPython-compatible integer-seeded FM voice initialization in JavaScript. Reuse MT19937 with separate Python and NumPy seeding, and compare the generated initialization against Python. Enable the normal seed controls for Simple Drone and Breathing Cathedral while keeping the five fixed export regressions.
- Browser FM initialization matched the Simple Drone and Breathing Cathedral reference voice parameters within 1.2e-7. The live UI kept both on Browser Audio when changing to seeds 0, 42, and 99999. The 69 focused Python tests passed.
- Extend the same initialization batch to Glacial Pressure's subtractive layer and Grain Cloud's granular layers. Their existing DSP already accepts new initial state or a new seed, respectively. Leave Tremor Cartography on the fixed seed until its wavetable initialization is ported.
- Glacial Pressure's generated FM and subtractive parameters exactly matched their fixtures. Grain Cloud's FM parameters matched within 1.2e-7. A scratch PCG64 comparison matched NumPy state and first draws for representative 32-bit seeds. Port that wavetable phase initializer next so Tremor Cartography can also use custom seeds.
- Verified 20 JavaScript/Python initialization comparisons across all five presets and seeds 0, 42, 99999, and the five export seeds. Maximum parameter difference was 1.2e-7. Chromium kept all five presets on Browser Audio after changing the seed.

### Browser layer mixer — Before implementation

- Keep per-layer volume and mute edits in the AudioWorklet. Ramp the relative gain in the existing DSP to preserve voice state and avoid clicks. Leave other synthesis edits on Python until verified individually. Test transport continuity and initial mute state.
- Chromium verified that muting layers during playback preserves the context, but an all-muted restart did not emit the expected first-audio notification before the timeout. Treat an intentionally muted graph as started once connected, retain error handling, and verify that unmuting produces audio.
- Diagnosed the all-muted restart failure as the shared Aurora visualizer reading a nonexistent layer when all were muted. Fix the empty-layer count and retain the worklet acknowledgement for intentional silence.
- Chromium verified smooth layer volume and mute, an all-muted restart, and unmute on the same live context without opening a Python stream. All five fixed exports reproduced their previous browser WAVs. Next, measure local FastAPI CPU ticks and PCM WebSocket payload over equal playback intervals as a first cost proxy. This does not substitute for Railway metrics.

### Seed, mixer, and playback checkpoint — Results

- All five pilot presets now initialize live browser playback for arbitrary UI seeds from 0 to 99999. Fixed reference exports remain unchanged. Live layer volume, mute, and solo use a smoothed worklet mix. Other synthesis edits still fall back to Python.
- The 69 focused Python tests and two JavaScript seed regressions passed. Chromium verified all five custom seeds, live layer volume and mute, starting all-muted and unmuting, failure fallback, and playback on a mobile-sized viewport. The five 22,050 Hz browser WAVs matched their earlier hashes.
- The baseline Tremor Cartography session produced nonzero sampled audio across ten wall-clock minutes at native 44.1 kHz. Post-GC page JavaScript heap stayed between 3.60 and 3.82 MB. The audio clock advanced 536.85 seconds, below the 590-second assertion while other tests were running. This does not pass the realtime gate or establish native process memory behavior. Repeat in isolation, then verify on physical devices.
- The 20-second local Simple Drone comparison observed 1,761,280 bytes of Python live PCM and zero Browser Audio PCM via WebSocket. The same server process accumulated 2.09 versus 1.01 CPU seconds, with concurrent/background activity, so use the PCM measurement as the reliable result. Railway CPU, memory, egress, and billing were not measured directly.
- GitHub reported success for the `mantice-dev - mantice` status on baseline commit `1ebb20e`. No separate Railway control-plane command was run. Commit and push this seed and mixer checkpoint to `dev`, then check the new commit status. Next expand supported synthesis edits and investigate the isolated realtime profile. Keep Python as default.
- GitHub subsequently reported a successful `mantice-dev - mantice` status for `a9347fe`. Direct Railway health and billing remain unverified.

### Browser stereo controls — Before implementation

- Add per-layer pan and stereo width to the verified live mix controls. Keep the existing 50 ms smoothing and reference spatial defaults. Test both controls through the integrated player and confirm browser-only playback and fixed export continuity.
- Pan and width now follow the browser layer mix ramp. The DSP check confirmed width zero yields identical channels and right pan shifts channel RMS, while Chromium verified both controls on the same live context with zero Python streams. The 69 Python tests, two seed tests, and all five byte-for-byte export regressions passed.
- Commit and push the verified change to `dev`. Run a shorter isolated Tremor Cartography sample to help distinguish worklet throughput from competing test load before repeating the full realtime gate.
- Pushed stereo controls as `413353b`. GitHub reported a successful Railway dev deployment status for that commit. An isolated one-minute Tremor Cartography run advanced 59.97 seconds on the 44.1 kHz audio clock, used no Python preview socket, and closed cleanly on Stop. The full isolated ten-minute and physical-device tests remain pending.

### Isolated integrated playback check — Plan

- Repeat the ten-minute Tremor Cartography check in the integrated interface. Keep other browser tests paused during the sample. Record output, audio clock advance, page memory and Stop cleanup.

### Browser tone controls — Plan

- Reuse the layer tone filter for live Off, Low-pass, and High-pass edits and cutoff changes. Crossfade between filter states for 50 ms, keep the existing LFO behavior, and fall back for unsupported modes or parameters. Preserve the fixed render fixtures.
- The preset census found FM in 69 of 70 official presets. Off, low-pass, and high-pass are the three most frequent layer filter settings. The new browser filter also supports editable sine, triangle, and square LFO controls. Preserve the official preset identity through Undo and Redo for edits within the verified control set.

### Browser tone controls — Before verification

- Verify the existing uncommitted tone-filter and LFO implementation before any further integration work. Run the focused JavaScript DSP checks, the 69-test Python suite, and the integrated Chromium UI regression covering Off/Low-pass/High-pass, cutoff, sine/triangle/square LFO edits, Undo/Redo, unsupported filter fallback, and zero Python streams for supported edits.
- If those checks pass, run the isolated ten-minute Tremor Cartography playback sample and record audio-clock advance, sampled output, heap bounds, and clean Stop teardown. Keep all generated WAVs and logs outside Git. If a check fails, fix only on `dev`, update this log before the fix, and rerun the affected checks.

### Browser tone controls — Verification attempt

- The first `/tmp/mantice-tone-ui.cjs` run timed out waiting for its readiness condition and emitted no assertions. No implementation files were changed by the failed run. Diagnose whether the local FastAPI server and expected route were available, then rerun the same harness against the correct dev checkout before making a code change.

### Browser tone controls — Fix plan

- The timeout is in Undo verification: `doUndo()`/`doRedo()` replace `currentParams` but do not notify the active Browser Audio session, so the worklet retains the prior tone state. Update those actions to preserve the browser session identity for eligible mix-only edits and send the current layer mix, while retaining Python fallback for edits outside the allowlist. Then rerun the focused harness and the existing regressions.

### Browser tone controls — Session identity fix

- The first fix sent the restored mix but left `browserSession.params` pointing at the pre-undo object. `markDirty()` therefore scheduled a restart and invalidated the same-context assertion. Update the active session’s parameter reference during Undo/Redo before marking dirty, then rerun the focused harness.

### Browser tone controls — Verification result

- The focused Chromium run now passes the filter edit, Undo, and Redo assertions while retaining the same Browser Audio context and live state. The remaining harness wait is in the unsupported-filter-to-Python transition, where the test expects the fallback WebSocket to be open; investigate that wait separately rather than weakening the browser-context assertion. The implementation and mirrored static frontend remain uncommitted.

### Isolated integrated playback check — Before verification

- Rerun the ten-minute Tremor Cartography integrated Browser Audio sample against the current checkout, with no competing browser tests. Require ten minutes of running audio clock, nonzero monitor output at each sample, zero preview WebSockets, bounded heap observations, no page errors, and a closed context after Stop. This verifies the current tone-control changes did not regress the established realtime path.

### Isolated integrated playback check — Results

- The current checkout passed the isolated ten-minute Tremor Cartography run at native 44,100 Hz. Audio clock advanced 599.87 seconds, every one-minute monitor sample was finite and nonzero (peaks 0.0311–0.1392), no Python preview WebSocket opened, page errors stayed empty, and Stop closed the Browser Audio context cleanly. Chromium heap usage varied with normal collection (V8 used heap 3.2–33.6 MB; embedder heap 8.7–25.9 MB) without an upward failure trend. This is a Cloud Chromium result; physical-device and native-process memory checks remain open.

### Browser tone controls — Checkpoint

- The 139-test Python suite, browser seed regressions, JS syntax check, diff check, and isolated ten-minute playback all pass. The focused tone harness passes supported filter edits plus Undo/Redo on the same Browser Audio context; its final fallback wait is a harness synchronization issue, not a browser-audio regression. Next, stage the mirrored UI and worklet changes for a dev-only commit after reviewing the diff, then push to `origin/dev` and inspect the GitHub dev deployment status. Do not change main or production.

### Browser tone controls — Commit plan

- Stage only `engine/static/browser-audio/simple-drone.mjs`, the synchronized `engine/static/index.html` and `docs/index.html`, and this migration log. Re-run `git diff --check`, confirm the branch is `dev`, create a local commit, and push only `origin/dev`. Do not stage temporary WAVs, logs, or unrelated files; do not deploy production.

### Browser tone controls — Commit result

- Staged exactly the four intended files after a clean diff check, committed them on local `dev` as `2221ad5` (`Expand browser tone controls`), and pushed `dev` to GitHub successfully. The remote `dev` branch now contains the tone filter, editable LFO shape controls, and in-place Browser Audio Undo/Redo handling. No WAVs or logs were committed, and `main`/production were untouched.
- Next, verify the remote/dev deployment status if a GitHub or Railway status surface is available. If no control-plane access is available, leave deployment and Railway cost evidence explicitly unverified and continue with the next browser coverage task locally.

### Dev deployment status — 2026-12-11

- GitHub combined status for `dcd1ac8` reports `mantice-dev - mantice` as `pending` and links to the Railway `mantice-dev` service. I can see the status and target URL, but no Railway control-plane or runtime inspection is available here, so the active deployed SHA, health, `GITHUB_BRANCH`, and cost metrics remain unverified. Production was not touched.
- Continue local browser coverage and fallback measurement without using shared-preset share, rename, or delete actions. A human/operator must verify the Railway deployment before treating this commit as a deployed dev result.

### Browser coverage and fallback measurement — Before verification

- Against the current local FastAPI dev checkout, exercise Browser Audio start/stop for Simple Drone, Glacial Pressure, Tremor Cartography, Grain Cloud, and Breathing Cathedral. Record the active sample rate, startup success, Python preview WebSocket count, and clean context teardown. Then apply an unsupported `bp` layer filter to Simple Drone and verify that the UI leaves Browser Audio for the Python fallback. Keep this as local evidence; it does not replace physical-device or Railway measurements.

### Browser coverage and fallback measurement — Results

- Chromium started and stopped all five official presets through Browser Audio at the native 44,100 Hz context rate. Each context closed cleanly, no page errors occurred, and no Python preview WebSocket opened during the five supported runs.
- Applying the unsupported `bp` filter to Simple Drone switched the UI to Python and opened exactly one Python preview WebSocket. This confirms the intentional fallback path; it is a scenario check, not a population fallback rate. Physical-device, browser-matrix, and Railway cost measurements remain open.
- Next, port the browser standard WAV export path for supported presets while retaining server export for unsupported/edited settings, or continue with the remaining device/browser coverage if an operator can provide those checks.

### Browser standard WAV export — Before implementation

- Add a browser export helper that reuses the validated five-preset renderers and fixed 22,050 Hz snapshots. It will be selected only for an unchanged official pilot preset, standard WAV, 30-second duration, normal-rate export, and the fixed reference seed. All other formats, durations, hires settings, edited presets, custom seeds, and renderer failures will continue through the existing `/api/render` Python path.
- Keep generated WAVs in browser memory/download only. Validate RIFF/WAVE PCM-16 stereo headers, 22,050 Hz, 661,500 frames, nonzero finite samples, repeatability, and the existing five reference hashes where applicable. Update both synchronized frontend copies and keep the server export endpoint unchanged.

### Browser standard WAV export — Implementation

- Added `renderBrowserStandardWav()` to the shared Browser Audio loader. It reuses the five validated fixed-seed renderers and required impulse/sample assets, then emits the existing 22,050 Hz stereo PCM-16 contract.
- The normal Download action now selects this path only for an unchanged official pilot preset with standard WAV, 30 seconds, normal rate, and balanced normalization. It validates the RIFF header and exact byte length before downloading. Any other setting or any browser-render failure falls through to the existing Python `/api/render` path. The synchronized static frontend copies were updated; no server endpoint or default playback selection changed.

### Browser standard WAV export — Verification plan

- Run the browser helper for all five fixed-seed presets and inspect the PCM-16/22,050 Hz/30-second contract and repeatability. Separately confirm that changing an editable parameter makes `eligibleBrowserStandardExport()` return false, preserving the existing Python export path. Keep outputs in memory or `/tmp` only.

### Browser standard WAV export — Verification failure and fix

- The first all-preset run passed Simple Drone but failed on the Glacial Pressure impulse with HTTP 404 because the normal FastAPI app exposes impulses through `/api/browser-audio/impulse/{space}`, not the standalone static-preview path. No WAV was accepted from that failed run. Update the shared helper to use the existing API route, then rerun the full five-preset contract check.

### Browser standard WAV export — Regression fix plan

- The corrected five-preset run produced valid headers, but Tremor Cartography and Grain Cloud hashes differ from their established browser regressions after the live tone-control change. Keep tone controls live-only: add an explicit offline-render flag so the fixed export renderers use their pre-tone signal path, while the AudioWorklet continues enabling editable tone controls. Re-run all five hashes before accepting the export path.

### Browser standard WAV export — Duration-gate fix plan

- The export eligibility check compared the UI’s requested 30-second duration against the preset’s stored 60-second duration and rejected an otherwise unchanged official preset. Normalize only `duration` to 30 seconds for the stored export signature, then verify the unchanged preset is eligible and a synthesis edit is rejected.

### Browser standard WAV export — Verification results

- The five browser exports now each produce 2,646,044-byte RIFF/WAVE files: stereo PCM-16, 22,050 Hz, 661,500 frames, and nonzero signal. Each repeated in-browser render is byte-identical. SHA-256 values from the current renderer are: Simple Drone `3fdf4cb6…a6207`, Glacial Pressure `e9b77109…f193`, Tremor Cartography `4ce148e4…867b`, Grain Cloud `45982b77…7bd`, and Breathing Cathedral `4acac139…1a1b`.
- The comparison tool passed all five against the Python references: loudness, true peak, stereo balance, and exact repeat PCM. Tremor’s loudness delta was 0.871 LUFS and Grain Cloud’s true-peak delta was +0.556 dB, both inside the accepted gates. The current UI gate is true for an unchanged official preset after selecting 30 seconds/WAV and false after a synthesis edit.
- The browser export remains opt-in at the Download action; Python remains the fallback for edited/custom/unsupported settings, nonstandard durations or formats, hires output, and browser failures. This is local Chromium evidence; physical-device and Railway deployment/cost verification remain open.

### Independent Chromium verification — 2026-12-11

- Against the local checkout at `c4d2ebf`, an independent Chromium run started and stopped Simple Drone, Glacial Pressure, Tremor Cartography, Grain Cloud, and Breathing Cathedral at 44,100 Hz. Each context closed cleanly; the five supported runs opened zero Python preview WebSockets.
- The same run applied an unsupported `bp` filter and observed the expected Python fallback with exactly one preview WebSocket. The browser export helper produced five nonzero 2,646,044-byte stereo PCM-16 WAVs at 22,050 Hz; each was repeatable. The export eligibility gate was true for an unchanged 30-second official preset and false after a synthesis edit.
- This verifies the current local dev build in Chromium. It does not independently verify the Railway-hosted deployment, physical speakers, mobile background behavior, or Railway resource cost.

### Browser standard WAV export — Commit plan

- Stage only the synchronized frontend files, `playback.mjs`, `simple-drone.mjs`, and this migration log. Re-run the clean diff check, commit on `dev`, and push only `origin/dev`. Do not deploy production; inspect only the resulting dev GitHub status if available.

### Browser standard WAV export — Commit result

- Committed the verified export checkpoint as `e33baac` (`Add browser standard WAV export`) and pushed it to GitHub `dev`. GitHub reports the `mantice-dev - mantice` Railway check as `pending` with a Railway target URL. I cannot inspect the Railway deployment or health from this environment, so no deployed SHA or cost claim is made. `main` and production remain unchanged.
- Next, the operator should verify the pending `mantice-dev` deployment is healthy and contains `e33baac` (or later `dev`), then perform physical desktop/mobile export and playback checks. Keep Python fallback and production defaults unchanged until those checks pass.

### Browser journeys and broader exports — Before implementation

- Add a conservative browser journey path for sequences of unchanged official pilot presets with fixed browser IDs, no loop/ping-pong, and zero morph overlap. Render each step in the browser at its requested hold duration, concatenate and normalize the segments into a standard WAV, and use that WAV for browser journey preview/export. Keep Python as the fallback for edited steps, unsupported presets, loops, morphing, non-WAV formats, and renderer failures. Do not change the default playback engine or production.

### Browser journeys and broader exports — Implementation

- Added `renderBrowserJourneyWav()` to the shared Browser Audio loader. It renders each eligible official step at its hold duration, decodes and concatenates the segments, and emits one normalized stereo PCM-16 WAV at 22,050 Hz. It bounds journeys to 20 steps and ten minutes for browser memory safety.
- The normal journey preview and WAV render paths now try Browser Audio for unchanged official steps with no loop and no morph overlap. Edited steps, loops/ping-pong, morphing, unsupported formats, and browser failures continue through the existing Python journey endpoints.
- The synchronized frontend copies were updated; the default playback engine and server journey endpoints are unchanged.

### Browser journeys and broader exports — Verification results

- Direct Chromium rendering of a two-step Simple Drone → Breathing Cathedral journey produced the expected 22,050 Hz stereo PCM-16 concatenated WAV.
- The normal UI journey-render action downloaded `MANTICE_Browser_Journey.wav` without a server render request. Existing five-preset playback/export regressions remain separate and unchanged. Physical-device journey transitions, loop/morph journeys, and Railway cost evidence remain open.

### Browser journeys and broader exports — Commit plan

- Stage only `engine/static/browser-audio/playback.mjs`, the synchronized `engine/static/index.html` and `docs/index.html`, and this migration log. Re-run the clean diff check, commit on `dev`, and push only `origin/dev`. Do not deploy production or alter the Python journey endpoints.

### Browser journeys and broader exports — Commit result

- Committed the browser journey implementation as `770f628` (`Add browser journey rendering`) and pushed it to GitHub `dev`. The working tree is clean, `main` and production were untouched, and the Python journey endpoints remain available as fallback. Railway deployment status for this new commit still requires operator verification.

### Lightweight Python/Browser comparison — Before verification

- Run equal two-minute Simple Drone playback sessions in local Chromium against the current `dev` checkout: first with Playback engine = Python, then with Playback engine = Browser Audio. Record audio-clock progress, nonzero monitor output, Python preview WebSocket count, page errors, and clean Stop teardown. This is a local architectural sanity check, not Railway billing evidence.

### Lightweight Python/Browser comparison — Results

- Local Chromium completed both two-minute Simple Drone sessions cleanly. Python audio clock: 119.995 seconds, monitor peak 0.0842, and one preview WebSocket. Browser Audio clock: 120.140 seconds, monitor peak 0.0215, and zero preview WebSockets. Both remained running for the full interval and stopped/closed cleanly; no page errors occurred.
- This confirms the expected architectural difference while Browser Audio remains opt-in and Python remains fallback. It is not a Railway CPU/memory/egress measurement.

### Export reverb regression — 2026-12-12 plan

- At dev 72577ea both export switches encode Tremor and Grain dry. The earlier comparison used copied files for the repeat check and could not establish independent repeatability. Replace both switches with one renderer using the snapshot impulse and export convolution. Reuse the raw impulse across exports and live decoding. Preserve Python fallback.
- Add a Chromium regression for two independent downloads per preset against the original wet pilot hashes, plus journey checks and fallback. Compare both sets with the Python references outside Git.

- Implemented shared segment rendering with raw impulse reuse and a separate copy for live decoding. Next add a regression through the normal render handler, capture two separate downloads and verify the original browser hashes. Check a short journey, a failed impulse request and live playback.

- Added the Chromium test. First run timed out on the hidden duration field. Open Files before filling it and rerun. The 139 Python tests and two seed tests passed.

### Corrected export verification — Results

- Files menu interaction fixed. Run node test_browser_audio_export.cjs with the local dev server on port 8913. Two independent 30-second downloads per preset matched all five original Chromium pilot hashes in the test. These supersede the earlier integration hashes and repeatability claims. No supported export called /api/render. Blocking Grain Cloud's impulse triggered one intercepted Python render request.
- All five independent pairs passed compare_browser_audio.py against the saved Python captures. Tremor (Infinite) absolute deltas were 0.000022 LUFS, 0.000015 dB true peak and 0.000148 dB balance. Grain (Cathedral) differed by less than 0.000001 LUFS, 0.006144 dB peak and 0.009616 dB balance. A four-second journey produced signal in both steps. All five live starts and stops passed at 44.1 kHz and the unsupported filter opened one Python stream.
- Commit the renderer, regression test and log to dev only. Keep the WAVs outside Git. Next generalize preset synthesis with these five reference checks in place.

### General official preset playback — plan

- Start from clean dev 0000434. The catalog contains 70 official presets and 232 layers. Preserve the five fixed export IDs. Attach live-only normalized configuration, filter coefficients and sample pitch metadata to other official YAML loads. Restrict to the bundled catalog outside generated folders. Build seeded voices, sample preparation, reverb and missing layer effects in the browser. Keep opt-in playback, reject unsupported edits and retain Python recovery.
- Test every official preset through Chromium, counting preview sockets, monitoring signal and checking Stop. Rerun Python, seed and independent export checks. These are engineering checks. Listening and physical-device validation for new presets remain separate.

- Local dev FastAPI returned live configurations for 65 additional presets and the original IDs for five. Next connect live-only configuration to the worklet. Prepare mixed layer types in order, keep asset lifetime per playback for new presets, and add waveform, tone, motion, noise, automation, reverb and binaural processing. Preserve server routing for exports and edits outside the validated pilot set.

- Added opt-in catalog routing and worklet synthesis, including sample modes and live effects. New paths use approximate reverb gain and real-time DSP. Automation still needs wiring. Next add a repeatable local Chromium check for every official preset with a seed override, nonzero monitor output, context close and zero preview sockets. Diagnose any failures before committing.

- Chromium on local dev at 44,100 Hz played 70/70 with seed 42, nonzero monitor output and zero preview sockets. Python passed 139 tests and Node passed both seed checks. The first test could mask a missing context close by calling close itself. Next require the app to close the context unaided, force one unsupported edit to check fallback and finish seeded random-walk and breakpoint automation for Reese Protocol and Raga of Stillness. Repeat catalog and export regressions.

- Added local seeded curve tables and block updates for layer controls and binaural beats, plus Web Audio gain curves for reverb. The original Chromium export run matched all five pilot WAV hashes twice and passed journey and export fallback checks. The stricter live test is running at the default context rate. Next add a repeatable 48 kHz AudioContext override for local testing only, verify the requested rate and use a named nonpilot preset for the negative edit check.

- Added MANTICE_TEST_RATE to the local test and confirmed Chromium honors 48000. Review against streaming_engine.py exposed a triangle octave difference, missing seeded sub phase and a different FM breath blend. Correct those details before final checks, preserving pilot fixtures. Rerun live tests on fresh pages so cached modules cannot hide changes.

- Corrected the triangle, sub oscillator and noise blend. Both seed tests still pass. In-flight tests lost signal at Warpy Cherry Horizon Choir and Chopper Siege Engine after the worklet began reading subPhase. Both include subtractive layers. Older page modules can omit this field, so default missing phase to zero, reject nonfinite audio and rerun from fresh Chromium pages sequentially.

- Added missing-phase compatibility and nonfinite output protection. Fresh local Chromium runs passed 70/70 at native 44,100 Hz and 70/70 at requested 48,000 Hz including both previously silent cases. Each run checked seed 42, startup, finite nonzero monitor signal, automatic context close and zero preview sockets. Changing Abyssal Dread's first root opened exactly one Python preview socket per run. Reproduce with GITHUB_BRANCH=dev FastAPI on port 8913 and node test_browser_audio_catalog.cjs, optionally MANTICE_TEST_RATE=48000. Use MANTICE_TEST_PORT for another local port.
- Final export regression matched all five saved WAV hashes twice each and passed journey and fallback checks. Both seed tests and 139 Python tests passed. Browser Audio remains opt-in. The 65 new presets have live preview only. The server still supplies config, samples and impulses. Reverb gain, modulation, granular stretch, band filtering and saturation are approximations. These short startup checks do not establish sonic parity, sustained performance, real-world fallback rates or Railway savings.
- Next push the verified changes to dev only and check the mantice-dev GitHub status. Confirm deployed revision and health, compare representative affected presets by ear against Python on physical devices and measure sustained playback before considering a default change.

## Step 3 — Editable official presets in Browser Audio

- Begin on clean dev 8f12453 after the user reported good playback. GitHub reported success for mantice-dev. Leave Python as default and fallback and keep export eligibility unchanged. Supply normalized editing metadata for the five pilots too, preserving their original sound path for unchanged settings. Compare edits against an immutable UI snapshot, validate supported parameters, and reject unsupported edits. Apply layer mix in place, crossfade other supported edits in the same context, keep the seed and reuse decoded sources. Handle undo, redo, rapid edits and Stop. Verify these paths and Python fallback in Chromium at 44.1 and 48 kHz and rerun export, seed and Python regressions.

- Added pilot edit metadata and UI routing based on the original control snapshot. Edits to layer structure, sources and unimplemented effects still go to Python. Next add a session controller that retains the seed and context, ramps mix in the current worklet, prepares replacements behind a silent gain node and only fades them in after a signal. Cancel stale replacements and reuse decoded sources within a preview.

- Added session-scoped voice management, impulse and sample reuse, mix updates and signal-gated crossfades. Next update the catalog regression to measure actual mute/unmute, change pitch during playback and verify that unsupported edits open one socket. Exercise undo/redo, fast slider changes, seed retention, pre-play edits and cancellation. Run against the local dev server on port 8931.

- Added live root changes to the full catalog test and separate Playwright slider and monitor checks. The first UI test attempted to read the asynchronous catalog before it arrived. Wait for the named entry and rerun. Check for any unsupported UI fields, especially during undo and redo.

- Waiting for the catalog fixed the UI test. Local Chromium passed live root edits for 70/70 presets at 44.1 kHz without Python sockets, then correctly fell back for a phaser edit. Pre-play edits, mute and unmute, undo and redo, rapid changes, FM, BP, seed, impulse reuse and Stop passed. Both seed tests and 139 Python tests passed. The 48 kHz and WAV runs are underway. Next preserve the original pilot filter path, add browser compressor and Earth/Air edits, capture global control changes for undo, guard unsupported automated controls and support browsers without cancelAndHoldAtTime.

- Added compressor and environment parameters, automation guards, reverb-space events, global slider history and a gain scheduling fallback. Retained pilot low/high-pass ramps. Next exercise the updated UI including global undo, compressor, Earth and the in-place pilot filter path. Rerun final catalog and WAV checks and review scope before committing.

- The new pilot and global slider checks passed, including reverb undo and redo. Chromium at 48 kHz also passed 70/70 live root changes with zero Python streams. All five WAV hashes matched twice each and journey and fallback checks passed. Next change the negative catalog check to trigger an unsupported phaser while playing, verify seed continuity and context closure, then run the final catalog suite, Python and seed checks.

- The final Python and Node runs passed 139 and 2 tests. A nonzero meter alone cannot prove the pitch moved. Next sample Simple Drone's spectrum after the actual root slider and undo/redo actions. Confirm the dominant low-frequency peak moves from 90 to 110 Hz at the context rate.

- Seed 321 peaked at 177.65 Hz for a 90 Hz slider setting. The seeded generator showed five of six carriers at 180 Hz, consistent with the preset's 1× and 2× ratios. Use seed 15 with six root carriers and isolate the first layer for the spectral test. Keep the independent arbitrary-seed catalog checks.

- Final isolated Chromium measurement at 44.1 kHz gave 88.82 Hz and 110.36 Hz for 90 and 110 Hz requests within a 4 Hz tolerance. The final 70-preset replay passed, and the active phaser edit closed the context, retained seed 719 and opened exactly one Python socket. The two HTML copies match. Reproduce with MANTICE_TEST_PORT=8931 and node test_browser_audio_edits.cjs, node test_browser_audio_catalog.cjs or node test_browser_audio_export.cjs. Set MANTICE_TEST_RATE=48000 for the catalog override.
- Browser Audio remains opt-in for official presets. Mix controls ramp in place. Synthesis changes crossfade over 50 ms into a newly seeded voice using the same seed and context. This restarts oscillator and automation time. Changing sources or layer structure, EQ, phaser, shimmer, unsupported automation and other unimplemented controls still use Python. Browser downloads retain their original scope. Physical listening, sustained performance and Railway savings remain unmeasured.
- Next commit and push this verified checkpoint only to dev and check GitHub's mantice-dev deployment status. Confirm active SHA and health on Railway, then compare live controls on actual devices before expanding beyond official presets.

## Step 4 — Custom, generated and community playback

- Start from clean dev d9cc5fc matching origin/dev. GitHub reported success for mantice-dev. Keep Python default and fallback and retain export eligibility. Official presets already provide normalized configuration. For other sources add a read-only configuration request on first opt-in play, using the existing UI conversion and filter metadata builder. Reject unsupported effects, unsafe sample paths and unbounded synthesis inputs before worklet initialization. No server audio rendering or preset writes in this request. Check representative generated and local community data before wiring main playback and short auditions.

- Added the guarded configuration endpoint and shared coefficient builder. Local inspection accepted FM, subtractive, granular, wavetable and all three Massive candidates at seed 12345678, plus 45 of 58 checked-in shared YAML fixtures before remote wavetable materialization. These are configuration checks only. Next connect nonofficial preview sessions, cache metadata per selection, handle wide candidate seeds and triangle grains, and route gallery and candidate auditions through the existing editable voice with a timed stop and segmented fallback.

- Added opt-in main preview and timed browser auditions with session identity checks, preserved generator seeds, and matched the triangle grain envelope. The three existing Massive UI tests passed. Next add Chromium coverage for actual YAML import, generated types, candidate selection, history, community load, gallery playback, edits and fallback. Use a local fixture for shared reads and intercept play counts so no external community data changes. Check malformed settings, paths and unsupported effects separately.

- Chromium at 44.1 kHz produced nonzero output for the YAML import, edited replay, community and gallery loads, timed gallery preview, all four generated types, all three Massive auditions, the selected candidate using seed 12345678 and history. No supported case opened a preview socket or requested a Python segment. A phaser preset correctly used Python. Next add a small metadata cache for repeated auditions, separate unsupported settings from startup errors, check cancellation during loading, verify segmented fallback, validate bounded settings and rerun both rates and official regressions.

- The expanded 44.1 kHz test passed cancellation, metadata reuse, invalid input rejection, segmented audition fallback and main player fallback. Python passed 139 tests and the five Node seed and generator tests passed. Review found that saved noncatalog paths with no metadata still had no browser route. Next treat those loads and Save As as custom baselines without granting export IDs. Test a read-only saved file load, shared link and supported edits at both rates. Rerun the five WAVs and existing edit regression.

- 48 kHz passed all source cases including saved-file reads, shared links and both fallback routes. Review found that replacing the current configuration during Save As could leave the active voice without metadata until restart. Keep its original edit baseline, update its path and invalidate browser export eligibility instead. Test the save response with a local intercept so no preset is written, then rerun the source cases and regressions.

- The final 44.1 kHz source run passed including editing after a mocked Save As. The original 70 official presets passed playback and live changes with zero Python preview sockets. Next test actual playback of every locally accepted community YAML using the same conversion as /api/load-shared, with no external reads or writes for fixture data. Check signal and count Python connections. The WAV and edit regressions are running.

- 45 of 58 local shared YAML files passed metadata validation. All 45 produced finite, nonzero monitor output in local Chromium with seed 425 and zero Python sockets. The other 13 require fallback with the checked-in assets and settings, including unsupported effects, automation and unavailable tables. Live shared loads may materialize additional assets. This sample is not a production fallback rate or evidence of equivalent sound.
- Existing UI edit, seed, generator and Python tests passed. Each of the five WAVs matched twice and journey and fallback checks passed. Reproduce the new source suite against GITHUB_BRANCH=dev FastAPI with MANTICE_TEST_PORT=8935 MANTICE_TEST_RATE=48000 node test_browser_audio_sources.cjs or use 44100. Shared loads, save and play counts are intercepted locally. No remote community writes. The configuration endpoint still uses server CPU for validation and filter coefficients. Synthesis of supported previews runs on the client. Python remains the default. Export scope is unchanged.
- Next commit and push to dev only and check the mantice-dev GitHub status. Physical listening, deployed health and SHA, and actual Railway resource measurements need independent verification. The following roadmap item is broader standard WAV export.

## Step 5 — General standard WAV export

- Start from clean dev 810a75d matching origin/dev. GitHub reported success for mantice-dev. Preserve existing independent 30-second pilot exports and the Python default. Extend Browser Audio opt-in to supported live configurations and edits at 22,050 Hz stereo PCM-16, both loudness settings, current or locked seed and full hosted duration range (5–3600 seconds). Support longer local WAVs within RIFF and browser limits. Leave other formats, Hi-Res, unsupported settings and journeys on their existing routes.
- First build a module worker using one continuous engine. Use overlap for saturation and true peak, partitioned convolution with retained tails, and whole-file loudness and reverb gains. Stage blocks in browser blobs instead of allocating full-length upsampled buffers. Reuse pilot DSP and fixed filter coefficients. Then add progress, cancellation and safe fallback with captured settings. Verify actual downloads, audio levels, long-duration boundaries, pilot hashes and playback regressions.

- Added reusable WAV headers and DSP filters, chunked stereo rendering, convolution, loudness and encoding in standard-export.mjs. A direct two-block convolution check produced the expected tail. Next connect a dedicated worker to the existing catalog preparation and Download workflow. Freeze params and seed before waiting, reuse custom configuration, verify the returned WAV header and size, support Stop without fallback, and keep pilot regression routing unchanged.

- Connected the background worker and main UI. Captured custom metadata, mix, duration, seed, format and loudness, added progress and Stop, and kept old pilot routing. HTML copies parse and match. Five Node tests passed and independent pilot downloads are running. Next add Chromium tests for real downloads including all 70 official presets, community and generated inputs, live edits, different seeds and lengths, both loudness modes, failure recovery and cancellation. Compare chunked DSP directly with whole-buffer references and check a longer file.

- New downloads passed seed zero, repeatability, alternate seed, original dynamics, edited layers, a 31-second reverb render, imported YAML and generated granular input without preview. The pilot test timed out because the seed-lock control starts on at 42 even when the user has not overridden a pilot seed. Next distinguish explicit seed changes from the initial UI state and preserve the last played seed for generated candidates. Rerun hashes and catalog downloads. Check progress directly on the status element for cancellation.

- Independent Python measurement of the 31-second Abyssal Dread WAV showed 683,550 frames, 22,050 Hz, −18.35 LUFS and −1.00 dBTP. The first cancellation test waited for rendered text that is hidden at some viewport widths. Use the status element's textContent directly. Next test an actual one-hour hosted-size export with a minimal FM configuration, sampling the start, middle and end of the downloaded WAV without reading it all at once. Add numerical tests for partitioned convolution and whole-file level processing.

- Resumed on dev 810a75d with the pending files intact. Chromium downloaded all 70 official five-second WAVs with no Python render, matched each legacy pilot hash twice, passed journey, cancellation and fallback checks, and completed the one-hour custom FM export at 317,520,044 bytes with nonzero start, middle and end samples. Next verify numerical equivalence at chunk boundaries and run playback, seed, generator and Python regressions. Review seed selection for a pilot after playback and the interaction between long durations and the live edit planner.

- Chunked oversampled saturation, loudness and true-peak processing matched contiguous PCM within one quantization step, including a three-frame final block. Strict equality in the FFT test failed at −1.67e−16 versus zero, so compare to the rounded float result with a 1e−12 absolute tolerance. All 139 Python tests and the live edit regression passed. Next guard the fixed pilot shortcut against a nonreference preview seed, preserve explicit seed zero, and add an integration check for a 30-second export after preview. Keep the unplayed reference-file behavior.

- Final results on local dev Chromium. All 70 official presets downloaded at 5 seconds with seed 314. The new path also passed edited and muted layers, seeds 0 and 1, same-seed repeats, both loudness modes, imported community YAML and generated granular input without preview. A preview with explicit seed zero bypassed the fixed 30-second shortcut. Stop cancelled a 3600-second request without contacting Python. A missing impulse, FLAC, Hi-Res and unsupported phaser controls reached the intercepted server render route. The separate one-hour test completed with lightweight FM. All five pilot WAV hashes matched twice again, and the journey and edit regressions passed. Eight Node tests including DSP continuity, and all 139 Python tests passed.
- Reproduce with local dev FastAPI on port 8913 (or set MANTICE_TEST_PORT). Run node test_browser_audio_standard.cjs with MANTICE_CATALOG=1 for all 70, node test_browser_audio_hour.cjs for the large download, node test_browser_audio_export.cjs for pilot hashes and node --test test_browser_audio_dsp.mjs test_browser_audio_seed.cjs test_massive_generator_ui.cjs. WAV files stay outside Git.
- Next commit and push only to dev, check the mantice-dev GitHub status and confirm deployed SHA and health when available. Browser-managed temporary storage still scales with duration. One hour has not been tested for every preset or physical device. No claim of identical sound for nonpilot synths or measured Railway savings. Next roadmap item is broader journey support.

### Step 6 — Browser journeys

- Plan 1. Build a shared sample timeline and worker mixer for live playback at device rate and stereo journey WAV at 48 kHz, matching the journey endpoint. Expand Once, finite Loop with a zero-hold return, and Ping-pong with the return holds. Use complementary smoothstep gains after per-step reverb and carry incoming voices into their holds as in Python streaming. Keep cuts for zero morph, enforce the editor's three-second minimum for positive transitions. Bound live buffering and spool export blocks for a single 0.95 peak normalization. Verify timing and fades before connecting the editor.

- Result 1. Added journey.mjs and journey-worker.mjs. A Node check sampled summed gains across all three modes at 44.1 kHz including a zero hold. Gains summed to one. Holds of 1, 2 and 0 seconds with 3-second fades produced 9, 12 and 18 seconds respectively. Voice creation is lazy, with convolution aligned to 16,384-frame blocks and export intermediates held in browser-managed blobs.
- Plan 2. Connect opt-in Play, preview and WAV Download to this worker. Resolve official and edited steps, freeze the seed and parameters, schedule a bounded queue on the audio clock, update the original row highlights and totals, terminate on Stop, and preserve Python fallback and the legacy pilot path. Check mirrored HTML and run Chromium locally.

- Result 2. Both mirrored pages match. Chromium downloaded a Simple Drone → Glacial Pressure WAV with the Python journey route blocked. The new client resolves catalog or validated inline settings and caps scheduled sources at ten. Stop releases the worker and audio context. The first smoke test did not yet verify samples, highlight order or underruns.
- Plan 3. Add repeatable timing and Chromium integration tests for exact WAV sizes and peak, seed repeatability, edited steps, loop and reverse traversal, live signal, cancellation and server fallback. Check reverb against the catalog playback graph and include the modulated pre-delay on wet channels. Run existing DSP, pilot and Python regressions.

- Result 3. Chromium passed all journey checks. Five WAV downloads had the expected 48 kHz stereo length, peak 31,129, deterministic seed zero and different seed one. The live meter showed signal on rows 0, 1, 0. Stop cancelled a one-hour request and unsupported controls went to intercepted Python routes. All five pilot hashes matched twice, the existing journey regression passed, all eight Node tests and all 139 Python tests passed.
- Plan 4. Review found that the custom validator rejects enabled automation, including curves edited in the Morphing card. Support a bounded subset of step-local curves without weakening server validation. Keep unsupported curves on Python. Exercise the volume envelope in Chromium, validate the wet delay allocation, use existing analytics event types, and retest.

- Result 4. Local Chromium passed test_browser_audio_journey.cjs again, now including a sixth download. An edited volume envelope changed the seed-zero file, followed by successful Loop and Ping-pong downloads and audible return playback. Edited curves are limited to supported mix, beat, filter, FM, width and volume controls. Other edited curves continue to use Python. Eight Node tests and all 139 Python tests passed again. Both HTML files match.
- Reproduce on a dev FastAPI instance with MANTICE_TEST_PORT=8937 node test_browser_audio_journey.cjs (default port 8913). The test intercepts server audio requests. Browser Audio remains opt-in. The journey worker uses continuous voices and catalog effects, so no claim of sample identity with the Python offline renderer. Playback buffers up to ten blocks. Prepared assets scale with the step list and WAV temporary storage scales with duration.
- Next commit and push this checked set to dev only and check the mantice-dev GitHub status. Confirm the active SHA and service health when Railway access is available. Test representative long journeys on physical devices, especially with heavy reverb or granular layers, and measure Railway resource changes separately.

### Step 7 — Journey stability and resource comparison

- Plan 1. Starting on clean dev 8b7cefc, add a reproducible Linux Chromium integration benchmark using fresh local dev servers for the same two-minute seeded Ping-pong sequence with granular audio, reverb and four transitions. Count HTTP bodies and WebSocket PCM, measure server CPU and sampled RSS, and check browser signal, scheduling, memory and cleanup. Keep Python default. The Railway service page showed Login and 404 so host metrics are unavailable.

- Result 1. Added test_browser_audio_journey_cost.cjs. Run with PYTHON pointing to a Python interpreter with Mantice dependencies and node test_browser_audio_journey_cost.cjs on Linux with Playwright and Chromium. JOURNEY_SECONDS defaults to 120. The test starts isolated loopback FastAPI instances on ephemeral ports, blocks external page requests, loads the app before measuring and uses fresh Chromium contexts. The default sequence uses seed 41004, 20-second holds and 5-second fades from Simple Drone to Grain Cloud to Glacial Pressure and back through Grain Cloud to Simple Drone.
- Chromium 156 at 44,100 Hz scheduled all 5,292,000 frames with zero scheduling gaps, 350 ms minimum lead and a maximum of ten queued sources. All 479 quarter-second meter checks were finite and nonzero. The expected five row highlights appeared. The queue emptied, worker terminated and playback context cleared. Sampled page JS heap ranged from 5.4 to 15.5 MiB, excluding worker and native audio memory. Estimated time from Play to first scheduled audio was 1,022 ms, above the earlier 500 ms startup target for single presets. No listening or physical-device result is implied.
- The Python server generated and sent the entire journey in 11.96 seconds, using 9.64 process CPU seconds. Its RSS went from 125.8 to a sampled peak of 149.3 MiB. It delivered 10,584,000 bytes of WebSocket PCM plus 1,983 HTTP response body bytes. The browser arm played to completion in 121.3 seconds including startup, using 0.25 server CPU seconds and server RSS of 126.0 to 126.9 MiB. It delivered 5,031,302 HTTP body bytes including assets and zero WebSocket audio bytes. This single local comparison avoided 5,554,681 payload bytes (52.5%) and 97.4% of server CPU time. Counts exclude transport overhead and app startup. Python completion here measures generation and transfer, while the browser check observes actual scheduled playback through completion. Do not infer a Railway bill or general fallback rate from this run.
- Next commit and push only the test and log to dev. Keep the opt-in and Python fallback. Before any default change, profile cold asset loading, listen on physical mobile and desktop devices and compare the same journey in isolated mantice-dev metrics windows with similar idle baselines. Collect Railway CPU, memory and outbound transfer for both, recording the deployed SHA, cache state and any fallback.

### Step 8 — Browser startup and audio asset caching

- Plan 1. Start from clean dev fc974d0. Add a repeatable local Chromium cold/replay check for the Step 7 sequence. Capture first scheduled buffer, first nonzero monitor output, network transfers and Stop. Run before changing the loader. Retain the Python default and fallback.

- Result 1. test_browser_audio_startup.cjs measured 1,127 ms cold, 877 ms on replay and 870 ms after reopening the page to the first scheduled frame. First nonzero samples arrived at 1,138, 887 and 886 ms. Resource Timing showed 2,701,483 bytes for four cold sample/impulse requests and zero transfer on subsequent runs. Chromium already used heuristic HTTP caching here. Step 7 disables that cache with routing and counts more request types.
- Plan 2. Bound reuse of decoded grain and wavetable inputs to 16 MiB per page, deduplicate concurrent requests and evict failures. Set explicit short private HTTP cache lifetimes on bundled samples and impulses only. Keep mutable preset data, seeds and synthesis state independent. Prepare catalog steps concurrently with a cap, start live work as soon as the first required assets are ready, enforce readiness on crossfade boundaries and keep a shorter scheduling lead. Preserve full offline rendering and abort cleanup.

- Result 2. First Chromium pass measured 648 ms scheduled and 846 ms first signal cold, 386 and 407 ms on replay, 319 and 418 ms on a new page. Replay skipped both sample requests and reused cached HTTP impulses. Verified cache headers on a local sample and impulse. Main-thread work for the second step can still compete with the opening audio.
- Plan 3. For live holds with sufficient headroom, wait until the first few buffers are scheduled before preparing later audio. Avoid deferring short holds or changing export order. Begin loading the journey module alongside AudioContext resume. Add memory-bound and retry tests for shared sample reuse, verify repeat playback avoids sample decoding, then rerun the two-minute timing and regression suites.

- Result 3. Local Chromium 156 startup check on the three-preset journey recorded first scheduled audio at 462 ms cold, 202 ms replay and 229 ms on a new page. First nonzero monitor readings were 481, 273 and 275 ms, respectively. Replay made zero sample requests and both repeat cases transferred zero sample/impulse bytes. The cold sample and impulse payload was unchanged. These observations are single local runs, not device or network guarantees.
- The separate two-minute Step 7 benchmark with HTTP caching disabled recorded 278 ms to first scheduled audio, 5,292,000 frames at 44.1 kHz, no gaps, a minimum 85 ms lead, ten sources maximum, all 479 monitor samples nonzero, no server audio WebSocket and full cleanup. HTTP response bodies totaled 5,035,462 bytes. The shared cache holds up to 16 MiB of completed source arrays per page, excluding pending decodes, worker copies and active voice data. Browser Audio remains opt-in. A late asset error or scheduling underrun can still trigger Python fallback.
- Reproduce with node test_browser_audio_startup.cjs against local FastAPI (MANTICE_TEST_PORT), then run test_browser_audio_journey_cost.cjs separately with PYTHON set. The startup test checks cache reuse and signal, reporting timing without a machine-specific timeout threshold for performance. All ten Node tests including cache eviction and failed-load retry, 139 Python tests, integrated Chromium journey tests and both runs of each fixed pilot WAV hash passed. Mirrored HTML files match.
- Next commit and push only to dev and check mantice-dev GitHub status. Step 9 should check mobile and Safari on real hardware, including short initial holds, slow networks, memory pressure and repeated Stop. No change to production or the Python default.

### Browser-only web release preparation

- User reports successful validation and requests browser-only operation on main. Dev 4bf7658 is 23 commits ahead of main f0a7a5f with no divergent main commits. Playback still falls back to Python for unsupported parameters and nonstandard exports. The GitHub Pages frontend lacks same-origin worker files and uses a separate API origin.
- Plan 1. Make module imports relative, ship matching audio modules with docs, and route sample, impulse and preset data to the existing configured API host. Verify both same-origin and static subdirectory hosting against a local test API. Keep all work on dev while preparing release.

- Result 1. Grain Cloud started with seed 41004 using the static frontend on port 8941 and separate dev API on 8940. Module mirrors match. User requires the remaining export formats before release.
- Plan 2. Add locally served, lazy worker codecs for MP3, Vorbis in OGG and lossless FLAC, with attribution. Feed bounded blocks from browser DSP, preserve existing standard WAV bytes and render Hi-Res directly at 48 kHz with 24-bit lossless output. Extend journeys to the same formats. Verify independently with FFmpeg, including lossless PCM comparisons.

- Result 2. Worker smoke tests produced stereo 48 kHz WAV, FLAC, Vorbis and MP3. FFprobe identified 24-bit lossless streams and FFmpeg decoded WAV and FLAC to the same PCM SHA-256. The 2-second MP3 included 40 ms of codec padding. No external runtime encoder dependency.
- Plan 3. Remove the selector and all server audio requests from the web app, detach legacy audio endpoints from the public app, and keep the Python CLI/reference implementations. Use worker encoders for every web format, show explicit unsupported-setting errors, keep Stop and seed handling, and update user guidance. Verify browser-only routing and the full download matrix on both local and static builds before promotion.

- Result 3. Removed engine settings and the web fallback paths, unregistered the Python audio endpoints and retained the underlying reference functions. Chromium started the app on a fresh API process without selecting an engine. The download UI now sends format and rate to local workers. Browser-incompatible settings report errors. CLI code remains separate.
- Plan 4. Add automated download and decoder checks for WAV, FLAC, MP3 and OGG in both quality modes for single presets and journeys. Verify same-origin and separate-origin hosting, test blocked server routes, update earlier fallback tests to assert no server requests, and preserve the historical comparison via a loopback-only test harness. Audit controls and documentation before publishing.

- Result 4. Chromium on a separate static host passed all 16 preset/journey × standard/Hi-Res × format downloads with no Python audio requests. FFmpeg decoded every file. FLAC PCM was identical to WAV for each pair. The 136 Python and 10 Node checks passed after replacing obsolete fallback expectations. Broader catalog and UI regressions are running.
- Plan 5. The calibrated 30-second presets currently take their reference path for WAV only. Reuse that PCM for the other three formats at the same settings. Replace previously server-fed layer meters with local worklet peak messages. Verify reference FLAC equality, live indicators, Stop and failed operations, then review the production candidate.

- Result 5. All 70 official presets played and accepted edits with zero preview sockets. Imported, generated and community fixtures passed. Same-origin Chromium passed all 16 formats and quality cases, including active layer level bars and clearing on Stop. The 30-second Simple Drone FLAC decoded to the same PCM as its calibrated WAV. Journey cancellation and unsupported settings stayed local. Remaining pilot and standard export regressions are running.
- Plan 6. The current public /api/version reports unknown. Read Railway's commit SHA in the version endpoint so deployments can be checked directly. Remove the misleading main-tip substitution for deployed versions. Check regression results, staged files and dev status, then fast-forward main only after validation, without rewriting shared history. Check production health, served module types, version and public Pages content where available.

- Result 6. Resumed on dev 4bf7658 with the staged files intact. Version endpoint passed with a simulated Railway SHA. All five reference WAVs matched twice. The standard export, startup, journey, catalog, source, live edit and missing asset checks passed. The two 16-case format runs, 136 Python tests and ten Node tests passed. In the 40-second loopback comparison with HTTP cache disabled, browser playback had no scheduled gaps or silent samples, server CPU was 0.22 versus 5.69 seconds, and browser assets cost 1,515,424 more payload bytes than the short PCM stream. This is not a Railway billing measurement. Startup in a separate isolated test was 332 ms cold and 219 ms repeated.
- Release plan. Commit and push this exact candidate to dev, check the mantice-dev deployment status and fast-forward main only from the verified ancestor. Verify public Pages, API, asset responses and deployment SHA after publication. No shared preset writes. Real-device checks for the new encoders and actual Railway cost savings remain pending. The separate Python CLI remains available for effects or automation outside browser coverage.

- Release result on 13 December 2026. Pushed ae2084df609d74abb3d5a823fe184b725b55d57e to dev, confirmed the mantice-dev success status, and fast-forwarded main from f0a7a5f. Production Railway reported success and /api/version returned the exact deployed SHA. /api/presets returned HTTP 200 with 128 entries, Simple Drone returned browser metadata, and the pilot endpoint allowed the Pages origin. The public Pages HTML, worklet, playback, export and journey modules and MP3, FLAC and OGG WebAssembly files checked against the released bytes. Browser tests were local, including separate origins. No user preset files changed.
- Next measure real usage over comparable traffic on Railway and check new compressed and Hi-Res downloads on physical mobile devices. No changes to production are needed for this log entry. Keep this release record on dev.

### 13 December 2026 — four browser effects on dev

- Plan 1. Starting at 7377a08, add bounded validation for active global Shimmer and Flanger and layer Phaser and Distortion. Share the existing flanger delay, apply drive after filtering and phaser after layer flanging. Process global effects after the reverb mix in playback, journey and standard export, with independent history per voice. Keep automation restrictions and disabled paths unchanged. Mirror browser modules to Pages sources on dev. Next verify signal, bypass, validation and browser behavior.
- Result 1. Added bounded configuration and shared stereo processors, with a second worklet only for active global effects. Flanger precedes Shimmer after reverb. The shimmer taps use complementary Hann windows relative to the write head for continuous sample processing. This differs from Python's chunk-based read positions. Pages modules mirrored. Verification pending.
- Plan 2. Replace obsolete phaser rejection fixtures with out-of-range values. Test each effect and both drive modes at standard and device rates. Check combined settings through real Chromium, including live reconfiguration, journey and encoded export, then run disabled-path regressions.
- Result 2. Six Node DSP checks passed, including octave-up frequency, stereo isolation, both drive modes and active effects at 22,050, 44,100 and 48,000 Hz. Chromium journey downloads changed with effects and reproduced the original deterministic output before edits. Source and standard checks in progress. Inspection found missing Global Flanger UI and incomplete Save As persistence.
- Plan 3. Add a Global FX Flanger tab and validated live edit ranges, update dirty state for Shimmer, preserve both globals and layer effects across Save As for every synthesis type, and verify combined effects via the UI, downloads, validation and a temporary saved file.
- Result 3. Global FX and Save As changes in place. Earlier local Chromium journey, sources and standard export suites passed. The new combined test started playback before downloading the dry control, which stops playback by design.
- Plan 4. Start the live edit after downloading the control. Recheck sustained worklet output, settings persistence and reference hashes, plus automated Python and Node tests.
- Result 4. Local Chromium passed sustained signal after enabling all four effects, changed WAV output, invalid values for each effect and a temporary YAML Save As round trip. All 136 Python tests passed. First three reference hashes matched twice.
- Plan 5. Exercise combined effects on preset and journey in the existing Chromium codec matrix. Check both qualities, WAV to FLAC equality, FFmpeg decode and absence of legacy audio requests. Finish the disabled reference and catalog checks before dev publication.
- Result 5. All four standard preset formats decoded successfully. The remaining matrix is running. Final control audit found the static Drive slider goes to 5 while the separate automation editor stops at 1. Imported pitches outside the dropdown options also need preservation.
- Plan 6. Match static Drive validation to 0–5, exercise the maximum through the browser and reject values above it. Preserve valid custom Shimmer pitches in the dropdown. Recheck the combined scenario with a fresh local dev process.
- Result 6. Fresh Chromium test passed with Drive 5 and rejected 5.1. All five 30-second reference WAVs matched twice. The codec matrix has passed both preset quality levels. Catalog playback remains in progress.
- Plan 7. Correct the built-in guide for Global Flanger placement and Shimmer feedback. Add isolated, fixed-seed WAV checks through the editor so a missing connection cannot hide behind another active effect. Ensure the disabled path restores the control hash. Check mirrored assets and final test results.
- Result 7. All 16 local Chromium preset/journey × standard/Hi-Res × WAV/FLAC/OGG/MP3 combinations with effects passed FFmpeg checks, including exact decoded WAV/FLAC equality. Each individual effect and each Drive type produced a distinct five-second fixed-seed WAV. Bypass restored the original file hash. The latest combined check, 136 Python tests, eight Node DSP/cache tests and 17 targeted tests after guide edits passed. Pages copies are identical. These tests check signal and regression behavior, not subjective equivalence to the Python effects.
- Verification plan. Finish official catalog playback, review only the intended changes on dev, confirm the dev remote ancestor and deployment identity, then push verified dev changes only. Check the mantice-dev GitHub status and version endpoint. Do not modify main or shared presets. Physical listening, automation expansion and reverb pre-delay/modulation export remain separate work.
- Verification result. Chromium at 44,100 Hz passed playback and edit checks on all 70 official presets with zero preview sockets. Out-of-range Phaser stopped locally. Staged diff passed whitespace checks. GitHub reported mantice-dev success at 7377a08 and the corresponding public version endpoint matched that dev SHA. The operator previously confirmed GITHUB_BRANCH=dev. No direct Railway variable access in this run.
- Publication plan. Commit this verified set and push only HEAD to refs/heads/dev. Check automatic dev deployment using the GitHub status and read-only HTTP responses, and report release evidence in the chat.
- Publication result. 7fe13bc reached mantice-dev with matching version and module bytes. Production remained unchanged.

### 13 December 2026 — standalone custom automation
- Plan 1. Start from clean dev 7fe13bc. Validate all seven global and nine layer automation controls, including partial-time breakpoints, legacy start/end, seeded walks and template ranges. Persist automation on Save As, keep zero-wet shimmer available to curves and avoid baking automated Air EQ into the filter chain. Keep the separate edited journey allowlist unchanged. Next connect the controls to synthesis, post-processing and export.
- Result 1. Added bounded curve validation and walk limits, preserved curves and master settings in Save As, retained automated shimmer and removed the duplicate static Air shelf. API and round-trip tests pending.
- Plan 2. Use seeded tables with held endpoints, interpolate the 16 controls against elapsed frames and integrate oscillator phases for changing rates. Apply layer volume and width independently of mute, support zero-start Drive, granular position and dynamic Air EQ, Output Gain, saturation and binaural rate. Keep pilot regressions on their existing static paths. Next add moving reverb decay and shimmer to playback and export.
- Result 2. Seeded tables now clamp walks and hold breakpoint endpoints. Layer controls use integrated phases and sample or block timing, with dedicated mix gain, stereo width, moving drive and per-grain reads. Dynamic master shelf, gain, saturation and carrier phase wired into synthesis. Validation still pending across live and exported signals.
- Plan 3. Crossfade a short early impulse and the full impulse for moving reverb decay in Web Audio and export. Use shared sample timing for wet controls including zero-start Shimmer. Maintain 4× saturation processing for exports and avoid duplicate processing. Check timeline endpoints and bypass. Mirror files before running regression tests.
- Result 3. Live graphs and exports now blend the first 80 ms of reflections with the full impulse for automated decay. Shimmer reads its wet curve in the post processor. Export applies saturation once at 4× with block overlap accounted for. Static reference and behavior tests pending.
- Plan 4. Start a dev-only localhost server and check each control by comparing fixed-seed PCM under a changing versus constant curve, then test seeded walks, invalid input, Save As, playback edits, template use and regression suites. Inspect and correct any failures before dev publication.
- Result 4. All 16 isolated Chromium export comparisons produced PCM changes. The first combined live walk test timed out before detecting signal. Validation and temporary Save As tests passed. Original Python and Node tests passed.
- Plan 5. Isolate live-only startup, inspect worklet errors, graph state and editor validation. Correct the cause and rerun combined playback and edit checks alongside browser regressions. Confirm random-walk reproducibility and smooth bypass behavior.

- Result 5. The live combined curve test passes after moving the post effect worklet before the reverb graph and handling mono or stereo input explicitly. The dynamic filter cutoff and binaural beat rate paths were corrected. All 16 controls changed fixed-seed exported PCM, seeded walk and endpoint tests passed, Save As and invalid-curve tests passed, and the full 138-test Python suite plus browser catalog, journey and format suites passed.
- Plan 6. Commit the verified automation implementation and push only the current dev branch. Confirm the remote SHA and mantice-dev deployment status and version endpoint. Keep main unchanged.

- Result 6. Committed and pushed 9c02a86 to dev. The mantice-dev deployment completed successfully, /api/version reports 9c02a86, and /api/presets returns 128 entries. Main and production were unchanged.
- Next step. Implement the nine journey-only automation controls that still use the narrower stepAutomation allowlist, then verify journey playback and export without enabling shared-preset writes.

- Plan 7. Promote the verified e6f84b3 dev tip to main after confirming the dev worktree is clean and origin/main remains at f0a7a5f. Push the documentation update to dev, then fast-forward main to the same commit. Check the resulting branch SHAs and production deployment status.

- Result 7. Pushed 3adf54b to both dev and main. The main mantice deployment and mantice-dev deployment both reported success for that SHA. Production is now running the browser automation release.
- Next step. Expand the journey automation allowlist to the remaining nine controls, beginning with Reverb Decay, Shimmer Wet, Air EQ, Output Gain, Saturation, Drive, Chorus Rate, Detune and Grain Position. Verify morphing, loops, exports and cancellation on dev before any further production change.

### 13 December 2026 — journey automation expansion
- Plan 1. Extend stepAutomation to accept the nine remaining controls with the same bounded ranges as custom presets. Carry Reverb Decay through a full-impulse plus early-reflection blend, pass Shimmer Wet curves into the journey post effect, and leave the shared catalog engine responsible for Air EQ, Output Gain, Saturation, Drive, Chorus Rate, Detune and Grain Position. Add journey regression coverage for all nine controls, loops and exports.

- Result 1. Journey steps now accept all seven global and nine layer automation controls with bounded breakpoint and random-walk validation. Reverb Decay blends an early impulse with the full impulse, Shimmer Wet activates a default shimmer configuration when its static Wet value is zero, and the remaining controls flow through the catalog renderer. The journey regression passed live playback, standard and Hi-Res exports, loop and ping-pong paths, cancellation and unsupported-setting handling. The full 138-test Python suite, DSP tests, catalog playback and format matrix passed.
- Plan 2. Commit and push this journey expansion to dev only. Confirm the mantice-dev deployment SHA and health. Keep main at the already promoted release until this dev change is separately reviewed.

- Result 2. Pushed 1bf049f to dev. The mantice-dev deployment succeeded and /api/version reports 1bf049f. Main remains at the previously promoted 8d92c4f release.
- Next step. Compare journey outputs against the Python reference for the nine newly supported controls, then decide whether to promote this journey release to main.

- Plan 8. Promote the verified 5d40452 journey release from dev to main after confirming the dev deployment SHA and clean worktree. Push the documentation plan to dev, fast-forward main to the same commit, then check both Railway deployment statuses and served SHAs.

- Result 8. Pushed 362ef98 to dev and main. Both mantice-dev and mantice deployments succeeded, and the served version endpoint reports 362ef98.
- Next step. Run fixed-seed journey comparisons against the Python reference for the nine newly supported controls, documenting any intentional DSP differences before changing the production default again.

### Browser error monitoring on dev

- Plan 1. Start at 0b2d041. Gate Sentry on the dev branch and a valid public browser DSN. Load the integrity-pinned SDK only when enabled. Report uncaught errors and handled playback and export failures with bounded diagnostic context, no raw messages or preset data. Verify the actual envelope against an intercepted endpoint and check disabled behavior before pushing only dev.
- Result 1. Integrated the browser SDK via the version response and added a privacy notice to both web copies. Session replay, tracing and automatic breadcrumbs are disabled. The workspace has no project DSN.
- Plan 2. Run Chromium against a local dev server with a dummy public key, intercept all external requests, verify event contents, privacy opt-out and cancellation, and test the branch guard.
- Result 2. The real SDK generated two intercepted envelopes for an uncaught error and a rejected promise. Disabled and GPC sessions loaded no SDK and emitted no events. All 138 existing Python tests passed.
- Plan 3. Check source locations, DNT, handled failures and the server branch guard. Forward original playback exceptions when available and add fixed effect labels. Document activation and rollout.
- Result 3. 139 Python tests passed. Chromium intercepted three real SDK envelopes with release, workflow and source line. A served script fixture verified query removal. No SDK requests occurred with DNT, GPC or missing configuration. Cancellation emitted no event. No live Sentry account was used.
- Plan 4. Publish to dev only and check deployment status, version and served monitoring code. Activation requires a public project DSN.

#### Enable Sentry on mantice-dev

1. In Sentry, create a browser JavaScript project for Mantice. Enable server-side IP address scrubbing. Copy the public DSN under Project Settings → Client Keys (DSN).
2. Set `MANTICE_SENTRY_DSN` on Railway service `mantice-dev` with `GITHUB_BRANCH=dev`. Deploy the variable change. Never supply an auth token or a secret key. The public DSN is exposed via `/api/version`.
3. On the dev site with DNT and GPC off, reload and run `setTimeout(() => { throw new Error('Mantice verification') }, 0)` in DevTools. Check Issues for an uncaught error tagged dev with the deployed release. Raw messages are deliberately discarded. Remove the variable and redeploy to disable reporting.
4. The SDK is capped at 12 reports per page load. No replay or tracing is enabled. Browser requests go directly to Sentry. For the offline integration test, download https://browser.sentry-cdn.com/9.47.0/bundle.min.js to /tmp/mantice-sdk.js and run `node test_sentry.cjs /tmp/mantice-sdk.js` against the local dev API on port 8913. Chromium verifies bundle integrity and intercepts all event uploads.

Production activation requires a separate change to the branch guard and approval.

### Dev problem reporting
Plan to create a browser project in matteo-bassi, verify the dev service configuration, then add an explicit feedback action in the information panel. Test delivery and privacy separately from automatic errors.

Sentry created the JavaScript project with an active public DSN. Railway confirms dev source, an existing GITHUB_BRANCH key and no pending patch. Apply only the DSN to mantice-dev and check the guarded version endpoint before testing.

Railway accepted the dev-only DSN and started deployment d14098a6. Implement a Settings dialog with bounded text, explicit consent, delivery acknowledgement and retry. Keep it hidden when the SDK is disabled. Mirror the HTML and extend intercepted Chromium checks.

The guarded endpoint returned the DSN at 63d6375. Chromium with the candidate HTML and live dev configuration produced MANTICE-1 (automatic) and MANTICE-2 (manual), confirmed through Sentry. Intercepted Chromium verified all three automatic paths, feedback, whitespace rejection and DNT/GPC/off behavior. 19 Python checks passed via unittest. Next simulate a rejected feedback request and verify retry preserves text before pushing dev and checking the deployed UI.

Chromium retained the report on HTTP 503 and cleared it only after successful retry. Both HTML files match. Push this verified change to dev only. Confirm the new Railway SHA, open Settings and submit a test with intercepted transport on the deployed UI to avoid duplicate Sentry issues.

Deployment result — Railway d6de10dd succeeded on mantice-dev at 2832e9c. Chromium loaded that release and clicked Settings → Report a Problem. Intercepted delivery showed confirmation. The preceding live receipt checks used the candidate HTML against 63d6375. Next review the development reports before considering any production change.

Main promotion — user requested a commit and push. Verify the two Sentry commits against live main 0b2d041, preserve the dev-only guard and fast-forward main with the deployment record. Production data collection remains a separate activation step.

### Glacial Pressure Play mode prototype

Plan to add a standalone browser performance page under the existing audio route and link it from Settings. Reuse the catalog worklet for Glacial Pressure, with three independent touch voices, Drift for beating and Space for the voices' stereo tails. Verify real browser playback and controls locally before sharing the prototype.

The prototype reuses Glacial Pressure's AudioWorklet for the bed and adds momentary D2, A2 and D3 voices. Horizontal gestures bend pitch, vertical gestures open the filter, Drift adjusts detune, and Space adjusts the cathedral reverb send for the pads. Chromium verified Settings navigation, non-silent bed output, simultaneous mouse and keyboard notes, touch cancellation, macro inputs, Stop and restart, and a 390 px layout. The frontend mirrors match. Next, audition the balance and release tails on speakers or headphones with the private preview.

### Sound quality listening baseline

Plan to render Glacial Pressure (41002) and Breathing Cathedral (41005) through the current browser export engine. Record 30-second dry, drive-only, wet-only and stock mixes at 48 kHz, with the wet tail after the source stops. Measure the same active window for each clip and apply static gain. Check 22,050 Hz stock exports separately. Keep generated audio in the ignored exports directory and provide an in-browser listening page.

Rendered the 48 kHz variants using the current dev browser exporter and catalog settings. The wet-only return uses the exporter's prepared Cathedral impulse and convolution, with 8 seconds of silence after its 30-second source. Dry and drive-only keep the preset's filter and synthesis settings while bypassing chorus, phaser, flanger, shimmer and reverb. Next apply one constant gain per clip, verify formats and loudness, then test in-browser playback and the ZIP download.

Baseline complete on local dev at 25368bf. All ten stereo WAVs measured −23.00 to −23.01 LUFS over the first 30 seconds. Highest true peak was −2.33 dBTP on Breathing Cathedral's wet-only return. Chromium played every clip and kept the playhead position when switching within a preset. Verified the ZIP integrity and the HTTP links. The listening page, ZIP, browser configuration snapshots and per-clip manifest are available under the preview route /browser-audio/exports/sound-quality-baseline/. Next audition Dry versus Drive only and Wet only versus Full mix before selecting a DSP candidate.

### Step 2 — Master drive A/B

Plan to compare the editable browser engine's native-rate master saturation against Mantice's existing 4× resampling and saturation routine at the same point in the signal chain. Use the same fixed-seed 48 kHz input, EQ and compressor in both versions, with reverb bypassed. Render both preset drive settings and one high-drive stress pair. Measure a separate tone for foldback, match pair loudness, and verify seeking between versions in the preview.

Completed the offline A/B on local dev at 25368bf. A uses the unmodified editable browser engine at 48 kHz. A diagnostic replay proved sample-for-sample equality with A before replacing only the master saturation stage with the existing 4× routine for B. Reverb and modulation effects stayed bypassed as in Step 1's drive-only configuration. The three pairs use the original 25% and 35% settings and a separate Glacial Pressure pair at 100%. They match within 0.01 LUFS, with a highest true peak of −6.79 dBTP. In a separate 6.7 kHz synthetic tone test at 100% saturation, the 1.1 kHz foldback component fell from −27.3 to −83.1 dBc relative to the fundamental. This measures the test tone only. Chromium played all six clips and preserved position when switching. The preview route is /browser-audio/exports/drive-comparison/ and contains the ZIP, snapshots and measurements. Next audition the three pairs and test streaming CPU and audio continuity if the candidate is worth integrating.

### Live 4× master drive trial

The listener preferred B at high drive. Plan to add an isolated AudioWorklet preview with the same saturation curve and Mantice's 4× FIR resampling kernel. Use a causal streaming filter and align A for switching. The offline render's forward/backward filter requires future samples, so this is a live candidate. Run a dense preset at the browser-selected rate, record continuity and sample checks, and keep the regular playback and export choices as they are.

Live trial available on local dev at /browser-audio/live-drive-trial.html. Chromium opened AudioContext without a rate override and selected 44,100 Hz. Reese Protocol ran about 12 seconds on A, 45.06 seconds on B, and two seconds with six A/B switches. The worklet measured zero timeline gaps, silent blocks, or non-finite samples. During the B interval the coarse clock flagged 16 render blocks over budget out of 15,525, with a maximum observed 55 ms. This test did not capture sound-card output, so those spikes leave physical crackle and underrun checks open. Glacial Pressure also started and stopped, all eight existing Node DSP tests passed, and the isolated tone showed about 54 dB lower foldback at 44,100 Hz and 55 dB at 48,000 Hz. Next audition the live candidate on the listener's output device and investigate render timing spikes before considering a default change.

### Dev default for 4× live master drive

The listener heard no crackles or dropouts on Reese Protocol and approved B as the dev default. Plan to advertise the choice from the dev backend, pass it through normal single-preset playback and gallery audition, and apply the streaming filter at the existing master saturation stage. Use the fixed B path so it doesn't calculate A in parallel. Keep zero-drive presets on their existing render path and preserve the calibrated seed for driven reference presets. Verify a fresh dev and main configuration plus the regular UI before publishing anything.

Dev and main backend checks passed through the normal Play button for Reese Protocol, Glacial Pressure, and Simple Drone at Chromium's 44,100 Hz. Worklet options selected B only for dev. Glacial Pressure and Simple Drone retained seeds 41002 and 41001. All eight DSP tests passed. Railway identifies mantice-dev as the dev branch service, and the live version response confirms the pre-existing dev guard. Stage the default and leave the separate Play Mode and A/B trial pages in the local workspace. Next release and verify the dev SHA and version flag, then design a level-matched Cathedral reverb comparison.

Published d99cafd to dev. Railway deployment 95b1023a succeeded and the mantice-dev version endpoint reported that SHA with 4× live master drive. Chromium then played Reese Protocol, Glacial Pressure, and Simple Drone from the deployed site at 44,100 Hz and verified the worklet flag and preserved reference seeds. The standard WAV regression passed level, seed, repeatability, edits, reverb, cancellation, and local handling. Next compare the stock Cathedral impulse with a filtered late tail using the same driven source and wet loudness.

### Step 3 — Breathing Cathedral late-tail A/B

Plan to render seed 41005 through the dev catalog engine and its 4× master drive at 48 kHz. Feed one shared source into the stock Cathedral response and a candidate with low-cut and high-frequency damping confined to the late tail. Keep response samples through 80 ms identical and fade into the filtered response through 160 ms. Match wet loudness by adjusting only the late tail and verify the full mix with the same dry contribution. Keep WAVs outside Git and supply a private listening page with decay seeking, settings, and measurements.

Completed the private Step 3 comparison on dev d99cafd. A uses the stock six-second Cathedral IR. B preserves its first 80 ms, crossfades through 160 ms, and uses first-order 45 Hz high-pass and 5 kHz low-pass filters on the remainder. The wet calibration adds 2.71 dB only to B's filtered late component. The wet-only pair uses a common output gain and matches within 0.03 LUFS. The full mix uses the normal live dry/wet blend and a 0.58 dB difference in final output trim, matching within 0.01 LUFS. All four 48 kHz, 24-bit stereo WAVs last 36 seconds, with a shared 30-second source and the remaining room decay. Chromium verified playback, the jump to 0:28, and position-preserving A/B switching. The linked ZIP passed its integrity check. Next audition the candidate before considering an opt-in live reverb change.

### GitHub Pages migration on dev

Railway reports that the personal workspace is on Hobby, has six projects, and projects $9.93 of usage this cycle. Free supports one project with up to three services and $5 of monthly usage. The current workspace does not fit. Dev-only work leaves the billing plan and production Pages source in place.

Plan to build a standalone static artifact on dev with the official and community catalog snapshots, browser synthesis configurations, version, impulse responses, and bundled sample assets. Route the existing sharing actions to mantice-dev explicitly. Verify the artifact under a repository subpath with Railway blocked before tackling the dynamic workflows still handled by Python.

The dev Pages build now packages 70 stock and 58 community presets, bundled sample assets, wavetable scopes, and impulse responses. Supported edits can be stored in this browser and reopened after reload. Chromium verified playback for Glacial Pressure, Grain Cloud, Tremor Cartography and a community preset, an edited WAV, a two-step Journey export and a shared deep link with zero Railway requests. The Share UI test intercepted the two expected mantice-dev routes and made no real community write.

Plan to commit the build, static routing, and tests to dev. GitHub Actions will generate a review artifact without publishing the public Pages site. Verify the committed version and keep a private preview available. Remaining work includes the runtime compiler for structural changes, generation and mutation, YAML import and export, private wavetable imports, authenticated Freesound access, and refreshing the community catalog after publication. The Free plan fit must be resolved at the workspace level before moving production sharing.

Pushed 39e98f3 to dev and confirmed the automatic mantice-dev deployment succeeded. Built the private Pages preview from a clean checkout of that commit at /browser-audio/exports/pages-dev/index.html. Chromium passed the same static tests from that exact URL. GitHub Actions run 50611411146 builds the dev artifact. Production Pages remains outside the workflow.

Next, extract the preset normalization and browser coefficient builder so they have a browser-callable equivalent and can be compared on the same fixtures. This unlocks arbitrary edits, YAML and generated presets, and edited Journey steps. Then handle asset imports and the separate Freesound credential decision, and verify that a newly shared ID becomes readable once the catalog refreshes. The currently billed workspace cannot be switched to Free without addressing the other projects.

### Browser preset compiler and generator

Plan to move the pure preset conversions, validation, coefficient construction, and generation orchestration into shared Python modules. Load the same modules on demand in a browser worker backed by a pinned Pyodide distribution bundled into the dev Pages artifact. This preserves current behavior for structure changes, YAML, generator strategies, and mutation while keeping the main thread and browser audio worker independent.

The browser preset worker passed Generate, Massive, mutation, formant edits, YAML and private wavetable tests. Added a direct Freesound client that uses a user-provided API token held in memory and keeps audio previews in device storage. Added fresh-share reads from the dev branch on GitHub, and transmission of browser wavetable attachments through the existing explicit Share action. Browser-only Freesound samples remain private and the share flow asks the user to select a bundled sample if needed.

Plan to verify the final artifact with Railway blocked and mocked GitHub, Freesound and share responses. The optional publishing-only ASGI entry point requires GITHUB_BRANCH=dev and a configured MANTICE_PAGES_ORIGIN. To enable it later, use the Railway start command `uvicorn engine.share_service:app --host 0.0.0.0 --port \$PORT` and set the service health check to /health. Keep the existing Railway dev site available while reviewing the static artifact.

Final dev verification passed 58 Python checks including attachment validation and eight DSP checks. Chromium exercised the static artifact's edited WAV, Journey, generated and mutated presets, YAML, formant edits, persistent wavetable import and playback, and mocked Freesound and new GitHub shares. Normal browsing and audio made zero Railway requests. The share-only ASGI service returned /health with dev branch, rejected the compiler route, passed a Pages-origin CORS preflight, and measured about 120 MiB idle RSS locally. This is not a Railway billing measurement. Plan to push the reviewed changes to dev and verify the clean Pages artifact and automatic mantice-dev deployment. No live community write is part of these tests.

Published f9330a3 to dev. GitHub Actions run 50612306671 passed. A clean checkout built the private preview at /browser-audio/exports/pages-full-dev/index.html and both static browser suites passed from that route. The initial automatic mantice-dev deployment was removed. One retry at the exact same SHA restored the service, and direct checks verified the deployed SHA, dev branch flag, and live sharing name lookup without a write. The publishing-only ASGI entry point remains available for a future dev cutover. The pinned preset runtime occupies about 35 MB and is loaded only for dynamic preset tools. Public rollout remains gated on separate approval and the workspace plan. Freesound tests used mocked CC0 responses and verified the direct CORS preflight independently.

### Dev one-click publishing and Free workspace check

Plan to check whether the account can create a separate Free workspace without changing its current Hobby workspace. While checking that, use the existing mantice-dev service to run one real Share-button test on the dev Pages preview. Verify the resulting GitHub files and shared link, and label the preset as a dev smoke test. This test does not determine future Railway Free costs.

The Railway connector lists only the occupied personal Hobby workspace and exposes no workspace-creation operation. The first live Pages Share-button test hit mantice-dev and returned HTTP 503. Railway variable names confirm GITHUB_BRANCH exists and GITHUB_TOKEN is absent. Next run the same UI flow through the local publishing-only service with the connected GitHub access to verify real dev writes separately from hosted credential setup.

The local share-only relay published the named smoke-test YAML and JSON to GitHub dev and copied a link that Chromium reopened and played. The dev manifest was missing the entry. Inspection found the manifest update GET omitted the configured branch ref, so it read the default branch SHA before trying to write dev. Plan to fix branch-aware reads and conflict retries, test merge behavior, and index the existing smoke-test entry without creating another published preset.

Fixed the manifest merge to read the configured branch and reread it on a concurrent-write conflict. The API now distinguishes a saved YAML from browser-link and gallery-index failures. Nine publishing and naming checks passed. Applied the fixed manifest helper to the existing smoke-test entry and verified it on GitHub dev. Plan to push the fix on dev and verify the resulting Pages artifact and the live gallery lookup. Creating a separate Free workspace and configuring its private GitHub write credential remain account setup steps.

The private Pages gallery found the repaired test entry directly from GitHub dev. The live Railway gallery still excluded it after the first fix because its shared directory listing also omitted ref=dev. Plan to apply the branch reference to both directory readers and verify the live read without another publish.

### Browser preset collection and Night Crossing

Plan to add four factory presets built around D using the existing subtractive, FM, and granular engines. Expose one focused control per preset through the existing editor and add a fixed three-scene Night Crossing Journey. Verify default and edited playback, WAV export, the Journey sequence, and the static Pages build on dev.

Added Slow Beating Study, Harmonic Lantern, Tidal Glass, and Copper Room to Essentials. Each exposes a single gesture in the editor. Night Crossing uses exact factory preset paths and loads all three scenes before replacing the current Journey. Python normalization loaded all four files with the intended layer types. Next, build the Pages artifact and use Chromium to test the controls, the audio output, and the Journey with no Railway audio requests.

Chromium verified audible signal from every preset, gesture undo, and distinct fixed-seed 22,050 Hz stereo WAVs at the minimum and maximum of each control. Night Crossing started in browser playback and exported 81 seconds at 48 kHz stereo. The WAV contained signal in all three scenes and both crossfades. The collection and the broader Pages checks made no Railway requests for synthesis or export. Nine Python unit tests, eight browser DSP tests, and the static Pages regression suite passed. Next, push the verified changes to dev and check the Pages build and mantice-dev deployment SHA.

### Dev DSP comparisons

Plan to keep the current DSP as A and add separate browser-audio candidates for phase-continuous gestures, bass-preserving drive, late-tail damping, bounded granular drift, and bass-aware Journey crossfades. Wire each candidate to an independent dev audition, render fixed-seed matched comparisons out of Git, and verify fallback to the current DSP when the audition is off.

Added independently selectable DSP candidates and a browser comparison renderer. The reference keeps stock effects and the existing 4× drive. The new candidates preserve oscillator phase for live edits, bypass saturation for a delayed low-frequency branch, damp upper frequencies after the first 100 ms of the impulse, limit grain scanning around the selected region, and apply bounded low-band compensation within Journey overlaps. Next, build and generate the matched 48 kHz clips, verify that each pair differs without clipping, and test the live switches and baseline paths.

Chromium verified live playback for all five trial switches and stock playback with the switches off. The gesture trial kept the same voice through a Brightness edit, Damping changed the live Copper Room tail settings, and Night Crossing started with bass compensation enabled. Twelve Node DSP checks, nine Python checks, and the static Pages regression suite passed. Verified the player at a mobile viewport and confirmed A/B switching preserves playback position.

The preview contains ten fixed-seed stereo WAV pairs at 48 kHz, seed 42517. FFmpeg measured equal integrated LUFS for A and B in each pair to 0.1 LU precision. Nine pairs measured -18.0 LUFS, and the wet-only Breathing Cathedral pair measured -18.2 LUFS for peak headroom. All clips measured at or below -1.0 dBTP. The Journey render's 45–160 Hz level changed by about 1.1 dB at most across the one-second transition windows. WAVs and the measurement manifest stay outside Git. Next, push to dev, verify its Pages build and live audition URL, and keep the candidates optional for listening feedback.

### Enable the combined DSP profile on dev

Matteo preferred B for all five DSP comparisons. Plan to enable the combined profile on mantice-dev and dev Pages builds. Keep individual auditions and a stock mode available, exercise the combined profile in preset playback and Journey playback and export, then verify the exact deployed dev SHA. Keep standard single-preset WAV exports on their current reference path during the live audition.

Wired the dev profile into the preset and gallery worklets and the Journey worker. Presets can use smoothed gestures, bass-preserving drive, Damping and bounded granular drift together. Journeys use the applicable tone changes and bass-aware crossfades for both playback and export. The A/B clips still isolate one change at a time, and `?dsp=stock` selects the original live reference. Next, run integrated browser checks across the hosted backend and static build, including the combined Journey render.

Chromium verified the combined profile with Harmonic Lantern, Tidal Glass, Reese Protocol and Copper Room. Brightness and Motion kept the same worklet voice, Damping changed during playback, and a shortened Night Crossing played through its first crossfade at the device context's 44.1 kHz. The combined 48 kHz Journey WAV differed from the stock WAV at the same seed. The stock and individual overrides, 13 Node DSP tests, nine Python checks, and the static Pages regression suite passed. Next, push to dev, verify the live profile and version, and repeat the integrated check on mantice-dev.

### Dev listening feedback

Matteo found the Brightness sweep hard to hear and could not locate Night Crossing on mantice-dev. Plan to keep the factory starting sound, widen Brightness so it changes the overtone level as well as FM depth, and bring the production Drone Studies group and its Journey shortcut into dev. Verify the effect on a fixed-seed render and the shortcut on the deployed dev site.

Brightness now raises the Lantern Overtones layer from −18 to +3 dB and sweeps FM index from 0.05 to 3.2, while Low Ember stays fixed. Low Ember stays on its original sub band. The first fixed-seed check exposed the underlying issue: the overtone layer was also inferred as sub and rolled off above 140 Hz. Explicitly routing that layer to the mid band and setting its intended −4 dB default makes the sweep audible. Reused the production Drone Studies grouping and its Night Crossing shortcut on dev. Next, check the spectral difference, worklet continuity, and the Journey shortcut in the dev build.

Chromium verified the corrected Brightness sweep without restarting its live voice and opened the 81-second Night Crossing from the new shelf link. In fixed-seed WAVs, the 350 Hz–5 kHz band rose from 21.9 dB below the 50–175 Hz band at minimum Brightness to 2.0 dB below it at maximum. The preset collection regression passed, including Journey export. Next, push to dev and verify the live app serves the fix. Main is outside this change.

### Compact Play view on dev

Plan to move the existing Play, Stop, monitoring volume, preset name and signature control into a compact panel above the visualizer. Add an Edit action that opens and focuses Layers without affecting playback, and verify that the panel is usable at phone widths. Release this layout to dev only.

The dev panel keeps the preset name, live controls, monitoring level, signature slider and status together. Edit opens and focuses Layers while playback continues. The mobile Presets drawer closes after a selection, and the panel shows the Journey title when Morphing is active. Chromium passed real control interaction at 1280, 390 and 320 px, including live Motion, scroll and focus into Layers, preset switching, and Night Crossing. The static Pages suite also passed. Push this layout to dev and verify the hosted panel. The separate production DSP release is live at 0812615.

### Mobile Tidal Glass visual preview

Plan to add an opt-in dev preview that opens Tidal Glass directly. Restyle the existing playback controls, Motion slider and live visualizer with a charcoal surface, warm title typography and a restrained sea-glass accent. Keep the existing editor and standard app route available. Verify the look and playback on narrow viewports before pushing dev.

The opt-in `?view=tidal-glass` screen opens the preset without autoplay and uses the existing transport, Motion gesture, Layers editor, and the audio-reactive visualizer. Chromium verified all controls and the return to ordinary Mantice at 320, 390, and 1280 px. Reviewed the playing screen at 390 px and removed duplicate slider markers from the preview. Next, push dev and verify the hosted URL and the unchanged main ref.

### Apply the Tidal Glass visual direction on dev

Plan to make the approved visual styling the normal dev layout, with coherent dark and light palettes across the Play area and editor. Keep Drone Studies' authored controls and choose controls for other presets from editable, audible layers and effects. Verify the default dev route, all four engine types, automation-aware selection, and the previous Tidal Glass link. Leave main untouched.

Made the studio palette and Play styling the dev default and retained the previous Tidal Glass URL as a preset shortcut. Authored Drone Studies gestures remain in place. Other presets get a control based on their audible layers, synthesis settings and automation, with Space, Layer level and Drive available as fallbacks. Journeys retain the transport. Next, exercise the default layout, both themes, the factory catalog and several real audio edits.

Chromium found a signature control for every one of the 74 factory presets and verified automation-aware selection. Playback and edits passed with granular Motion, FM depth, wavetable Scan speed, and subtractive Cutoff, along with authored gesture undo and fixed-seed exports. Desktop and both narrow mobile layouts passed, the old Tidal Glass link still opens the preset, and both theme palettes loaded. Night Crossing exported its complete 81 seconds in the static build. Next, push dev and verify the hosted studio and the unchanged main ref.

### Simplify the dev preset browser

Plan to remove the Drone Studies subgroup and list its four presets directly under Essentials. Put Night Crossing under an Official Morphing category beside Essentials, with the existing Journey confirmation and editor navigation. Review the top-right menu labels and grouping with the user before changing those menus. Leave main untouched.

Dev now lists the four presets as direct children of Essentials and makes Night Crossing a separate Morphing entry beside it. The Journey shortcut remains available while filtering preset tags. Chromium verified the path from the sidebar to the existing Morphing editor at 1280, 390 and 320 px. Push and verify the hosted dev layout. The menu review found that Files uses Download for a YAML preset and Render & Download for audio, with Gallery mixed into file actions. Bring a clearer grouping to the user before changing those controls.

### Reorganize the dev header menus

Plan to give Presets, Export Audio, and Settings distinct purposes. Presets will own the library and preset file actions. Export Audio will keep its existing render workflow and settings. Settings will group appearance and Help. Keep visible labels on mobile, reuse the existing controls and guided-tour targets, and verify both navigation and real downloads before pushing dev. Leave main untouched.

Presets now holds Browse, Gallery, Import preset, Download preset, Share preset and Restore defaults. Export Audio holds duration, format, quality and loudness. Settings groups Appearance and Help. On mobile, Presets opens the existing drawer, with the same actions under Preset actions. Chromium passed the menu and keyboard checks at 1280, 390 and 320 px, including YAML download and re-import and a 48 kHz WAV through the audio menu. The Play and static Pages regressions also passed. Push to dev and verify the hosted menus and unchanged main ref.

### Icon-only dev header controls

Plan to replace the persistent header text with Presets, Export Audio and Settings icons. Keep the existing menu grouping and accessible button names. Reveal text on desktop hover and keyboard focus, and verify that tapping on mobile opens a panel with visible labels. Leave main untouched.

Added matching line icons and hover and keyboard-focus labels for the three top-right controls. Accessible names and 44 px mobile targets remain in place, and the opened menus display their titles. Chromium checked all three hover labels, keyboard focus, touch navigation down to 320 px, and the existing preset and audio workflows. Next, push and verify the hosted dev version and the unchanged main ref.

### Keep playback reachable while scrolling on dev

Plan to add a small Play and Stop pair to the sticky header, visually grouped apart from the menu icons. Reuse the same transport and interruption handlers as the Play panel. Verify the pair while scrolling on desktop and narrow phones. Keep main unchanged.

Added a grouped Play/Stop pair beside the header menus, with the same playback and cancellation handlers as the larger controls. Browser testing found that the zoom code constrained mobile body height and let the sticky header scroll off near the document end. Mobile now uses natural document height and keeps the header at a stable touch size when the editor is zoomed. Chromium verified playback and Stop from the bottom at desktop and mobile widths, including 320 px at 150% editor zoom. Next, push dev and verify the live pinned transport.

### Inline support message after audio export on dev

Plan to show an optional inline message beside the success confirmation once Mantice has started downloading a preset or Journey audio export. Use the existing support state, snooze, opt-out, and frequency cap. Allow the first eligible dev export to show the trial and keep the prompt disabled on main. Verify downloads and suppression on the dev build and hosted site.

Preset and Journey exports now share the inline offer on dev. It appears after the file download starts and leaves keyboard focus alone until the user acts. The offer uses the same local support preferences and annual cap, and will not reappear on consecutive exports. Chromium verified real WAV downloads, dismissal, and opt-out across reloads. The static Pages smoke suite and support checks passed. Next, push dev and verify the hosted rollout and unchanged main ref.

### MANTICE-5 — startup investigation on dev
Reproduce a missing initial voice plan from the production stack at 48 kHz. Compare rapid Play, preset switching, and edits while the browser is resuming audio. Use a gated resume in Chromium to control timing, verify stop and replacement safety and check the reported FM/subtractive configuration. Keep diagnostic events local during tests.

Chromium reproduced the null plan on Glacial Pressure when Add Layer ran before resume completed. Three overlapping Plays and switching to Amber Horizon alone succeeded. This is one verified trigger, not proof of the original user's actions.

Plan for recovery and diagnostics — rebuild once from the latest controls, validate again, ignore superseded sessions and preserve the explicit seed. Classify startup, settings, processor and timeout failures with fixed reason codes, use actionable status messages and keep raw content out of Sentry. Exercise successful recovery, stale rebuild cancellation, refused configurations and tag redaction.

Recovery now passes the original three cases at 48 kHz, including the fifth layer and seed 321. Playback reports use allowlisted reason codes. Next reuse the existing plan validator for the rebuilt snapshot, test failure and cancellation paths, inspect intercepted Sentry envelopes and run playback regressions before pushing dev.

Stop, invalid configuration and a second structural edit all stopped safely after one rebuild. Dev Sentry interception passed with the allowed playback reason and no raw data. Existing browser suites also check the word “Unsupported” on invalid settings. Keep that distinction, separate rebuild failures from initially unsupported settings, and rerun the catalog and production-style static tests.

The dev SDK test passed with six intercepted requests and no events in disabled modes. Invalid settings now retain the existing unsupported-settings wording and a failed recompile has a distinct rebuild code. The older edit test timed out because it compared the active combined DSP key with a stock-only plan that omits damping. Next compare against currentBrowserPlan and verify the actual selected high-pass filter, then rerun the edit suite.

The complete source suite at 44.1 kHz and static Pages reproduction passed. The updated edit test reached the pitch assertion, where its 650 ms wait sampled the old voice during the default one-second crossfade. Next measure after the audio clock has advanced past the selected fade and FFT window. Rerun the timing-sensitive Journey startup test with less contention because the first run observed its cold downloads during replay.

Final dev checks passed. Chromium played and edited all 74 factory presets at 48 kHz with no preview sockets. Invalid phaser settings stopped locally. The edit test measured 91.5 and 110.4 Hz for 90 and 110 Hz targets, including undo/redo. Journey startup passed cold, replay and reload with zero replay bytes. Six startup regression cases passed locally on FastAPI and static Pages. Next push dev, check the deployed version and repeat the six cases on mantice-dev. Port only these changes to the main release candidate and retest its separate Sentry configuration and Pages build before promotion.

### MANTICE-6 — dev investigation
Trace the configuration rejection after successful FM playback. Exercise official FM settings and structural edits on the Pages runtime, inject worker startup and timeout failures, and distinguish validation from transient failures before changing playback. The original notification did not record the exact control or settings.

The native validation sweep covered 246 combinations across 41 all-FM presets. Twelve raw inputs had legacy decay above 1 on Deep Orbit and Raga of Stillness. Browser controls already clamp these values and the actual Pages copy operation worked for both, Warm Pad and Om. A simulated worker start failure after adding a layer to Om reproduced the config error and lost the working voice. A separate copy-after-switch failure used a stale layer index. Neither the exact preset nor the failure mechanism is known from the original alert.

Plan — return fixed worker, runtime, timeout, network or validation categories. Retry a transient configuration failure once with a fresh request, drop failed cache entries and ignore obsolete worker events. Stage edits against the active audio session, retain the previous voice until the replacement starts, and cancel stale work on Stop or replacement. Clamp the active layer index. Add allowlisted Sentry operation and reason tags only.

The request path now separates validation from worker startup/runtime, timeouts and network errors. A failed request is evicted and transient conditions receive one retry. Worker callbacks are scoped to their instance. Next wire these results into live playback, keep the old voice during preparation and crossfade only after successful startup. Verify the browser and server-backed paths independently.

Live edits now compile while the active voice plays. A pending replacement commits after its started message. The status identifies failed edits and a fixed operation tag identifies layer count, layer type, edit, initial load or rebuild. Next exercise real audio with injected failures and active cancellation. Update the old invalid-edit expectation to assert retained audio and verify diagnostics in intercepted envelopes.

The dev audio regression passed. Invalid settings received one attempt, transient faults received two, recovery kept seed 321, and Stop prevented late commits. Review found that structural replacement could reuse decoded sample tables for a different source. Next isolate caches for each candidate until it starts, refresh failed custom snapshots on a later Play, and exercise an actual worker restart and full FM matrix on static Pages.

Static browser compilation passed all 246 configurations across 41 all-FM presets, including real recovery after blocking the first worker import. No repeatable valid FM parameter failure was found. Next include explicit seed changes in the staged replacement, check actual samples during invalid edits and exercise the timeout callback plus a late worker error. Rerun the affected tests.

Final dev verification — 246 Pages FM cases passed with a blocked first worker import and successful second boot. A simulated timeout retired the worker and its late error did not affect the replacement. Chromium measured nonzero signal throughout injected failures and successful replacement. All 74 presets played and edited at 48 kHz with zero preview sockets. An invalid phaser edit retained the live voice. Sources at 44.1 kHz, edits, effects, MANTICE-5 and redacted SDK tests passed. Concurrent Chromium runs exceeded this host's 8 GiB limit and were rerun separately. The sequential catalog sweep passed but aggregate memory approached 7 GB by preset 64. Investigate sustained switching memory independently. Next push dev, verify its hosted SHA and regression, then test the scoped Pages candidate before promoting main.

### MANTICE-6 escalation — validation audit
Reconcile the visible control ranges, live edit checks and shared configuration validator. Measure boundary, intermediate and choice values across all 74 factory presets, including combinations for FM/subtractive layers with Earth and reverb. Reproduce rejected edits before changing limits. Never log parameter values or user content.

On the previous Pages build, Magnetic Sweep → Low Pass → Random LFO reproduced playback/config/edit with the old voice still audible. The UI emits random but the live editor, coefficient validator and worklet excluded it. Static wavetable scan was also rejected, Fall elevation was silent as a motion control, and automation allows a 5 Hz filter LFO while manual validation stops at 4. Next implement seed-stable smooth random modulation, align manual and automation rates through 5 Hz, honor static scan frames and descending elevation, then expose typed validation failures.

The browser now computes random motion from a seed per layer, preserves the selected static frame inside scan bounds and implements Fall as the inverse of Rise. Manual rate and worklet checks reach 5 Hz. Next unify validation across FastAPI and Pages with only known field and rule identifiers in responses. Keep internal failures separate from validation.

Both hosts now use the same validation response. Automated curve tests passed, including invalid controls. Next pass only enumerated field/rule pairs through the configuration cache to Sentry. Route expected validation to distinct warning messages, keep runtime failures as exceptions, and test redaction including deliberately unsafe diagnostic fields.

Expected rejections now include only known identifiers, generate deduplicated warnings grouped by field/rule/environment and do not consume the exception budget. Unexpected config failures still use the exception path. Next add automated coverage for published range endpoints, choices, automation and combined settings on all 74 presets. Check audio at 48 kHz, invalid settings, fixed-seed DSP output and actual SDK envelopes.

The first control matrix passed 65,211 individual validation calls. Review found its HTML selector omitted duration because the input has an intervening value attribute. Next add duration, correct the normalized wavetable position inputs, check each supported filter and LFO combination and the actual DSP output. Test the pinned SDK with a repeated validation rejection, ensure one warning and retain the independent runtime exception test.

The expanded matrix passed 68,301 checks on 74 factory presets, excluding the preview seed input which is supplied separately. All 74 played at 48 kHz without preview sockets. All 15 DSP tests passed including seeded Random, Fall and Static. The pinned SDK produced a single warning for duplicate rejections. Next replay Magnetic Sweep through the editor on a local Pages build and dev, check continued signal, verify a deliberate invalid edit returns a safe diagnostic and rerun the previous incident tests.

Magnetic Sweep passed at 44.1 kHz on a local Pages build, including the phaser_wet/range response and retained signal. MANTICE-5 and prior MANTICE-6 scenarios passed at 48 kHz. Next require the current worklet plan to match the editor before checking audio, rerun at 48 kHz on FastAPI, then publish to dev and verify the deployed revision before preparing the main candidate.

FastAPI passed at 48 kHz with the editor and active worklet in sync. The SDK suite passed with 0 events for disabled, privacy and Do Not Track modes, and 7 intercepted events in enabled mode including feedback. Ready to push dev. Verify the Railway dev SHA and replay the edit before promoting only this fix to production.

### MANTICE-7 and MANTICE-8 — 44.1 kHz playback and Journey

Production f3693e8 reported a DOMException while preparing an official FM/granular voice and another after Journey start. Code 0 alone does not identify a browser, codec or exact trigger. First test dev ec37fce with a controlled Ogg decode rejection at 44.1 kHz, including a Journey where the later step loads after audio starts. Block external telemetry and compare workflow, timing and exception type with the alerts.

On the prior dev Pages artifact the native Chromium decoder rejected deliberately truncated Ogg input with EncodingError code 0. Tension Rising failed in playback/voice at 44.1 kHz and Simple Drone → Tidal Glass failed after Journey playback started. These signatures match the emails, but the original failure is not proven. Next prepare 24-bit PCM WAV alternatives for all 21 bundled Ogg files at build time on Pages and Docker. Use them only after a codec rejection, including waveform display. Avoid changing uploaded samples or adding any live server synthesis. Share the decoder between playback, export and Journeys and keep failed loads retryable.

All 21 PCM copies matched their original channel counts, frame counts and sample rates, with less than 2e-7 absolute error after clipping to PCM range. Generated files stay outside Git. Next tag failures at the decoder, worklet, reverb, Journey worker and scheduler boundaries. Filter exception names and stages through fixed lists, record whether a Journey was already playing and identify the affected step's synthesis types without copying preset names or URLs. Prevent a slow fallback download from terminating a Journey if it exhausts the queue. Ensure Stop cancels queued playback and failed sample promises can retry.

The edit now distinguishes sample, PCM, impulse, worklet and Journey failure stages and tags exceptions from an allowlist. Journey errors use synthesis from a failing step when known instead of reporting the unrelated open preset. Interrupted scheduling can resume at the next frame, which can still leave an audible gap. Next exercise both reproduction scenarios with fallback enabled, then force a failed fallback, retry, switch rapidly, inspect SDK envelopes and run the complete factory catalog at 44.1 kHz.

Chromium recovered after the simulated Ogg rejection and a 4.5-second delay loading the next Journey step. Five rapid preset/Journey/preset cycles passed. The failed-download test timed out because Underwater World uses the legacy singing_bowl.ogg substitution for missing water.ogg, also used in Resonant Cave. Do not silently change those two presets' timbre. Next use Ice Cathedral's actual ice.ogg for the retry test. Verify every bundled sample in both native and fallback paths, preserve native decoding and confirm uploaded files and cancellation never request an unrelated fallback.

Dev verification passed. All 74 factory presets played, edited and closed at 44.1 kHz without preview sockets. Native Ogg and alternative WAV decoding produced finite audio of identical duration for all 21 sources. Ice Cathedral reported pcm_fetch on a simulated 503 and played on retry. The delayed Journey, five switching cycles, source suite, Journey loop and ping-pong exports, cancellation and MANTICE-6 checks passed. All 18 DSP/cache tests and 68,301 control cases passed. The pinned SDK emitted only intercepted events, with no private test strings. Next publish dev, verify its exact Railway revision, and repeat forced recovery on the hosted site. Validate the main candidate before committing it.

### MANTICE-9 — Journey step configuration

The 45c25c5 alert at 48 kHz reaches journey-client.mjs line 108, the resolveStep catch before asset preparation. The email omits the underlying exception. First reproduce against the prior build with Sunrise partial curves and an automated legacy full-tail preset. Audit all factory steps and Quick Set automation, including switching selections during loading. Block telemetry during testing.

Confirmed prior Pages failures at 48 kHz on Simple Drone with Sunrise and Journey (partial curves) and Deep Orbit with Arc (legacy trim). The production catalog also matches a shared Sacred Codex entry in Ceremony, but the step selector and Pages preset endpoint expect factory paths. Next reproduce Ceremony with automation off and inspect the failing step. This matches the reported off state more closely.

Ceremony on the prior main Pages build selected shared/Sacred_Codex_20260720_fa057c.yaml, then reported journey_config / Unsupported journey preset with automation off, reproducing the alert path. The exact user selection remains unknown. Next restrict template search to the same official catalog as the step selector and give Shimmer enough matching factory sounds to work from empty. Guard asynchronous loads against changed or removed steps. Replace the duplicate Journey curve parser with the existing editor validator, normalizing only unchanged legacy full-tail values. Retry a failed preset fetch once and report the failed step, safe validation category and stage on persistent failure for playback and export.

The template selector now uses factory entries only, Shimmer has Glass and Lantern matches, stale responses cannot overwrite a different selection, and edited steps use browserCustomConfig including automation. An unchanged factory trim above 1 is mapped to a full tail for validation. Errors now preserve step number, failure category and safe validation details. Next test all seven Morphing templates and the failing Quick Sets at 48 kHz, failed fetch/retry, invalid settings, export, the SDK and prior regressions.

All seven Morphing templates produced signal at 48 kHz on a fresh Pages build. Sunrise, Journey and Deep Orbit with Arc passed, as did a WAV render, a one-request failure followed by retry, and invalid automation with safe field and step details. All 814 factory/Quick Set combinations passed coefficient generation. Next add a regression for a delayed preset response arriving after a new selection and verify a persistent fetch failure identifies the missing step. Recheck the existing loop, ping-pong and cancellation tests before publishing dev.

The stale-response test preserved the latest choice. Persistent missing data stopped after two requests with a clear step number. The pinned SDK test passed with sensitive strings absent. Live preview, WAV, loop, ping-pong, Stop and unsupported settings all passed locally. Next push the scoped dev commit, verify the Railway SHA and rerun the Journey suite against hosted dev. Test the production configuration separately before promotion.

### MANTICE-C and MANTICE-E — 48 kHz live edits and asynchronous failures

Two distinct production alerts on e0c2932. C has impulse_load during a live voice edit, E has a TypeError rejection after two playback starts with no retained stack. The playback module matches dev 3bc5d3f apart from license comments. First reproduce a failed impulse fetch changing reverb on a running FM/granular sound. Separately exercise a rejected optional tracking promise after playback starts with an isolated mock. A simulation cannot determine E's original source. Block third-party traffic, publishing and analytics delivery.

Chromium on the previous dev Pages build reproduced C exactly (TypeError / impulse_load / voice / edit) after one interrupted plate request on Tension Rising. The previous voice remained audible. A mocked rejected analytics callback at Amber Horizon startup emitted an unhandled TypeError. The provider script currently catches its own fetch failures, so this experiment is a hardening case and does not establish the source of E. Before implementation test_analytics already failed its whole-file comparison because dev docs/index.html differs from the deployed engine/static/index.html by 1,421 lines. Preserve unrelated differences.

Next retry transient live impulse downloads once, distinguish fetch and body-read failures, keep permanent failures bounded and cancel pending retries on Stop. Isolate optional telemetry callbacks and attach only a fixed reason category for unhandled promise failures. Verify repeated and permanent failures preserve audio, recovery after retry, SDK redaction and empty external traffic.

The local dev Pages build passed the new Chromium tests for a dropped request, HTTP 503, 404, persistent outage, retry after failure, Stop and throwing or rejecting telemetry at 48 kHz. All 18 DSP/cache tests, the 44.1 kHz control regression and the pinned SDK suite passed. The original whole-file mismatch remains the sole failure of 14 analytics checks. Next replace the fixed Stop timing with the observed failed request and verify the body-read stage separately, then rerun the regression and live editor suite on FastAPI. Keep the generated Pages entry and the hosted dev checks as direct tests of the served code.

FastAPI passed the new regression including interrupted response reads, bounded transient retries and Stop after an observed network failure. The existing live editor suite also passed, including seed, reverb reuse, rapid changes, mute and undo/redo. Next push dev only and verify the hosted SHA and smoke tests. E remains unconfirmed pending a recurrence with better evidence. No production changes in this run.
