import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../web/src/agentMemory/messenger.css", import.meta.url), "utf8");
const look = css.slice(css.indexOf(".memory-look"));

describe("messenger look", () => {
  // The tab stays light under dark themes, so a dark theme's light error red would fail contrast on it.
  it("redeclares the error colour for its light surface", () => {
    expect(look).toMatch(/--err:\s*#b23a33;/i);
    expect(look).toMatch(/--color-err:\s*var\(--err\);/);
  });
});
