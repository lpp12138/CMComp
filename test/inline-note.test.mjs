import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "vite";

test("inline note protects remote updates across editing, blur and undo", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  if (!chromium || !existsSync(chromium.executablePath()))
    return t.skip("Install Chromium first");

  const fixture = `
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { flushSync } from "react-dom";
    import { InlineNote } from "/src/Shopping.jsx";
    const root = createRoot(document.getElementById("app"));
    window.writes = [];
    async function save(note) {
      writes.push(note);
      if (window.rejectNext) {
        window.rejectNext = false;
        throw Error("offline");
      }
      if (window.pause) await new Promise(resolve => window.resume = resolve);
      draw(note);
    }
    window.draw = note => flushSync(() => root.render(
      React.createElement(InlineNote, { b: { id: "b", note }, save })
    ));
    draw("original");
    document.querySelector("dialog").showModal();
  `;
  const { output } = await build({
    configFile: false,
    logLevel: "error",
    envFile: false,
    build: { write: false, rolldownOptions: { input: "note-test" } },
    plugins: [
      {
        name: "note-test",
        resolveId: (id) => (id === "note-test" ? id : null),
        load: (id) => (id === "note-test" ? fixture : null),
      },
    ],
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  await page.route("**/*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<dialog><form><div id="app"></div></form></dialog>',
    }),
  );
  await page.goto("http://shopping.invalid/");
  await page.addScriptTag({
    type: "module",
    content: output.find((f) => f.isEntry).code,
  });
  await page.waitForFunction(() => !!window.draw);
  page.setDefaultTimeout(2500);
  const edit = page.locator(".flat");
  const field = page.locator("textarea");
  const undo = page.locator(".inline-note > button:not(.flat)");
  const writes = () => page.evaluate(() => window.writes);

  await edit.click();
  assert.equal(
    await field.evaluate((el) => el === document.activeElement),
    true,
  );
  await page.evaluate(() => draw("remote"));
  await field.blur();
  await edit.waitFor();
  assert.deepEqual(await writes(), []);
  assert.equal(await edit.textContent(), "remote");

  await edit.click();
  await field.fill("one");
  await field.press("Control+Enter");
  await edit.click();
  await field.fill("two");
  await field.blur();
  await page.evaluate(() => (window.pause = true));
  await undo.click();
  assert.equal(await edit.isDisabled(), true);
  await page.evaluate(() => {
    window.pause = false;
    resume();
  });
  await page.waitForFunction(
    () => document.querySelector(".flat")?.textContent === "one",
  );
  assert.deepEqual(await writes(), ["one", "two", "one"]);
  await page.evaluate(() => draw("another"));
  assert.equal(await undo.count(), 0);

  await edit.click();
  await field.fill("local");
  await page.evaluate(() => draw("newer"));
  await field.blur();
  assert.equal(await field.inputValue(), "local");
  assert.match(await page.getByRole("alert").textContent(), /newer/);
  assert.deepEqual(await writes(), ["one", "two", "one"]);
  await field.press("Escape");
  assert.equal(await edit.textContent(), "newer");

  for (const target of ["textarea", "保存", "取消"]) {
    await edit.click();
    await field.fill("draft");
    await page.evaluate((name) => draw("remote " + name), target);
    for (const key of ["Control+Enter", "Meta+Enter"]) {
      await page.keyboard.press(key);
      assert.equal(await page.locator("textarea:focus").count(), 1);
      assert.equal(await field.inputValue(), "draft");
    }
    if (target !== "textarea") {
      await page.keyboard.press("Tab");
      if (target === "取消") await page.keyboard.press("Tab");
      assert.equal(await page.locator("button:focus").textContent(), target);
    }
    await page.keyboard.press("Escape");
    await edit.waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 1);
    assert.equal(await edit.textContent(), "remote " + target);
    assert.deepEqual(await writes(), ["one", "two", "one"]);
  }

  await edit.click();
  await field.fill("merged");
  await page.evaluate(() => draw("last"));
  await page.getByRole("button", { name: "保存" }).click();
  await edit.waitFor();
  assert.deepEqual(await writes(), ["one", "two", "one", "merged"]);

  await edit.click();
  await field.fill("discard");
  await field.press("Escape");
  assert.equal(await edit.textContent(), "merged");
  await edit.click();
  await field.fill("retry");
  await page.evaluate(() => {
    window.rejectNext = true;
  });
  await field.blur();
  await page.getByRole("alert").waitFor();
  assert.equal(await field.inputValue(), "retry");
  await page.getByRole("button", { name: "重试" }).click();
  await edit.waitFor();
  assert.deepEqual(await writes(), [
    "one",
    "two",
    "one",
    "merged",
    "retry",
    "retry",
  ]);
});
