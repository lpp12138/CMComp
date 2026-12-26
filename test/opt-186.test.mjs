import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("booth search commits IME drafts once and keeps candidate Enter separate", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Playwright Chromium first");
  const entry = "search186.jsx";
  const result = await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry, formats: ["es"] } },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [{
      name: "search186",
      resolveId(id) { if (id.endsWith(entry)) return entry; },
      load(id) {
        if (id !== entry) return;
        return `
          import React from "react";
          import { createRoot } from "react-dom/client";
          import { BoothSearchInput } from "/src/BoothSearchInput.jsx";
          window.queries = [];
          window.opens = [];
          function Search() {
            const [query, search] = React.useState("A");
            React.useLayoutEffect(() => { window.queries.push(query); }, [query]);
            return <BoothSearchInput query={query} search={search} onEnter={() => window.opens.push(query)} />;
          }
          createRoot(document.querySelector("main")).render(<Search />);
        `;
      },
    }],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.setContent("<main></main>");
  const { output } = Array.isArray(result) ? result[0] : result;
  await page.addScriptTag({ type: "module", content: output.find(f => f.type === "chunk").code });
  const input = page.locator("input");
  await input.focus();
  const queries = ["A"], opens = [];
  for (const [draft, word] of [["pin", "品"], ["とうきょう", "東京"]]) {
    await input.dispatchEvent("compositionstart");
    await input.fill(draft);
    assert.equal(await input.inputValue(), draft);
    await input.press("Enter");
    await input.fill(word);
    assert.deepEqual(await page.evaluate(() => window.queries), queries);
    await input.dispatchEvent("compositionend", { data: word });
    await input.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
    assert.deepEqual(await page.evaluate(() => window.opens), opens);
    queries.push(word);
    assert.deepEqual(await page.evaluate(() => window.queries), queries);
    await input.press("Enter");
    opens.push(word);
    assert.deepEqual(await page.evaluate(() => window.opens), opens);
  }
  await input.fill("");
  await input.fill("B");
  assert.deepEqual(await page.evaluate(() => window.queries), [...queries, "", "B"]);
});
