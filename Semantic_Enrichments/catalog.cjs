const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const rows = require("./entries.json");
require("./sync.cjs").validate(rows);
const file = join(__dirname, "CATALOG.md");
const groups = new Map([
  ["business", "Business rules"],
  ["search", "Search indexes"],
  ["datagraph", "Data graphs"],
  ["insights", "Calculated insights"],
]);
const lines = [
  "# Semantic enrichment catalog",
  "",
  "Generated from [entries.json](entries.json) with `node catalog.cjs`. Edit the manifest and regenerate this file. Row numbers indicate manifest order. Search for a DMO, model API name, index, or customer question.",
  "",
  `${rows.length} statements across ${new Set(rows.map((r) => r.object)).size} DMOs.`,
  "",
];
for (const [key, title] of groups) {
  const matches = rows
    .map((r, i) => ({ ...r, n: i + 1 }))
    .filter((r) => (groups.has(r.tag) ? r.tag : "business") === key);
  lines.push(`## ${title} (${matches.length})`, "");
  for (const r of matches) {
    lines.push(
      `### ${r.n}. ${r.lookup.split(";")[0]}`,
      "",
      `Scope \`${r.object}\` · Tag \`${r.tag}\``,
      "",
      r.statement,
      "",
      `**Lookup phrases** · ${r.lookup
        .split(";")
        .map((s) => s.trim())
        .join(" · ")}`,
      "",
    );
  }
}
const content = lines.join("\n");
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== content)
    throw Error("Catalog is stale. Run node catalog.cjs");
} else writeFileSync(file, content);
