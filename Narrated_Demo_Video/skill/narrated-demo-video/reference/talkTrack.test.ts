import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROMPTS } from "@/components/guide/content";
import { VOICE_BREATH_S, applyMeasuredTiming, applyVoiceTiming, missingPromptKeys, parseTalkTrack, promptKeysFromSource, toSrt, zonedWallToUtc } from "../scripts/video/talkTrack.mjs";

type Seg = { id: string; actions: { type: string; arg?: string; seconds?: number }[]; seconds: number; say: string };
const parse = parseTalkTrack as (md: string) => Seg[];

const SAMPLE = `# Title

## S01 · Open
- do: start-over
- do: pause 2

**Say:** Hello there.

## S02 · Ask
- do: send day

**Say:** Another line.
`;

describe("talk track", () => {
  it("a voice cue delays the line: measured time before the cue plus the clip must fit", () => {
    const segs = parse("## S01 · X\n- do: send day\n- do: voice\n- do: point 2 reply\n\n**Say:** hi\n## S01b · Y\n- do: pause 1\n\n**Say:** yo\n");
    expect(segs.map((s) => s.id)).toEqual(["S01", "S01b"]);
    expect(segs[0].actions[1]).toEqual({ type: "voice" });
    applyVoiceTiming(segs, [{ id: "S01", text: "hi", ms: 4000 }, { id: "S01b", text: "yo", ms: 1000 }]);
    applyMeasuredTiming(segs, [{ id: "S01", seconds: 5, overrunMs: 0, actionsMs: 4000, pointMs: 2000, voiceAtMs: 3000 }]);
    expect(segs[0].seconds).toBeCloseTo(3 + 4 + VOICE_BREATH_S); // time before the cue + clip + breath
    expect(() => parse("## S01 · X\n- do: voice now\n\n**Say:** hi\n")).toThrow(/takes no argument/);
  });

  it("parses segments, actions and narration", () => {
    const segs = parse(SAMPLE);
    expect(segs[0]).toMatchObject({ id: "S01", actions: [{ type: "start-over" }, { type: "pause", arg: "2" }], say: "Hello there." });
    expect(segs[1].actions[0]).toEqual({ type: "send", arg: "day" });
  });

  it("times narration at 2.5 words a second plus 1 s", () => {
    const ten = "## S01 · X\n- do: pause 1\n\n**Say:** one two three four five six seven eight nine ten\n";
    expect(parse(ten)[0].seconds).toBe(5);
  });

  it("holds at least the pauses plus 3 s", () => {
    expect(parse("## S01 · X\n- do: pause 6\n\n**Say:** hi\n")[0].seconds).toBe(9);
  });

  it("rejects an unknown action before anything runs", () => {
    expect(() => parse("## S01 · X\n- do: teleport\n\n**Say:** hi")).toThrow(/unknown action "teleport"/);
  });

  it("parses point (seconds, one or more named or scoped targets, optional caption) and card; point holds count like pauses", () => {
    const seg = parse("## S01 · X\n- do: point 2 reply\n- do: point 1.5 chat:PROP-1042 proposes REV-101 | memory:Funding plan -- The agent's recommendation\n- do: card Thanks for watching\n\n**Say:** hi\n")[0];
    expect(seg.actions).toEqual([
      { type: "point", arg: "2 reply", seconds: 2, targets: ["reply"] },
      {
        type: "point",
        arg: "1.5 chat:PROP-1042 proposes REV-101 | memory:Funding plan -- The agent's recommendation",
        seconds: 1.5,
        targets: ["chat:PROP-1042 proposes REV-101", "memory:Funding plan"],
        label: "The agent's recommendation",
      },
      { type: "card", arg: "Thanks for watching" },
    ]);
    expect(seg.seconds).toBe(6.5);
  });

  it("rejects a point with no seconds, an unknown target or an unknown scope", () => {
    expect(() => parse("## S01 · X\n- do: point reply\n\n**Say:** hi")).toThrow(/point needs/);
    expect(() => parse("## S01 · X\n- do: point 2 sidebar\n\n**Say:** hi")).toThrow(/point target "sidebar"/);
    expect(() => parse("## S01 · X\n- do: point 2 reply | footer:Hi\n\n**Say:** hi")).toThrow(/point target "footer:Hi"/);
  });

  it("parses spot (targets plus a callout) and slide (a story card); both hold like points", () => {
    const seg = parse(
      "## S01 · X\n- do: slide 6 Small business | Four trucks by Friday | A new contract | Last night = Saves an estimate ; 6:45 AM = Asks the app | One memory\n- do: spot 4 header | memory:Line usage -- The deadline | Trucks held until Friday | Order lapses after ; Then what\n\n**Say:** hi\n",
    )[0];
    expect(seg.actions[0]).toMatchObject({
      type: "slide", seconds: 6, kicker: "Small business", title: "Four trucks by Friday", sub: "A new contract", footer: "One memory",
      steps: [{ when: "Last night", text: "Saves an estimate" }, { when: "6:45 AM", text: "Asks the app" }],
    });
    expect(seg.actions[1]).toMatchObject({
      type: "spot", seconds: 4, targets: ["header", "memory:Line usage"], kicker: "The deadline", headline: "Trucks held until Friday", bullets: ["Order lapses after", "Then what"],
    });
    expect(seg.seconds).toBe(13);
    expect(() => parse("## S01 · X\n- do: spot 4 header\n\n**Say:** hi")).toThrow(/spot needs "-- <kicker> \| <headline>/);
    expect(() => parse("## S01 · X\n- do: spot 4 sidebar -- K | H\n\n**Say:** hi")).toThrow(/spot target "sidebar"/);
    expect(() => parse("## S01 · X\n- do: slide 4 K | T | S | no equals | F\n\n**Say:** hi")).toThrow(/slide step "no equals"/);
    expect(() => parse("## S01 · X\n- do: slide 4 K | T\n\n**Say:** hi")).toThrow(/slide needs/);
  });

  it("times segments from real voice clips, and refuses stale or missing clips", () => {
    const segs = parse(SAMPLE);
    applyVoiceTiming(segs, [{ id: "S01", text: "Hello there.", ms: 9000 }, { id: "S02", text: "Another line.", ms: 1200 }]);
    expect(segs.map((s) => s.seconds)).toEqual([9.5, 3]);
    expect(() => applyVoiceTiming(parse(SAMPLE), [{ id: "S01", text: "Old words.", ms: 1 }])).toThrow(/S01: voice clip is stale/);
    expect(() => applyVoiceTiming(parse(SAMPLE), [{ id: "S01", text: "Hello there.", ms: 1 }])).toThrow(/S02: no voice clip/);
  });

  it("stretches segments whose measured actions ran past their length, and leaves the rest", () => {
    const segs = parse(SAMPLE);
    applyVoiceTiming(segs, [{ id: "S01", text: "Hello there.", ms: 9000 }, { id: "S02", text: "Another line.", ms: 1200 }]);
    applyMeasuredTiming(segs, [{ id: "S01", seconds: 9.5, overrunMs: 0, actionsMs: 12_000 }, { id: "S02", seconds: 3, overrunMs: 0, actionsMs: 1000 }]);
    expect(segs.map((s) => s.seconds)).toEqual([13, 3]);
    // Older takes have no actionsMs: an overrun segment's action time is seconds + overrun; unknown ids are ignored.
    const old = parse(SAMPLE);
    applyMeasuredTiming(old, [{ id: "S01", seconds: 4, overrunMs: 2500 }, { id: "S09", seconds: 1, overrunMs: 9000 }]);
    expect(old[0].seconds).toBe(7.5);
  });

  it("squeezes point holds to fit the voice before stretching a segment", () => {
    const md = "## S01 · X\n- do: send day\n- do: point 5 reply\n- do: point 3 input\n\n**Say:** hi\n";
    const fit = (actionsMs: number, pointMs: number, voiceMs: number) => {
      const segs = parse(md);
      applyVoiceTiming(segs, [{ id: "S01", text: "hi", ms: voiceMs }]);
      applyMeasuredTiming(segs, [{ id: "S01", seconds: 0, overrunMs: 0, actionsMs, pointMs }]);
      return { seconds: segs[0].seconds, holds: segs[0].actions.filter((x) => x.type === "point").map((x) => x.seconds) };
    };
    // 10 s fixed + 8 s of points, 15.5 s of voice: points share the 4 s left (4.5 s budget: 1.5 s floors plus 1.5 s split 3.5:1.5, rounded down).
    expect(fit(18_000, 8_000, 15_000)).toEqual({ seconds: 15.5, holds: [2.5, 1.9] });
    // Plenty of voice: holds untouched, no stretch.
    expect(fit(18_000, 8_000, 30_000)).toEqual({ seconds: 30.5, holds: [5, 3] });
    // Not enough even at the floor: holds at 1.5 s, segment stretched to fixed + holds + margin.
    expect(fit(18_000, 8_000, 5_000)).toEqual({ seconds: 14, holds: [1.5, 1.5] });
  });

  it("rejects a bad tab name", () => {
    expect(() => parse("## S01 · X\n- do: tab lobby\n\n**Say:** hi")).toThrow(/tab lobby/);
  });

  it("writes SRT from actual starts", () => {
    const srt = toSrt(parse(SAMPLE), [0, 29400]) as string;
    expect(srt).toContain("00:00:29,400 --> ");
    expect(srt).toContain("00:00:00,000 --> 00:00:29,400");
  });

  it("converts Eastern wall time in November (UTC-5)", () => {
    expect(zonedWallToUtc("2026-11-10", "09:15", "America/New_York")).toBe("2026-11-10T14:15:00Z");
  });

  it("the sample track parses and every send/confirm key is a PROMPTS key", () => {
    const segs = parse(readFileSync("test/fixtures/talk-track-sample.md", "utf8"));
    expect(segs).toHaveLength(13);
    const keys = segs.flatMap((s) => s.actions).filter((a) => a.type === "send" || a.type === "confirm");
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect(Object.keys(PROMPTS)).toContain(k.arg);
  });

  it("rejects an out-of-range clock and a non-finite pause", () => {
    expect(() => parse("## S01 · X\n- do: clock 24:00\n\n**Say:** hi")).toThrow(/clock needs HH:MM/);
    expect(() => parse("## S01 · X\n- do: clock 09:60\n\n**Say:** hi")).toThrow(/clock needs HH:MM/);
    expect(() => parse("## S01 · X\n- do: clock noon\n\n**Say:** hi")).toThrow(/clock needs HH:MM/);
    expect(() => parse("## S01 · X\n- do: pause Infinity\n\n**Say:** hi")).toThrow(/pause needs seconds/);
    expect(() => parse("## S01 · X\n- do: pause soon\n\n**Say:** hi")).toThrow(/pause needs seconds/);
  });

  it("rolls SRT timestamps over into hours", () => {
    expect(toSrt(parse(SAMPLE), [3_725_004, 3_800_000])).toContain("01:02:05,004 --> ");
  });

  it("reads the PROMPTS keys from content.ts, and the sample track has none missing", () => {
    const keys = promptKeysFromSource(readFileSync("components/guide/content.ts", "utf8")) as string[];
    expect([...keys].sort()).toEqual(Object.keys(PROMPTS).sort());
    expect(missingPromptKeys(parse(readFileSync("test/fixtures/talk-track-sample.md", "utf8")), keys)).toEqual([]);
  });

  it("reports a send or confirm key that is not a PROMPTS key", () => {
    const segs = parse("## S01 · X\n- do: send nope\n- do: confirm nada\n- do: send day\n\n**Say:** hi");
    expect(missingPromptKeys(segs, Object.keys(PROMPTS))).toEqual(["nope", "nada"]);
  });
});
