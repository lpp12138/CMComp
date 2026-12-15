// Run only on the Windows CI worker, against the installed executable.
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const processUnderTest = spawn(process.argv[2], [], {
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      "--remote-debugging-port=9332 --host-resolver-rules=MAP *.circle.ms ~NOTFOUND",
  },
});
let browser;
try {
  const endpoint = "http://127.0.0.1:9332";
  for (let i = 0; i < 100; i++) {
    assert.equal(
      processUnderTest.exitCode,
      null,
      "CMComp exited before rendering",
    );
    const targets = await fetch(endpoint + "/json/list")
      .then((r) => r.json())
      .catch(() => []);
    if (targets.some((t) => t.url.startsWith("https://cmcomp.local/"))) break;
    await wait(400);
  }
  browser = await chromium.connectOverCDP(endpoint, {
    noDefaults: true,
    timeout: 12000,
  });
  const context = browser.contexts()[0];
  const page = context
    .pages()
    .find((p) => p.url().startsWith("https://cmcomp.local/"));
  assert.ok(page, "Embedded interface failed to load");
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => console.error(error.message));
  await page
    .getByRole("button", { name: "Circle.ms", exact: true })
    .first()
    .click();
  await page.locator("dialog[open]").waitFor();
  const result = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        const timer = setTimeout(() => reject(Error("Bridge timeout")), 5000);
        chrome.webview.addEventListener("message", ({ data }) => {
          if (data.id === id) {
            clearTimeout(timer);
            resolve(data.result?.status);
          }
        });
        chrome.webview.postMessage({
          id,
          slot: "list",
          show: false,
          script: "return {}",
        });
      }),
  );
  assert.equal(result, "idle");
  console.log(
    "CMComp rendered the Circle panel and the native bridge replied.",
  );
} finally {
  if (browser) await browser.close();
  if (processUnderTest.exitCode === null) processUnderTest.kill();
}
