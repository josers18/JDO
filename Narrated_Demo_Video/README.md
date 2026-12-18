# Narrated Demo Video: package

A markdown talk track goes in. A voiced 4K product-demo MP4 comes out. This folder is a portable copy of the `narrated-demo-video` Claude Code skill, plus the documentation and an agent prompt to install it on another machine.

| Path | What it is |
|---|---|
| `skill/narrated-demo-video/` | The skill itself: `SKILL.md` plus `reference/` (recorder, voice script, parser, quality-gate scripts). Drop it into `~/.claude/skills/`. |
| `narrated-demo-video-flow.html` | The visual explainer: flow, every tool and what it does, install steps, quality gates, how to make a new video. Open in a browser. |
| `INSTALL_AGENT_PROMPT.md` | A prompt to paste into Claude Code (or any coding agent) that installs the skill and every dependency, then verifies. |
| `scripts/check-prereqs.sh` | Read-only dependency check. Installs nothing, never prints the API key. |

## 1. The pipeline

```
TALK_TRACK.md ──voice.mjs clips──▶ voice/*.mp3 + clips.json     (ElevenLabs, cached by hash)
      │                                    │
      └─record.mjs --voice clips.json --measured timing.json─▶ demo.mp4 (4K, silent) + timing.json + narration.srt
                                           │
                          voice.mjs mux ──▶ demo-voiced.mp4     (clips placed at real segment starts; video stream copied)
```

`make-video.sh` runs all three steps. Each run reads the previous `timing.json`, so take 2 fits better than take 1. Plan on two takes.

## 2. Every tool, what it does, and how to enable it

### Node.js 20+ (orchestration)
- **Does:** runs `talkTrack.mjs` (parses and validates the script, computes timing, writes SRT), `record.mjs` (drives and records the app) and `voice.mjs` (voices and muxes).
- **Install:** `brew install node` (or any Node 20+ install). **Check:** `node -v`.

### Playwright + Chromium (driving the app)
- **Does:** opens the app, types prompts, clicks, waits for real "done" signals, and injects the on-screen overlays: the opening story slide, spotlight with camera push-in, underlines, numbered sticky notes with arrows, and the closing card. The mouse moves like a hand (eased arcs, timed by distance).
- **Install:** in the app repo, `npm i -D playwright && npx playwright install chromium`. `record.mjs` imports `playwright` from the project it lives in, so install it there, not globally.
- **Note:** a managed or corporate Chrome can block the Playwright download. Use `npx playwright install chromium` for Chrome for Testing.

### Chrome DevTools Protocol screencast (frame capture)
- **Does:** `record.mjs` streams frames from the page over CDP at 2400×1350 CSS px with `html{zoom:1.6}` into a 3840×2160 viewport, so every frame is sharp 4K.
- **Install:** nothing extra. It ships with Chromium.

### ffmpeg and ffprobe (encode, mux, measure)
- **Does:** encodes the screencast frames to `demo.mp4` (24 Mbps), measures clip durations (`ffprobe`), and in `mux` lays each audio clip at its measured start while copying the video stream (no re-encode).
- **Install:** `brew install ffmpeg` (installs both). **Check:** `ffmpeg -version && ffprobe -version`.

### ElevenLabs (narration voice)
- **Does:** `voice.mjs clips` makes one clip per segment's `Say` paragraph. Approved recipe: model `eleven_multilingual_v2`, stability 0.6, similarity 0.85, style 0.3, speaker boost, speed 0.92 for every clip. Clips are chained with `previous_text` and `previous_request_ids` so energy carries across. Up to 4 takes per clip; it keeps the most lively one within 15% of 200 wpm. Clips are cached by a hash of voice, model, settings, pace and text, so only edited lines cost credits.
- **Enable:**
  1. Create an ElevenLabs account. Voice cloning needs a paid plan. A stock voice works on any plan.
  2. Create an API key (Profile, API Keys).
  3. Put it in the environment (`export ELEVENLABS_API_KEY=...`) or in a gitignored `scripts/video/elevenlabs.env` as `ELEVENLABS_API_KEY=...`.
  4. Pick a voice: `node scripts/video/voice.mjs --list-voices`, then pass `--voice <id>` or set `ELEVENLABS_VOICE_ID`. Skip this to use the default.
- **Voice ID:** `voice.mjs` defaults to Jose's cloned voice (`n7jD9bTX5SyieU570qQS`). Override it with `ELEVENLABS_VOICE_ID` or `--voice <id>`. **If you are not using Jose's ElevenLabs account, that ID does not exist for you, so set your own.** The API key is read from the environment or `./elevenlabs.env` next to `voice.mjs`.
- **Cost:** the first voicing of a long track spends credits. Reruns of unchanged lines are free (cached).

### Whisper (filler gate)
- **Does:** `fillcheck.py` transcribes every clip with local whisper.cpp and flags fillers (um, uh, oh), stutters and improvised words. With `--retake N` it deletes flagged clips and re-voices them.
- **Install:** `brew install whisper-cpp` (provides `whisper-cli`), then download a model: `curl -L -o ~/Downloads/ggml-small.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin`. The script reads `~/Downloads/ggml-small.en.bin` by default; override with `WHISPER_MODEL=/path/to/model`.

### Python 3 + numpy (audio and text gates)
- **Does:** `liveliness.py` scores pitch variation (a flat take sounds sad); `glitchcheck.py` finds clips truncated mid-word or with dropouts; `usspell.py` enforces US English on the talk track and app strings. `voice.mjs` calls all three on every take.
- **Install:** `python3 -m pip install numpy`. The other imports are standard library.

### Laya (naturalness gate, optional local MCP)
- **Does:** rates each segment's heard transcript plus words per minute and sentence count as `natural`, `rushed` or `choppy`. Rushed or choppy clips are re-voiced.
- **What it is:** a local, offline classifier (ModernBERT-large, Apache-2.0, [NandhaKishorM/laya](https://github.com/NandhaKishorM/laya)) exposed as an MCP server named `laya`. It runs on the Apple GPU in about 30–60 ms.
- **Install:** follow the laya repo's instructions, then register the MCP server (`claude mcp add laya -- <path>/laya-mcp-server`). On Jose's Mac it lives in `~/.claude/tools/laya`.
- **If you don't have it:** use the fallback rule from the skill: treat any segment above about 215 spoken wpm as rushed and re-voice it. Tell the user the Laya rating was skipped.

### Claude Code (the agent that runs the skill)
- **Does:** reads `SKILL.md`, ports the recorder to the target app, drafts the talk track, runs takes, reviews frames and applies the gates.
- **Enable:** put the skill at `~/.claude/skills/narrated-demo-video/` (user-wide) or `<repo>/.claude/skills/narrated-demo-video/` (one project). Start a new Claude Code session so it loads.

## 3. Install, step by step

```bash
# 1. The skill (user-wide)
mkdir -p ~/.claude/skills
cp -R skill/narrated-demo-video ~/.claude/skills/

# 2. System tools
brew install node ffmpeg whisper-cpp python
python3 -m pip install numpy
curl -L -o ~/Downloads/ggml-small.en.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin

# 3. In the app repo you will record
npm i -D playwright && npx playwright install chromium

# 4. ElevenLabs key (never commit it)
echo 'ELEVENLABS_API_KEY=...' > scripts/video/elevenlabs.env   # after step 5 creates the folder; gitignore it

# 5. Verify
bash scripts/check-prereqs.sh /path/to/app-repo
```

Or paste `INSTALL_AGENT_PROMPT.md` into Claude Code and let it do all of this.

## 4. Quality gates before hand-off

1. **Fillers:** Whisper transcripts contain no um, uh or stutters.
2. **Naturalness:** Laya rates every segment `natural`, and pace stays near 200 wpm.
3. **Glitches:** no clip ends mid-sound or drops out (`glitchcheck.py`).
4. **US English:** the talk track, on-screen strings and transcripts pass `usspell.py`.
5. **Transitions:** each segment opens by answering the last one's closing question.

Target result: 0 overruns, 0 late clips, 0 silences over 2 s, 0 overlaps.

## 5. Making a new video

**Provide:** the app (repo path or URL and how to start it), the story (persona, need, stakes, use-case name), the flow (screens, prompts, clicks in order), a clean repeatable state (seeded data and a reset path), the ElevenLabs key, and approval to spend credits.

**Steps:** check prerequisites, port the recorder into `scripts/video/`, map the app (selectors and the real "done" signal), write the app actions in `run()`, make the state deterministic, write the talk track, run take 1, review frames and the overrun/silence/overlap report, run take 2, run the gates, then hand over `demo-voiced.mp4` renamed after the use case. Full detail is in `skill/narrated-demo-video/SKILL.md`.

## 6. Known portability points

- `voice.mjs` defaults to Jose's cloned voice (`n7jD9bTX5SyieU570qQS`). In any other ElevenLabs account, set `ELEVENLABS_VOICE_ID` or pass `--voice`.
- `make-video.sh` takes the app repo path: `bash make-video.sh /path/to/app-repo`. It reads `TALK_TRACK_VIDEO.md` from its own folder and writes to `<app-repo>/video-out`.
- `record.mjs` has app-specific parts (`SCOPES`, `NAMED`, `openDemo`, `send`, the app cases in `run()`, `DEMO_DAY`, `DEMO_TZ`, `REPLY_BADGE`). The generic parts (overlay, capture, timing) stay as they are.
- `fillcheck.py` expects the Whisper model at `~/Downloads/ggml-small.en.bin` unless `WHISPER_MODEL` is set.
- The skill refers to Jose's example files (`JDO/Demo_Seeds/ecosystem_story/video_uc12/`, `ace-banking-demo`). They are references, not requirements.
