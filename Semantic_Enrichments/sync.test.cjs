const test = require("node:test");
const assert = require("node:assert/strict");
const { check, validate } = require("./sync.cjs");
const rows = require("./entries.json"),
  row = rows[0];
const saved = {
  scope: "public." + row.object,
  statement: row.statement,
  labels: [row.tag],
  enabled: true,
  critical: false,
  warnings: [],
  lookupSummaries: row.lookup.split("; "),
};
test("manifest has valid scopes and unique text", () => {
  validate(rows);
  for (const change of [
    { object: "*" },
    { statement: " " },
    { statement: "a".repeat(1001) },
    { lookup: "a;" },
  ])
    assert.throws(() => validate([{ ...row, ...change }]));
  assert.throws(() =>
    validate([row, { ...row, statement: row.statement.toUpperCase() }]),
  );
});
test("empty results allow creation and whitespace changes do not duplicate a match", () => {
  assert.equal(check(row, []), false);
  assert.equal(
    check(row, [{ ...saved, statement: " " + row.statement + " " }]),
    true,
  );
});
test("duplicates, wrong scope or unexpected Salesforce settings stop a run", () => {
  assert.throws(() => check(row, [saved, saved]));
  for (const change of [
    { scope: "*" },
    { enabled: false },
    { critical: true },
    { warnings: ["check"] },
    { labels: [] },
    { lookupSummaries: [] },
  ]) {
    assert.throws(() => check(row, [{ ...saved, ...change }]));
  }
});
