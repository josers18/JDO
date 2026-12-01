#!/usr/bin/env bash
# Voice, record and mux the UC-16 "Triage & Route" demo (Retail Atlas V2, org jdo-oe0sdd, Sarah Smith, Nicholas J Jacobs).
# Needs `sf` logged into jdo-oe0sdd. Each take reads the last take's timing.json so slow actions get room.
# The recorder seeds Nicholas's email + two decoy requests, and deletes them and the routed Case + Task before and after.
# VIDEO_OUT=<dir> writes elsewhere (e.g. video-out-v2) so an earlier video is left alone.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${VIDEO_OUT:-$HERE/video-out}"
# Playwright's bundled Chromium build isn't downloaded here; use the installed headless shell.
export CHROMIUM_PATH="${CHROMIUM_PATH:-$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell}"
mkdir -p "$OUT"
node "$HERE/voice.mjs" clips --track "$HERE/TALK_TRACK_VIDEO.md" --video-dir "$OUT"
MEASURED=(); [[ -f "$OUT/timing.json" ]] && MEASURED=(--measured "$OUT/timing.json")
node "$HERE/record.mjs" --track "$HERE/TALK_TRACK_VIDEO.md" --out "$OUT" --voice "$OUT/clips.json" ${MEASURED[@]+"${MEASURED[@]}"}
node "$HERE/voice.mjs" mux --video-dir "$OUT"
