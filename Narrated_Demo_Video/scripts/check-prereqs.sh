#!/usr/bin/env bash
# Read-only check of everything the narrated-demo-video skill needs. Installs nothing, prints no secrets.
# Usage: bash check-prereqs.sh [project-dir]   (project-dir = the app repo that will hold scripts/video/; default: .)
PROJ="${1:-.}"; fail=0; warn=0
ok(){ printf '  [ok]   %s\n' "$1"; }
bad(){ printf '  [MISS] %s\n         fix: %s\n' "$1" "$2"; fail=1; }
opt(){ printf '  [opt]  %s\n         fix: %s\n' "$1" "$2"; warn=1; }

echo "Required"
if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; then ok "node $(node -v)"; else bad "Node 20+" "brew install node"; fi
command -v ffmpeg  >/dev/null && ok "ffmpeg"  || bad "ffmpeg"  "brew install ffmpeg"
command -v ffprobe >/dev/null && ok "ffprobe" || bad "ffprobe" "installed with ffmpeg"
if (cd "$PROJ" && node -e 'require.resolve("playwright")' 2>/dev/null) || (cd "$PROJ" && node --input-type=module -e 'await import("playwright")' 2>/dev/null); then ok "playwright importable from $PROJ"; else bad "playwright in $PROJ" "cd $PROJ && npm i -D playwright && npx playwright install chromium"; fi
if [ -n "${ELEVENLABS_API_KEY:-}" ] || grep -qs '^[[:space:]]*\(export \)\{0,1\}ELEVENLABS_API_KEY' "$PROJ/.env" "$PROJ/scripts/video/elevenlabs.env"; then ok "ELEVENLABS_API_KEY present (value not shown)"; else bad "ELEVENLABS_API_KEY" "export it, or put it in a gitignored scripts/video/elevenlabs.env"; fi
python3 -c 'import sys; assert sys.version_info>=(3,9)' 2>/dev/null && ok "python3 $(python3 -V 2>&1 | cut -d' ' -f2)" || bad "Python 3.9+" "brew install python"
python3 -c 'import numpy' 2>/dev/null && ok "numpy" || bad "numpy (liveliness.py, glitchcheck.py)" "python3 -m pip install numpy"

echo "Quality gates (needed before hand-off)"
command -v whisper-cli >/dev/null && ok "whisper-cli" || opt "whisper-cli (filler gate)" "brew install whisper-cpp"
M="${WHISPER_MODEL:-$HOME/Downloads/ggml-small.en.bin}"
[ -f "$M" ] && ok "whisper model $M" || opt "whisper model at $M" "curl -L -o ~/Downloads/ggml-small.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin   (or set WHISPER_MODEL)"
command -v claude >/dev/null && claude mcp list 2>/dev/null | grep -qi '^laya' && ok "laya MCP registered" || opt "laya MCP (naturalness gate)" "optional; see README section 'Laya'. Without it, use the words-per-minute rule only (about 200 wpm, flag above 215)"

echo
[ $fail -eq 0 ] && echo "All required tools present." || echo "Required tools missing: fix the [MISS] lines above."
[ $warn -eq 0 ] || echo "Optional/gate tools missing: the video can be made but cannot be handed over until the gates are run."
exit $fail
