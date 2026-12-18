#!/usr/bin/env bash
# Voice, record and mux the demo video. Needs the app's dev server up (default :4335; record.mjs --url to change).
# Usage: make-video.sh <app-repo-path>   (needs ELEVENLABS_VOICE_ID set, or add --voice to the first voice.mjs call)
# Each take reads the last take's timing.json (--measured) so segments with slow actions get the room they need.
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: $0 <app-repo-path>" >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$1" && pwd)"
OUT="$REPO/video-out"
node "$HERE/voice.mjs" clips --track "$HERE/TALK_TRACK_VIDEO.md" --video-dir "$OUT"
(cd "$REPO" && npm run video:record -- --track "$HERE/TALK_TRACK_VIDEO.md" --out "$OUT" --voice "$OUT/clips.json" --measured "$OUT/timing.json")
node "$HERE/voice.mjs" mux --video-dir "$OUT"
