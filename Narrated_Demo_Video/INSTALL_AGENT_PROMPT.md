# Agent prompt: install the narrated-demo-video skill

Paste everything below the line into Claude Code (or another coding agent) from inside this package folder.

---

You are installing the `narrated-demo-video` skill and every dependency it needs. Work from this package folder (it contains `skill/narrated-demo-video/`, `scripts/check-prereqs.sh` and `README.md`). Read `README.md` first; it is the source of truth for what each tool does.

**Rules**
- Never print, log or commit an API key. Never put a key in a tracked file. If you must store one, use a gitignored `elevenlabs.env`.
- Don't run `sudo`. If a step needs elevated rights or a GUI login, stop and tell me the exact command to run.
- Don't change files outside `~/.claude/skills/narrated-demo-video/`, the app repo I name, and the Whisper model path, unless I say so.
- Ask me before you spend ElevenLabs credits (any `voice.mjs clips` run).
- If a download or install fails on a certificate error, report it. Don't disable TLS verification.

**Steps**
1. Ask me for: (a) the path of the app repo I will record, (b) whether I have an ElevenLabs account and API key, and whether I want a cloned voice or a stock voice. Don't ask anything you can find on the machine.
2. Run `bash scripts/check-prereqs.sh <app-repo-path>` and read the output. Show me the `[MISS]` and `[opt]` lines.
3. Install the skill: copy `skill/narrated-demo-video` to `~/.claude/skills/narrated-demo-video`. If a copy already exists there, run `diff -rq` first and tell me what differs. Don't overwrite without my OK.
4. Install what is missing, in this order, and recheck after each:
   - Homebrew packages: `brew install node ffmpeg whisper-cpp python` (only the ones missing; Node must be 20+).
   - Python: `python3 -m pip install numpy`. If pip refuses (externally managed environment), use a venv and tell me which interpreter the scripts need. The scripts call `python3`.
   - Whisper model: download `ggml-small.en.bin` from `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin` to `~/Downloads/ggml-small.en.bin`, or to a path of my choice and note `WHISPER_MODEL`.
   - In the app repo: `npm i -D playwright && npx playwright install chromium`.
5. ElevenLabs key: tell me to create the key (Profile, API Keys) and add it to `<app-repo>/scripts/video/elevenlabs.env` as `ELEVENLABS_API_KEY=...` or export it. Make sure that file is in the app repo's `.gitignore` (add `scripts/video/elevenlabs.env` and `video-out/`). Then run `node ~/.claude/skills/narrated-demo-video/reference/voice.mjs --list-voices` (a read-only call) and show me the voice names and IDs so I can pick one. `voice.mjs` defaults to the original author's cloned voice (`n7jD9bTX5SyieU570qQS`), which won't exist in my account unless it is theirs, so once I pick a voice, tell me to set `ELEVENLABS_VOICE_ID` (or pass `--voice`).
6. Laya (optional naturalness gate): check `claude mcp list` for `laya`. If it's missing, tell me it's optional, link `https://github.com/NandhaKishorM/laya`, and say the fallback is the words-per-minute rule (flag above about 215 wpm). Don't try to build it unless I ask.
7. Verify without spending credits:
   - Re-run `check-prereqs.sh`; all required lines must be `[ok]`.
   - write a one-line sample file to `/tmp` and run `python3 -I ~/.claude/skills/narrated-demo-video/reference/usspell.py <that file>`; it should print `OK 0 British spelling(s)`.
   - Syntax-check the Node scripts: `node --check` on `talkTrack.mjs`, `record.mjs` and `voice.mjs`.
   - Confirm the skill loads: tell me to start a new Claude Code session and check that `narrated-demo-video` appears in the skill list.
8. Report back as a short table: tool, status, version or path, and what (if anything) I still need to do by hand. List anything you skipped and why. Don't call it done if a required item is `[MISS]`.

When the install is verified, stop. Don't start a recording or voice anything. Offer to begin a new demo video only if I ask, and then follow `SKILL.md` ("Porting into a new app").
