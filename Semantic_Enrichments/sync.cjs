const { execFileSync } = require("node:child_process");
const rows = require("./entries.json");
const assert = require("node:assert/strict");
const org = "jdo-gj9q5q";
const host = "storm-16a17dc388fbe6.demo";
const pathname = "/lightning/n/standard-SemanticContext";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const norm = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
function validate(entries) {
  const statements = new Set();
  for (const r of entries) {
    assert(/^[a-zA-Z0-9_]+__dlm$/.test(r.object));
    assert(r.statement.trim() && r.statement.length <= 1000 && r.tag.trim());
    assert(r.lookup.split(";").every((x) => x.trim()));
    assert(!statements.has(norm(r.statement)), "Duplicate statement");
    statements.add(norm(r.statement));
  }
}
function check(row, list) {
  const matches = list.filter((x) => norm(x.statement) === norm(row.statement));
  if (!matches.length) return false;
  assert.equal(matches.length, 1, "Duplicate in org");
  const x = matches[0];
  assert.equal(x.scope, "public." + row.object);
  assert(
    x.enabled &&
      !x.critical &&
      !x.warnings?.length &&
      x.labels.includes(row.tag),
    "Unexpected status or tag for " + row.object,
  );
  assert.deepEqual(
    x.lookupSummaries,
    row.lookup.split(";").map((t) => t.trim()),
  );
  return true;
}
async function login() {
  for (let i = 0; i < 4; i++) {
    let url;
    try {
      url = JSON.parse(
        execFileSync(
          "sf",
          [
            "org",
            "open",
            "--url-only",
            "--path",
            pathname,
            "-o",
            org,
            "--json",
          ],
          { stdio: ["ignore", "pipe", "pipe"], timeout: 60000 },
        ),
      ).result.url;
    } catch {
      await sleep(2500);
      continue;
    }
    assert.equal(new URL(url).origin, "https://" + host + ".my.salesforce.com");
    return url;
  }
  throw Error("Could not open the Salesforce CLI session");
}
async function sync() {
  validate(rows);
  const mode = process.argv[2] || "--verify";
  assert(["--apply", "--verify", "--check"].includes(mode));
  if (mode === "--check") return console.log(rows.length, "entries checked");
  const url = await login();
  const { chromium } = require("playwright");
  const b = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  );
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(90000);
    const dialog = p.getByRole("dialog").last();
    const newBtn = p.getByRole("button", { name: "New", exact: true }).first();
    // Read only the statement list returned by Lightning. All writes use the visible form.
    async function readAfter(action) {
      const response = p.waitForResponse(
        (r) =>
          r.url().startsWith("https://" + host + ".lightning.force.com/") &&
          r.request().postData()?.includes("getSemanticStatements"),
        { timeout: 120000 },
      );
      const [res] = await Promise.all([response, action()]);
      for (const a of (await res.json()).actions) {
        if (
          typeof a.returnValue !== "string" ||
          !a.returnValue.includes('"semanticContext"')
        )
          continue;
        const { semanticContext: list, availableStatements } = JSON.parse(
          a.returnValue,
        );
        assert.equal(
          list.length,
          Number(availableStatements),
          "Incomplete list. Check pagination before adding entries.",
        );
        return list;
      }
      throw Error("Statement list unavailable");
    }
    let list = await readAfter(() =>
      p.goto(url, { waitUntil: "domcontentloaded" }),
    );
    if (process.env.BASELINE_FILE) {
      const baseline = JSON.parse(
        require("node:fs").readFileSync(process.env.BASELINE_FILE, "utf8"),
      );
      for (const original of baseline.semanticContext) {
        const current = list.find(
          (x) =>
            x.scope === original.scope &&
            x.statement === original.statement &&
            x.id === original.id,
        );
        assert.deepEqual(
          current,
          original,
          "Original statement missing or changed",
        );
      }
      console.log(
        baseline.semanticContext.length,
        "baseline statements unchanged",
      );
    }
    const missing = rows.filter((r) => !check(r, list));
    console.log(list.length, "org statements,", missing.length, "missing");
    if (mode !== "--apply") {
      if (missing.length) process.exitCode = 2;
      return;
    }
    for (const row of missing) {
      if (check(row, list)) continue;
      await newBtn.click();
      const box = dialog.getByRole("combobox", { name: "Object", exact: true });
      await box.click();
      await dialog.getByRole("option").nth(1).waitFor();
      await box.pressSequentially(
        row.object.replace(/^ssot__/, "").replace(/__dlm$/, ""),
        { delay: 50 },
      );
      const option = dialog
        .getByRole("option")
        .filter({ hasText: new RegExp(row.object + " *[(]DMO[)]") });
      await option.click();
      await dialog
        .getByPlaceholder("Describe your semantic statement")
        .fill(row.statement);
      const tags = dialog.getByPlaceholder("Enter one or more tags");
      await tags.fill(row.tag);
      await tags.press("Enter");
      const lookup = dialog.getByPlaceholder("<Summary1>; <Summary2>");
      await lookup.fill(row.lookup);
      await lookup.blur();
      assert(
        !(await dialog
          .getByRole("checkbox", { name: "Critical", exact: true })
          .isChecked()),
      );
      list = await readAfter(() =>
        dialog.getByRole("button", { name: "Create", exact: true }).click(),
      );
      assert(
        check(row, list),
        "Save unverified. Re-read the org before retrying.",
      );
      console.log("Verified", row.object);
    }
    assert(rows.every((r) => check(r, list)));
  } finally {
    await b.close();
  }
}
module.exports = { check, validate };
if (require.main === module)
  sync().catch((e) => {
    console.error(e.message.split("\n")[0].replace(/https?:\S+/g, "[URL]"));
    process.exitCode = 1;
  });
