import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";

// No Google account, local database or real network traffic is involved.
test("Google 表格只使用本机 ID，忽略服务端与静态构建的旧配置", async (t) => {
  const { chromium } = await import("playwright-core").catch(() => ({}));
  let browser;
  if (chromium)
    for (const channel of [undefined, "chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, headless: true });
        break;
      } catch {}
    }
  if (!browser) return t.skip("Chrome / Chromium unavailable");
  t.after(() => browser.close());

  const { output } = await build({
    logLevel: "error",
    envFile: false,
    define: {
      "import.meta.env.VITE_GOOGLE_CLIENT_ID":
        '"site.apps.googleusercontent.com"',
    },
    build: { write: false },
  });
  const origin = "http://127.0.0.1:4317";
  const sheet = "https://docs.google.com/spreadsheets/d/demo/edit#gid=55";
  const template =
    "https://docs.google.com/spreadsheets/d/fixture-team-template-012345678901234567890123456/copy";
  const client = "test-only.apps.googleusercontent.com";
  const app = new Map(output.map((file) => ["/" + file.fileName, file]));
  const button = (p, name) =>
    p.getByRole("button", { name, exact: true }).first();
  async function open(p) {
    await button(p, "我的队伍").click();
    await button(p, "Google 表格").click();
    await button(p, "自用 OAuth").click();
  }

  for (const mode of ["local", "saved", "gas", "invite"]) {
    const page = await browser.newPage({
      serviceWorkers: "block",
      locale: "zh-CN",
    });
    page.setDefaultTimeout(5000);
    const gas = "https://script.google.com/macros/s/fixture/exec";
    const calls = [];
    const slowPull = Promise.withResolvers();
    const sheets = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === origin) {
        if (url.pathname === "/api/config")
          return route.fulfill({
            json: {
              teamServer: null,
              ...(mode === "gas" ? { googleTemplateUrl: template } : {}),
              googleClientId: "obsolete.apps.googleusercontent.com",
            },
          });
        if (url.pathname.startsWith("/api/"))
          return route.fulfill({ json: {} });
        const file = app.get(
          url.pathname === "/" ? "/index.html" : url.pathname,
        );
        if (!file) return route.fulfill({ status: 404 });
        const type = file.fileName.split(".").pop();
        return route.fulfill({
          body: file.code || file.source,
          contentType: type === "js" ? "text/javascript" : "text/" + type,
        });
      }
      if (url.href === gas) {
        const payload = JSON.parse(req.postData());
        calls.push(payload);
        if (payload.action === "read") await slowPull.promise;
        return route.fulfill({
          json: {
            ok: true,
            title: "Demo",
            id: "fake",
            members: [{ login: payload.login, sha: "v1", rows: [] }],
          },
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      if (url.origin === "https://accounts.google.com") {
        return route.fulfill({
          contentType: "text/javascript",
          body: `
          window.authorizations = [];
          window.google = {accounts:{oauth2:{initTokenClient(opts){
            return {requestAccessToken(){
              window.authorizations.push([opts.client_id,opts.scope]);
              opts.callback({access_token:"test-access"});
            }};
          }}}};
        `,
        });
      }
      if (url.origin !== "https://sheets.googleapis.com") return route.abort();
      if (url.pathname.endsWith(":batchUpdate")) {
        for (const item of req.postDataJSON().requests) {
          if (item.addSheet)
            sheets.push({ ...item.addSheet, developerMetadata: [] });
          const tag = item.createDeveloperMetadata?.developerMetadata;
          if (tag)
            sheets
              .find((s) => s.properties.sheetId === tag.location.sheetId)
              .developerMetadata.push(tag);
        }
        return route.fulfill({ json: {} });
      }
      if (url.pathname.endsWith(":batchGet"))
        return route.fulfill({ json: { valueRanges: [{ values: [] }] } });
      return route.fulfill({
        json: { sheets, properties: { title: "Test", locale: "zh_CN" } },
      });
    });
    if (mode === "saved")
      await page.addInitScript((id) => {
        localStorage["cmcomp.client"] = id;
      }, client);
    if (mode === "gas" || mode === "invite") {
      const invite =
        origin + "/?event=C110#" + new URLSearchParams({ gas, key: "demo" });
      await page.goto(mode === "gas" ? origin : invite);
      if (mode === "gas") {
        await button(page, "我的队伍").click();
        await button(page, "Google 表格").click();
        await page.locator("input[name=gas]").fill(gas + "#key=demo");
      } else {
        await page.locator("input[name=gas]").waitFor();
        assert.ok(!page.url().includes("demo"));
      }
      const setup = page.getByText("队长首次设置", { exact: true });
      await setup.click();
      const guide = page.getByRole("link", { name: "队长图文教程" });
      assert.ok(await guide.isVisible());
      assert.equal(
        await guide.getAttribute("href"),
        "https://github.com/lpp12138/CMComp/wiki/Apps-Script",
      );
      assert.equal(await guide.getAttribute("target"), "_blank");
      const templateLink = page.getByRole("link", {
        name: "复制 Google 表格模板",
      });
      const copyScript = button(page, "复制部署脚本");
      if (mode === "gas") {
        assert.equal(await templateLink.getAttribute("href"), template);
        assert.equal(await templateLink.getAttribute("target"), "_blank");
        assert.equal(await copyScript.isVisible(), false);
        await page
          .getByText("无法复制模板？手动安装脚本", { exact: true })
          .click();
      } else {
        assert.equal(await templateLink.count(), 0);
      }
      await copyScript.waitFor();
      assert.equal(
        await page
          .getByRole("link", { name: "新建 Google 表格" })
          .getAttribute("href"),
        "https://sheets.new/",
      );
      await setup.click();
      await page.locator("input[name=member]").fill("小林");
      await button(page, "添加").click();
      await button(page, "复制队伍邀请链接").waitFor();
      assert.deepEqual(calls, [
        {
          action: "join",
          login: "小林",
          event: mode === "gas" ? "C109" : "C110",
          key: "demo",
        },
      ]);
      assert.equal(await page.evaluate(() => !!window.authorizations), false);
      // The invite button mounts before the join operation leaves its busy state.
      await page
        .locator(".team-link-info")
        .filter({ hasText: /已链接.*Demo/s })
        .waitFor();
      if (mode === "gas") {
        await button(page, "拉取全队表格").click();
        await page
          .getByText("表格正在后台同步，可关闭此窗口继续操作。")
          .waitFor();
        assert.ok(await button(page, "拉取全队表格").isDisabled());
        await button(page, "关闭").click();
        await button(page, "Circle.ms").click();
        await page
          .getByRole("heading", { name: "Circle.ms", exact: true })
          .waitFor();
        slowPull.resolve();
        await page.getByText("已拉取 1 份表格").waitFor();
        assert.ok(
          await page
            .getByRole("heading", { name: "Circle.ms", exact: true })
            .isVisible(),
        );
        assert.equal(calls.filter((c) => c.action === "read").length, 1);
      }
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    await page.goto(origin);
    await open(page);
    if (mode === "local") {
      assert.equal(await page.evaluate(() => !!window.authorizations), false);
      await page.locator("[name=sheet]").fill(sheet);
      await button(page, "配置自己的 OAuth").click();
      const oauth = page.locator(".oauth-settings[open]");
      await oauth.locator("code").waitFor();
      assert.equal(await oauth.locator("code").textContent(), origin);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 840 });
        await page.evaluate(() =>
          document.documentElement.style.setProperty("--type-scale", "1.4"),
        );
        const [hint, address] = await Promise.all([
          oauth.locator("small").first().boundingBox(),
          oauth.locator("code").boundingBox(),
        ]);
        assert.ok(
          address.y >= hint.y + hint.height + 6,
          "origin clears instructions",
        );
        assert.ok(address.x >= 0 && address.x + address.width <= width);
        assert.ok(
          await oauth.evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
      }
      await oauth.getByText(/无需填写重定向 URI/).waitFor();
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async () => {
              throw Error("denied");
            },
          },
        });
      });
      await button(page, "复制 JavaScript 来源").click();
      await oauth.getByText("请选中上方地址手动复制").waitFor();
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text) => (window.copied = text);
      });
      await button(page, "复制 JavaScript 来源").click();
      await oauth.getByText("已复制").waitFor();
      assert.equal(await page.evaluate(() => window.copied), origin);
      const input = page.getByLabel("Google OAuth 客户端 ID");
      await input.fill("invalid");
      await button(page, "保存到本机").click();
      await oauth.getByText(/Web 客户端 ID/).waitFor();
      await input.fill(client);
      await oauth.getByText(/请单独点击/).waitFor();
      await page.evaluate(() => {
        window.realLocalStorage = localStorage;
        Object.defineProperty(window, "localStorage", {
          configurable: true,
          value: new Proxy(
            {},
            {
              set() {
                throw Error("full");
              },
            },
          ),
        });
      });
      await button(page, "保存到本机").click();
      await oauth.getByText(/客户端 ID 未保存/).waitFor();
      await page.evaluate(() => {
        Object.defineProperty(window, "localStorage", {
          configurable: true,
          value: window.realLocalStorage,
        });
      });
      await button(page, "保存到本机").click();
      await oauth.getByText(/已保存在本机/).waitFor();
      await button(page, "清空客户端 ID").click();
      assert.equal(
        await page.evaluate(() => localStorage["cmcomp.client"]),
        client,
      );
      await button(page, "保存到本机").click();
      await oauth.getByText("已清除本机客户端 ID。").waitFor();
      assert.equal(
        await page.evaluate(() => localStorage["cmcomp.client"]),
        undefined,
      );
      await input.fill(client);
      await button(page, "保存到本机").click();
      await page.reload();
      await open(page);
      assert.equal(await page.locator("[name=sheet]").inputValue(), sheet);
    }
    await page.locator("[name=member]").fill("小林");
    await page.locator("[name=sheet]").fill(sheet);
    assert.equal(
      await page
        .getByRole("link", { name: "在 Google 表格中打开" })
        .getAttribute("href"),
      sheet,
    );
    assert.equal(
      await page.locator("dialog input:not([type=checkbox])").count(),
      2,
    );
    let activeClient = client;
    if (mode === "saved") {
      assert.equal(await page.locator("dialog .oauth-settings").count(), 0);
      await button(page, "配置自己的 OAuth").click();
      const settings = page.locator("#panel-connections .oauth-settings");
      const input = settings.getByLabel("Google OAuth 客户端 ID");
      await settings.locator("input:focus").waitFor();
      assert.equal(await input.inputValue(), client);
      activeClient = "changed.apps.googleusercontent.com";
      await input.fill(activeClient);
      await settings.locator("summary").click();
      // Re-entering from the settings page keeps the unsaved client draft.
      await open(page);
      await button(page, "配置自己的 OAuth").click();
      await settings.locator("input:focus").waitFor();
      assert.equal(await input.inputValue(), activeClient);
      assert.equal(
        await page.evaluate(() => sessionStorage["cmcomp.googleSetup"]),
        undefined,
      );
      await button(settings, "保存到本机").click();
      await open(page);
      assert.equal(await page.locator("[name=member]").inputValue(), "小林");
      assert.equal(await page.locator("[name=sheet]").inputValue(), sheet);
    }
    await button(page, "添加").click();
    await button(page, "初始化表格").waitFor();
    assert.equal(sheets.length, 0);
    assert.match(
      await page.locator(".sheet-setup").innerText(),
      /本届队伍格式/,
    );
    await button(page.locator("dialog"), "重新检查").click();
    await button(page, "初始化表格").click();
    await button(page, "查看合并地图").waitFor();
    assert.deepEqual(await page.evaluate(() => window.authorizations), [
      [activeClient, "https://www.googleapis.com/auth/spreadsheets"],
    ]);
    // The controls are usable while the first background sync is still running.
    await page
      .locator(".team-link-info")
      .filter({ hasText: /已链接.*Google 表格.*Test/s })
      .waitFor();
    assert.equal(
      await page.locator(".bar .team-link-badge[data-live=true]").count(),
      1,
    );
    assert.ok(sheets.some((s) => s.properties.title === "CM·小林"));
    assert.ok(sheets.some((s) => s.properties.title === "CMComp 总表"));
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("Google setup guide matches each translated Apps Script menu after JSX transforms", async () => {
  const { readFileSync } = await import("node:fs");
  const { formatUI } = await import("../scripts/ui-language.mjs");
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const { code } = formatUI(read("../src/GasTeam.jsx"), "GasTeam.jsx");
  const messages = JSON.parse(read("../src/messages.json"));
  const key = Object.keys(messages).find((text) =>
    text.startsWith("复制正式网址"),
  );
  assert.ok(code.includes("__ui(" + JSON.stringify(key) + ")"));
  const script = read("../google-apps-script/Code.gs");
  for (const line of [key, ...messages[key]]) {
    const label = line.match(/CMComp → (.*?)(?:」| and enter)/)[1];
    assert.ok(script.includes(JSON.stringify(label)), label);
  }
});
