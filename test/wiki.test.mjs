import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wikiUrl } from "../src/i18n.js";

test("Wiki guide links switch language without changing topic", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cmcomp-wiki-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync(process.execPath, ["scripts/wiki.mjs", dir]);
  const pages = readdirSync(dir).filter(
    (f) => f.endsWith(".md") && f !== "_Sidebar.md",
  );
  const suffixes = { "zh-CN": "", "zh-TW": "-zh-Hant", ja: "-ja", en: "-en" };
  for (const [lang, suffix] of Object.entries(suffixes)) {
    for (const topic of ["Home", "Apps-Script", "Getting-Started"]) {
      assert.equal(
        wikiUrl(topic, lang),
        "https://github.com/lpp12138/CMComp/wiki/" + topic + suffix,
      );
      assert.ok(pages.includes(topic + suffix + ".md"));
    }
  }
  for (const name of pages) {
    const body = readFileSync(join(dir, name), "utf8");
    const topic = name.replace(/(-en|-ja|-zh-Hant)?\.md$/, "");
    for (const lang of Object.keys(suffixes)) {
      const target = wikiUrl(topic, lang);
      if (!target.endsWith("/" + name.slice(0, -3)))
        assert.ok(body.includes("](" + target + ")"), name + " → " + target);
    }
  }
});
