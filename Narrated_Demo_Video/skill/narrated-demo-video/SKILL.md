---
name: narrated-demo-video
description: Produce a polished, voiced 4K product-demo video of a web app, automatically. A markdown talk track drives Playwright through the app, with on-screen storytelling overlays (an opening story slide with a building timeline, spotlight + camera push-in callouts for the big moments, underlines and numbered sticky notes with arrows for smaller points, and a closing card). Frames come from a CDP screencast piped through ffmpeg. ElevenLabs voices each segment, each segment is timed to its clip, timing is refit from the last take, and the result is muxed into one MP4. Use this whenever the user wants a demo video, walkthrough video, screen recording with voice-over, narrated product tour, "record the demo", "make a video of the app", a talk track for a video, or wants to reuse "the demo video style" from ace-banking-demo, even if they don't mention Playwright or ElevenLabs.
---

# Narrated demo video

This is a repeatable pipeline that turns a web app plus a markdown script into a voiced 4K MP4 that tells a story. The proven implementation lives in `reference/`, copied from `ace-banking-demo`. Port it into the target project instead of rewriting it. Its details (frame pacing, overlay placement, ghost-note visibility, the timing refit) took many takes to get right.

## Pipeline

```
TALK_TRACK.md ──voice.mjs clips──▶ voice/*.mp3 + clips.json  (ElevenLabs, cached by hash of voice|model|text)
      │                                   │
      └──record.mjs --voice clips.json --measured timing.json──▶ demo.mp4 (4K, silent) + timing.json + narration.srt
                                          │
                         voice.mjs mux ──▶ demo-voiced.mp4  (each clip placed at its segment's real start; video copied, not re-encoded)
```

A `make-video.sh` runs all three steps. Every run reads the previous `timing.json`, so the second take fits better than the first. Expect to run it twice.

## Files in `reference/`

| File | What it is | How app-specific |
|---|---|---|
| `talkTrack.mjs` | A pure parser and timing module: the segments, the actions, `applyVoiceTiming`, `applyMeasuredTiming` and `toSrt` | Generic. Edit only `ARG_REQUIRED`, `KNOWN`, `POINT_TARGETS` and `POINT_SCOPES` |
| `talkTrack.test.ts` | Vitest tests for the parser and timing | Keep the generic tests and drop the ones tied to app prompt keys |
| `record.mjs` | The recorder: overlay injection, 4K capture, the action runner and the main loop | `overlay()`, the capture code and the highlight, slide and timing code are generic. `SCOPES`, `NAMED`, `openDemo`, `send`, `confirm`, `waitForReply` and the app cases in `run()` are specific to the app |
| `make-video.sh` | The wrapper that runs voice, record and mux Takes the app repo path as its one argument: `make-video.sh <app-repo-path>`. It reads `TALK_TRACK_VIDEO.md` next to itself and writes to `<app-repo>/video-out` | Generic |
| `voice.mjs` | The ElevenLabs `clips` and `mux` steps, plus `--list-voices`. **Defaults are the approved voice recipe** (the settings below; the voice itself is yours to set), so don't change them | Generic. Generic. The voice ID comes only from `ELEVENLABS_VOICE_ID` or `--voice` (no default, `clips` fails without it); the API key comes from the environment or `./elevenlabs.env` |
| `liveliness.py`, `glitchcheck.py`, `fillcheck.py`, `usspell.py` | Pitch-variation scoring and the glitch check (both called by `voice.mjs` on every take), the Whisper filler gate, and the US-English spelling gate (`voice.mjs` runs it on the talk track before voicing) | Generic. Copy them next to `voice.mjs` |

Read `record.mjs` before porting. The top of the file documents it, and `overlay()` holds the CSS and frame loop for every visual.

## Porting into a new app

1. **Check prerequisites.** You need Node 20+, `playwright` with Chromium (`npx playwright install chromium`), `ffmpeg` and `ffprobe`, and `ELEVENLABS_API_KEY` in the environment or a gitignored `.env`. Never print the key. `voice.mjs` already redacts it from error text.
2. **Copy** `talkTrack.mjs`, `record.mjs` and the test into the project (for example `scripts/video/`). Add `"video:record": "node scripts/video/record.mjs"` to the package scripts and `video-out/` to `.gitignore`.
3. **Map the app.** Read the app's UI code and choose stable selectors (aria labels, `data-testid`) for:
   - `NAMED` targets: header, input, latest reply and so on.
   - `SCOPES`: regions to search for phrases, like the chat pane or a side panel.
   - The **"done" signal** for an async action. This is the most important choice. The recorder must wait for the real end of an action, such as a reply badge, a spinner disappearing or a network idle, and never for a fixed sleep.
4. **Rewrite the app actions** in `run()`: `send` (type a prompt visibly at 25 ms per key, then wait for done), tab switches, buttons, a hidden "reset" done off camera and any clock or seed endpoints. Keep the generic cases (`pause`, `point`, `spot`, `slide`, `card`) and the clearing rules at the top of `run()` unchanged.
5. **Get the app into a deterministic state.** Use mock or scripted data, and make the app reset to a clean start. If replies are instant, add a recording-only latency with streaming, like `SCRIPTED_LATENCY_MS`, so the video doesn't look canned.
6. **Hide presenter chrome** (dev badges, top bars, rails) in the `overlay()` CSS. Do it for the recording only, never in the app.
7. **Write the talk track** (see below), then the voice and the `make-video.sh` wrapper.
8. **Validate before any browser launches.** Unknown actions, targets and prompt keys must fail at parse time. A bad cue should never waste a 5-minute take.

## Talk-track format

```markdown
## S01 · Open
- do: slide 13 Kicker | Maya needs four trucks by *5 PM, Friday* | One-line setup | Last night = Saves an estimate ; *6:45 AM = Asks the assistant ; 9:15 AM = Banker calls | One conversation · three agents
- do: start-over
- do: spot 6 header:5 PM Nov 20 -- The deadline | Trucks held until Friday 5 PM | After that, the order lapses
- do: point 4 inspector -- Watch what the app remembers, here

**Say:** One paragraph of narration, voiced as one clip.
```

| Action | Use for |
|---|---|
| `slide <s> <kicker> \| <title> \| <sub> \| <when> = <text> ; … \| <footer>` | **Once, up front.** Sets up who, what and the stakes. `*words*` in the title appear in amber, and a step whose time starts with `*` is marked "now". The slide is up from the first frame and covers the setup actions after it, then fades at the first thing worth watching |
| `spot <s> <targets> -- <kicker> \| <headline>[ \| <bullet> ; …]` | **5–6 big moments only.** Dims everything else, pushes the camera in (at most 1.45×) and shows a callout card with an arrow. Overuse makes it lose its punch |
| `point <s> <targets>[ -- <note>]` | Smaller points. Underlines or rings the targets, and the note becomes a numbered sticky note with an arrow. The segment's previous note stays faintly up |
| `card <text>` | Closing line |
| `pause <s>` | Hold the frame |
| `voice` | **Where the narration starts.** Without it the clip starts at the segment start. Put it after the slow, silent actions (tab switch, opening a new chat) so the voice kicks in when the screen is ready |

Targets are named elements or `scope:<visible text>`. Text inside a paragraph rings only those words. Highlights stay until the next action that changes the screen, so a shortened hold loses nothing.

**Writing the narration:** write one Say paragraph per segment, as a person would speak it. Spell out numbers and times the voice will read ("five o'clock on Friday", "one point two million"). Make each point/spot note shorter than the matching spoken phrase; the eye reads it while the ear hears it. Aim for about 12–15 segments and 4–5 minutes.

**Never narrate ahead of the screen (always use the `voice` cue).** The user hears it immediately: a line that describes a reply while the prompt is still being typed sounds like someone reading a script about something they already know. Every segment with slow actions (tab or view switches, typing, waiting for an LLM reply) needs this:
- Put `- do: voice` after the actions that should play in silence, usually just before the typing starts. The viewer gets a few seconds of the screen changing, then the voice picks up.
- Narrate only what is on screen, or what is about to happen ("She asks if anyone picked up her request. Let's see what she gets back.").
- Split the reply's content into its own segment (`## S12b · …`, ids like `S12b` are allowed) that starts after the reply has finished, holding the `point`/`spot` on the reply.
- Check it by pulling frames at the second each sentence is heard (Whisper `-ml 60` gives sentence times; add the clip's placement from `timing.json`, `startMs + voiceAtMs`).

```markdown
## S12 · The client checks back
- do: tab business
- do: voice
- do: new-conversation
- do: send step6

**Say:** At one thirty, Maya checks back in. She asks if anyone picked up her request. Let's see what she gets back.

## S12b · The client hears back
- do: point 6 chat:Nov 18 | chat:Raj is copied -- Nov 18 target, Raj copied

**Say:** She gets a straight answer. Her banker will call after two…
```

## Timing model (why takes converge)

- A segment lasts `max(clip + breath, holds + 3 s)` (breath is `VOICE_BREATH_S`, 0.8 s in ace-banking-demo and UC-12). Without voice, it uses an estimate of 2.5 words per second plus 1 s.
- `applyMeasuredTiming` takes the last take's `actionsMs` and `pointMs`. The fixed part (typing, waiting for replies) is `actionsMs − pointMs`. Held actions share what is left, shrunk in proportion but never below 1.5 s each. The segment is stretched only if that still doesn't fit.
- A changed Say line makes its clip stale, and the recorder refuses to run until you voice it again.
- A segment with a `voice` cue also gets `voiceAtMs` (time before the cue, recorded in `timing.json`) plus its clip and breath, so the delayed line still ends inside the segment. Expect two takes: the first one measures `voiceAtMs`.
- `mux` places each clip at its segment's actual `startMs + voiceAtMs` and reports any clip that "started late", plus every `SILENCE` over 2 s and every `OVERLAP` (call or dialogue clips included). The goal is **0 overruns, 0 late clips, 0 silences and 0 overlaps**. Check that list before calling a take done.
- **Cut waits the viewer shouldn't sit through** with `cut(fn)` in `record.mjs`. It stops the take's clock (`vnow()`), so no frames are written and the wait vanishes from the video and from timing. Use it for an LLM or Data 360 lookup a card needs, or a slow page load after a click. Don't use it for waits that show progress on screen (typing, a reply streaming in). UC-15: 2–5 s pauses at three points disappeared once the suggest, settle and Service-tab loads were cut.
- **When you change a segment's cues, delete its entry (and the next one's) from `timing.json`** before the next take. Otherwise `applyMeasuredTiming` reuses the old measured length and bakes the old pause or overrun back in. A segment that overran by 15+ s pushes every later clip late, so one take can show overlaps that the next take, re-measured, fixes on its own.
- **A click with no voice over it is dead air** (glide + press ≈ 2–4 s). Put the click at the end of the previous segment, under its narration, or put `voice` before the click so the line covers it, as long as the line describes what's about to appear rather than its contents.
- **A slow lookup that fails late is a data problem, not a timing problem.** UC-15 take 11 waited 3+ minutes per Data 360 query because one DLO in the DMO's union (Databricks) hung. Time the live endpoint before a take (`curl`/`sf api request rest`), and if it's slow, query the DLOs one by one before you raise any timeout.

## Look and feel (keep these, the user chose them)

- **4K:** the layout is 2400×1350 CSS px with `html{zoom:1.6}` into a 3840×2160 viewport. Because of the zoom, `getBoundingClientRect` returns device pixels, so overlay coordinates divide by the zoom.
- There is **no caption band**. The app uses the full frame, and the voice carries the words.
- Prefer underlines to circles. The cursor ripples on each press and moves out of the way while a highlight is up.
- **Mouse moves like a hand, by default** (`glide()` in `record.mjs`): a gentle random arc, ease-in-out, timed by distance (350–1100 ms), a small overshoot and settle on long moves, a short pause before pressing, and the press lands where the cursor already is. Never `mouse.move(x, y, { steps })` in a straight line, and never `locator.click()` (it snaps the pointer to the element's center).
- **No cut-off views and no awkward scrolling.** Bring the newest reply's top into view, and scroll only when its top is hidden.
- There is no dead silence. Holds are trimmed to fit the voice.
- The app's start gate is passed **before** capture starts, and an opening slide is shown before the first frame.
- Notes that should be hidden use `visibility:hidden`, never `display:none`. Measuring a `display:none` element returns 0×0, which made a ghost note blink every frame.

## Review loop

After each take:

1. Check the log: overruns, missing targets, late clips, `SILENCE`/`OVERLAP` lines and frames that arrived undersized. For each silence, pull frames across it to see what the screen was doing (a load, a click, an idle hold), then cut the wait, move the click under narration or move the `voice` cue.
2. Pull frames from the key moments, for example `ffmpeg -ss 145 -i demo-voiced.mp4 -frames:v 1 f.png`, and look at them. Check that no callout covers its own target, no text is cut off and no highlight blinks. For blinking, diff consecutive frames across a window.
3. Fix the cue or the overlay, then run `make-video.sh` again. Only changed lines are voiced again.

## Voice quality gate (required before handing over a video)

Every voiced take must pass all three checks; never hand over a video that hasn't.

1. **Filler check:** transcribe each clip with Whisper (`fillcheck.py <dir> --retake N`, see `JDO/Demo_Seeds/ecosystem_story/video_uc12/`) and re-voice any clip with fillers (um, uh, oh), stutters or improvised words. It writes `transcripts.json`.
2. **Laya naturalness check:** for every segment, ask the local `laya` MCP (`laya_predict_batch`, a `choice` question with labels `natural`, `rushed`, `choppy`) to rate the heard transcript plus its words-per-minute and sentence count. Request shape that works: `{"state": {"segment", "heard_transcript", "words_per_minute_overall", "sentences"}, "questions": {"delivery": {"type": "choice", "instructions": "...", "criteria": {"natural": "...", "rushed": "...", "choppy": "..."}}}}` (`questions` is an object keyed by name, and `choice` needs `criteria`, label → description). Laya's probabilities are soft (about 0.4–0.6), so also treat any segment above about 215 spoken wpm as rushed regardless of the label. Re-voice every segment rated `rushed` or `choppy` (delete its clip, rerun `voice.mjs clips`), then re-check. Report the ratings to the user.
3. **Glitch check:** ElevenLabs sometimes truncates a clip mid-word. You hear a cut or pop at the join that neither Whisper nor a transcript-based check catches (UC-12 v9: S05 ended at −14 dB, still mid-sound). Run `glitchcheck.py <dir>` (next to `fillcheck.py`) on every clip. It flags a clip still loud in its last 15 ms (end above −45 dB or peak above 0.05), one that starts mid-sound (peak above 0.3), and any mid-sentence dropout. `voice.mjs` runs the same gate on every take and never keeps a glitched take. This gate is code, not Laya: in testing, Laya couldn't compare the numbers reliably and labelled clean clips "cut_off". Use Laya for judgments about language and delivery, not for thresholds.
4. **US English:** everything the viewer reads or hears is United States English (behavior, color, favored, labeled, center, summarize, gray). `voice.mjs` refuses to voice a talk track that `usspell.py` flags. Also run `usspell.py` on the app's source dirs (it checks only string literals and JSX text, never comments or identifiers) and on `transcripts.json`, then fix the on-screen strings and any tests that pin them. This is a word list, not Laya: spelling is exact, not a judgment.
5. **Transitions:** when a segment ends on a question or a setup ("So where does that number come from?"), the next segment's first words must answer it directly ("It comes from…"). Never open the answer with an unrelated aside like "This is the part I love": the user called that cut terrible. Read every segment boundary (last line of one, first line of the next) aloud before voicing.

**Approved voice recipe (the user called UC-12 v9 "perfect"; use it by default):** your own cloned or chosen voice (`ELEVENLABS_VOICE_ID` or `--voice`; the original author used a clone), `eleven_multilingual_v2`, stability 0.6, similarity 0.85, style 0.3, speaker boost, speed 0.92 for every clip. Give the first clip an unspoken upbeat `previous_text` lead-in plus a mid-track clip's `previous_request_ids`, so it doesn't start cold and flat. Roll up to 4 takes and keep the most lively one (pitch SD ≥ 2.8 semitones, `liveliness.py`) within 15% of 200 wpm. Reference implementation: `JDO/Demo_Seeds/ecosystem_story/video_uc12/voice.mjs`.

Pacing lessons (UC-12):
- A cloned voice drifts in pace from take to take (180 to 290 wpm on the same settings). Voice **one paragraph per segment**, at **one speed for every clip** (about 0.92), with `previous_text`/`next_text` and `previous_request_ids` chained from the previous segment's clip so energy carries across. Re-roll a clip whose pace is more than 10% off about 200 wpm; only as a last try nudge that clip's speed by at most ±6%.
- **Rejected by the user:** voicing per sentence and stitching (sounds choppy), `atempo` time-stretching (robotic, monotone, "Droopy"), per-clip speeds of more than a few percent (the join is audible, e.g. one clip suddenly slower), and stability below 0.6 or style above 0.3 (more expressive, but it stumbles and the pace swings fast → crawl). Stable beats expressive.
- Punctuation steers pace: run-on lists with em dashes get rushed; short sentences slow the clone down.
- Keep the gap between segments short (about 0.8 s), and make the mouse move like a hand (eased, slightly curved, timed by distance).
- SSML `<break>` tags make a clone improvise ums: don't use them.

## Guardrails

- Keep customer branding and real names out of the product repo when its rules say so. Put the branded talk track, env file, `voice.mjs` and `make-video.sh` in a sibling folder outside the repo, as with `ace-banking-demo-citi/`.
- Name the finished video after the use case (e.g. `Supercharge-Bankers-After-the-Call.mp4`, `Ace-Citi-Agent-Memory-Data360.mp4`): copy `demo-voiced.mp4` to that name after the final mux and hand over that path, never a bare `demo-voiced.mp4`.
- Don't commit `video-out/`. Commit the recorder only when the user approves.
- Ask before you voice a long track with ElevenLabs for the first time, because it costs credits. Cached reruns are free.
