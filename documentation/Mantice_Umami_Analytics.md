# MANTICE Umami Analytics

## Purpose

Measure aggregate adoption and reliability of MANTICE's major workflows without collecting sound-design data or tracking local users.

The questions this setup should answer are:

- How many visitors actually start audio?
- How many playback requests succeed, fail, or recover through mobile compatibility mode?
- How quickly does audio begin, and how many sessions keep listening for 30 seconds, 2 minutes, or 5 minutes?
- Do people use official presets, community presets, or the gallery?
- Which major synthesis types are enabled when generation succeeds?
- Where do Generate, Mutate, Render, Share, and Wavetable upload workflows fail?
- Which deeper sound-design features are adopted at least once in a page session?
- How often are Gallery, sample sourcing, Wavetable, guides, and Journeys used?
- Which export formats and quality levels are completed?

It is not intended to reconstruct individual identities or collect preset content.

## Privacy boundary

Analytics is enabled only when both the hostname and project path match:

```text
bassimatte.github.io/mantice/
```

It is disabled on local installations, repository forks, preview deployments, and locally opened files. The Umami tracker is not loaded at all on those hosts.

The application does not send:

- Preset names or IDs
- Shared-preset links
- Creator names
- Slider or parameter values
- Imported filenames or file contents
- Audio, samples, or wavetables
- Freesound search queries
- Free-form user text
- Exact error messages
- Exact startup times or continuous interaction traces
- Identifiers supplied by MANTICE
- The local support-reminder score or dismissal state

Every custom property is checked against an explicit allowlist before being sent. URL query strings and fragments are excluded, and the tracker respects the browser's Do Not Track setting.

Every MANTICE page view and custom event is tagged `mantice` through Umami's tracker-level `data-tag` setting. Custom event names also use the `mantice_` prefix. Together, these keep MANTICE traffic separate from Campana and any other application reporting into the same Umami account.

Do not enable Umami session replay or heatmaps for MANTICE. They are unnecessary for aggregate product analytics and would expand the privacy surface.

## Events

| Event | Meaning | Allowed properties |
|---|---|---|
| `mantice_audio_started` | Audio successfully began playing | `source`, `playback`, coarse `startup` bucket |
| `mantice_playback_requested` | A valid Stream, Segmented, or rendered-audio playback attempt began | `playback` |
| `mantice_playback_failed` | A playback transport encountered a terminal or recoverable failure; a successful fallback is recorded as a new request | `playback`, coarse `reason` bucket |
| `mantice_playback_milestone_30s`, `_2m`, `_5m` | Continuous playback reached a once-per-page milestone | `source` |
| `mantice_preset_loaded` | A preset was successfully loaded | `source`, `category` |
| `mantice_generator_completed` | Generation returned a usable result | `mood`, `engines` |
| `mantice_candidate_selected` | A generated candidate was selected | `texture` |
| `mantice_mutation_completed` | Mutation returned a usable result | `amount` bucket |
| `mantice_gallery_opened` | The gallery was opened | `sort` |
| `mantice_gallery_auditioned` | A gallery or candidate preview began | `kind` |
| `mantice_gallery_favorite_changed` | A local favorite was added or removed | `action` |
| `mantice_wavetable_action` | A built-in table was chosen, a WAV import succeeded, or an external creation/search resource was opened | `method` |
| `mantice_sample_action` | A built-in sample or Freesound source was selected for a granular layer | `method` |
| `mantice_render_completed` | Audio was rendered and downloaded successfully | `format`, `quality`, duration bucket, normalization state |
| `mantice_preset_file_action` | A preset file import or export completed | `action` |
| `mantice_preset_shared` | A share link was copied or a new shared preset was uploaded | `mode`, `source` |
| `mantice_workflow_started` | A major product workflow was intentionally started | `workflow` |
| `mantice_workflow_failed` | A major workflow ended at a known failure boundary | `workflow`, coarse `reason` bucket |
| `mantice_feature_used` | A deeper feature was first used in the current page session | `feature` |
| `mantice_guide_started` | First Breath, the Deep Dive chooser, or a Deep Dive chapter opened | allowlisted `chapter` |
| `mantice_guide_step_reached` | A numbered guide step was reached for the first time in the current guide run | allowlisted `chapter`, numbered `step` bucket |
| `mantice_guide_completed` | A guide chapter reached its completion path | allowlisted `chapter` |
| `mantice_journey_action` | A Journey preview, stream, or render successfully started/completed as appropriate | `action` |
| `mantice_support_prompt_shown` | The optional support request became visible after substantial hosted use | `trigger` |
| `mantice_support_action` | The user selected “Not now”, closed the prompt, or permanently opted out | `action` (`later`, `closed`, or `opted_out`) |
| `mantice_support_link_opened` | A permanent or prompted support link was opened | `source` |

Events represent completed outcomes where practical. The two workflow funnel events deliberately record the start and failure boundary of five major workflows; cancellations are not failures. Playback uses its own requested/started/failed funnel. A Stream timeout or network failure followed by Segmented compatibility mode is represented as a failed Stream attempt and a new Segmented request, so recovered mobile sessions remain visible. Duplicate browser error signals for the same attempt are suppressed. Playback milestones and feature adoption are emitted at most once per milestone or feature in a page session. High-frequency controls such as sliders are deliberately excluded.

The support prompt uses a separate browser-local score based only on hosted server work: elapsed hosted playback, successful renders, and short preview equivalents. The score, thresholds, and timestamps are never analytics properties. The prompt first becomes eligible after 15 units, “Not now” or closing the prompt postpones it for both 14 days and 20 more units, and it can appear at most twice in a rolling year. “Don’t ask again” is permanent for that browser. It never appears in local installations and never blocks or delays the action that earned the score.

## Umami Cloud setup

1. Create a free Umami Cloud Hobby account at <https://cloud.umami.is/signup>.
2. Choose the **EU** data region.
3. Add a website named `MANTICE` with domain:

   ```text
   bassimatte.github.io
   ```

4. In **Settings → Websites**, edit MANTICE and copy its Website ID. This UUID is public tracker configuration, not an API key.
5. Confirm that `MANTICE_UMAMI_WEBSITE_ID` contains the public Website ID, `MANTICE_ANALYTICS_TAG` is `mantice`, and `MANTICE_ANALYTICS_EVENT_PREFIX` is `mantice_` in both:
   - `engine/static/index.html`
   - `docs/index.html`
6. Do not add an Umami API key to the repository or browser code.
7. Do not enable session replay or heatmaps.
8. Deploy, open the public MANTICE page, and verify a page view in Umami's realtime view.

The code dynamically loads the official `https://cloud.umami.is/script.js` tracker only when both the Website ID and canonical hostname are valid. It attaches `data-tag="mantice"` to the tracker and prefixes custom event names with `mantice_`, while search parameters and URL fragments are excluded from automatic page views.

Official references:

- <https://docs.umami.is/docs/tracker-configuration>
- <https://docs.umami.is/docs/track-events>
- <https://docs.umami.is/docs/cloud/faq>

## Comparing earlier and current data

- The threshold suffix replaces the old `duration` property on `mantice_playback_milestone`. Include both forms for reports spanning the transition.
- Use `chapter=core` for First Breath. The remaining chapters belong to Deep Dive. The redundant `guide` property is retired.
- For generation, `engines` lists enabled engines in the order `fm`, `subtractive`, `granular`, `wavetable`, joined with `+`. The empty set is `none`. For example, `fm+granular` represents two enabled engines. Group combinations containing the engine of interest to compare with the historical on/off flags.
- Use `mantice_support_link_opened` with `source=prompt` for prompt clicks across both periods. The duplicate `support_action` with `action=opened` is retired.

Run `node --test test_umami_payloads.mjs` to check outgoing payloads offline.

## Suggested reports

Start with these event counts:

1. `mantice_audio_started`
2. `mantice_playback_requested`
3. `mantice_playback_failed`
4. `mantice_preset_loaded`
5. `mantice_generator_completed`
6. `mantice_mutation_completed`
7. `mantice_gallery_opened`
8. `mantice_wavetable_action`
9. `mantice_render_completed`
10. `mantice_preset_shared`
11. `mantice_playback_milestone_30s`, `mantice_playback_milestone_2m`, `mantice_playback_milestone_5m`
12. `mantice_workflow_failed`
13. `mantice_feature_used`

Suggested first funnel:

```text
Pageview
  → mantice_preset_loaded
  → mantice_playback_requested
  → mantice_audio_started
  → mantice_generator_completed or mantice_mutation_completed
  → mantice_render_completed or mantice_preset_shared
```

Useful breakdown properties include `source`, `startup`, `category`, `mood`, `wavetable`, `method`, `workflow`, `reason`, `feature`, `format`, `quality`, `duration`, and `mode`.

Build separate conversion funnels for each major workflow:

```text
mantice_workflow_started (filter by workflow)
  → its matching completion event
```

Compare matching `mantice_workflow_failed` counts by the same `workflow` and coarse `reason`. Do not sum every workflow into a single conversion rate: Generate, Render, Share, and Wavetable upload have different user intent and completion costs.

For retention of attention rather than return visits, compare `mantice_audio_started` with the three milestone events above. These milestones require uninterrupted playback and are emitted only once per page session.

For playback reliability, compare `mantice_playback_requested` with `mantice_audio_started`, broken down by `playback`. Then inspect `mantice_playback_failed` by `reason`. A failed `stream` followed by a `segmented` request indicates compatibility fallback rather than complete session loss.

For onboarding, compare `mantice_guide_started` with `mantice_guide_completed` by `chapter`. Use `mantice_guide_step_reached` to identify the first step where a chapter loses readers. Step numbers and chapter IDs are fixed allowlisted buckets; guide copy and control values are never sent.

For voluntary support, compare `mantice_support_prompt_shown` with `mantice_support_link_opened` filtered to `source=prompt`. `mantice_support_action` distinguishes explicit “Not now”, closing through the X/backdrop/Escape, and permanent opt-out. The permanent About and Settings links use their own source values, so they can be distinguished from prompted interest. The shared portfolio support page separately records privacy-safe payment-option clicks as `portfolio_support_checkout_opened`. Do not infer donations from link opens or checkout starts: only PayPal can confirm a completed contribution.

When the Umami account contains multiple applications, filter reports by tag `mantice` before interpreting MANTICE adoption or workflow counts.

## Interpretation cautions

- Privacy-preserving visitor and session counts are approximate, not persistent user accounts.
- Browser privacy tools and content blockers will reduce measured traffic.
- Visitors using local Python or browser installations remain deliberately invisible.
- Event counts are not the same as unique people.
- The privacy notice should disclose the use of anonymous, cookieless Umami analytics even when a consent banner is not required.
