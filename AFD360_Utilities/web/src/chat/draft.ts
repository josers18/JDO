import type { AppEvent, Part, Tool } from "../../../shared/types";

// The agent's reply while it streams: progress lines plus text, tool and widget segments by index.
export interface Draft {
  progress: string[];
  segments: Record<number, { kind: "text"; text: string } | { kind: "tools"; tools: Tool[] } | { kind: "part"; part: Part }>;
}

export function draftParts(d: Draft): Part[] {
  const parts: Part[] = d.progress.map((text) => ({ kind: "progress", text }));
  for (const key of Object.keys(d.segments).map(Number).sort((a, b) => a - b)) {
    const s = d.segments[key];
    parts.push(s.kind === "text" ? { kind: "text", markdown: s.text } : s.kind === "tools" ? { kind: "tools", tools: s.tools } : s.part);
  }
  return parts;
}

export function applyEvent(d: Draft, e: AppEvent): Draft {
  if (e.type === "progress") return { ...d, progress: [...d.progress, e.text] };
  if (e.type === "text-delta") {
    const cur = d.segments[e.segment];
    const text = (cur?.kind === "text" ? cur.text : "") + e.text;
    return { ...d, segments: { ...d.segments, [e.segment]: { kind: "text", text } } };
  }
  if (e.type === "tool") {
    const cur = d.segments[e.segment];
    const tools = cur?.kind === "tools" ? cur.tools.filter((t) => t.id !== e.tool.id) : [];
    return { ...d, segments: { ...d.segments, [e.segment]: { kind: "tools", tools: [...tools, e.tool] } } };
  }
  if (e.type === "part") return { ...d, segments: { ...d.segments, [e.segment]: { kind: "part", part: e.part } } };
  return d;
}
