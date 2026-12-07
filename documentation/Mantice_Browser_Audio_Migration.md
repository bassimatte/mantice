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
