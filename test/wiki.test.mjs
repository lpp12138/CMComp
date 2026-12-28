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
  const suffixes = {
    "zh-CN": "",
    "zh-TW": "-zh-Hant",
    ja: "-ja",
    en: "-en",
    ko: "-ko",
  };
  const topics = readdirSync("docs/wiki")
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -3));
  const sidebar = readFileSync(join(dir, "_Sidebar.md"), "utf8");
  assert.equal(pages.length, topics.length * Object.keys(suffixes).length);
  for (const [lang, suffix] of Object.entries(suffixes)) {
    const readme =
      lang === "en" ? "README.md" : `README.${suffix.slice(1) || lang}.md`;
    const folder = suffix ? suffix.slice(1) + "/" : "";
    assert.ok(
      readFileSync(readme, "utf8").includes(`](docs/wiki/${folder}MCP.md)`),
      readme + " → MCP",
    );
    for (const source of ["Home", "Assistant"]) {
      const page = source + suffix + ".md";
      const link = "](" + wikiUrl("MCP", lang) + ")";
      assert.ok(
        readFileSync(join(dir, page), "utf8").includes(link),
        page + " → MCP",
      );
    }
    for (const topic of topics) {
      assert.equal(
        wikiUrl(topic, lang),
        "https://github.com/lpp12138/CMComp/wiki/" + topic + suffix,
      );
      assert.ok(sidebar.includes("](" + wikiUrl(topic, lang) + ")"));
      assert.ok(pages.includes(topic + suffix + ".md"));
    }
  }
  for (const name of pages) {
    const body = readFileSync(join(dir, name), "utf8");
    const topic = name.replace(/(-en|-ja|-zh-Hant|-ko)?\.md$/, "");
    for (const lang of Object.keys(suffixes)) {
      const target = wikiUrl(topic, lang);
      if (!target.endsWith("/" + name.slice(0, -3)))
        assert.ok(body.includes("](" + target + ")"), name + " → " + target);
    }
  }
});

test("the default guide opens the published home for each app language", () => {
  for (const [lang, home] of Object.entries({
    "zh-CN": "Home",
    "zh-TW": "Home-zh-Hant",
    ja: "Home-ja",
    en: "Home-en",
    ko: "Home-ko",
  })) {
    assert.equal(
      wikiUrl(undefined, lang),
      "https://github.com/lpp12138/CMComp/wiki/" + home,
    );
  }
});
