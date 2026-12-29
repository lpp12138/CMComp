import { matches } from "./catalogEditor.js";
import { parseCard } from "./webcatalog.mjs";

const origin = "https://webcatalog.circle.ms";
const cards = "[data-webcatalog-wcid]";
const menu = ".menu-favorite-card-root:visible";
const timeout = 4000;
const note = (value) => String(value ?? "").replace(/\r\n?/g, "\n");

async function findCard(page, target, viewport) {
  if (URL.parse(page.url())?.origin !== origin) return;
  const candidates = await page.locator(cards).evaluateAll(
    (nodes, visible) =>
      nodes.flatMap((node) => {
        const { width, height, top, bottom, left, right } =
          node.getBoundingClientRect();
        if (
          !width ||
          !height ||
          (visible &&
            (top >= innerHeight ||
              bottom <= 0 ||
              left >= innerWidth ||
              right <= 0))
        )
          return [];
        return [
          {
            webId: node.getAttribute("data-webcatalog-wcid"),
            text: node.innerText,
          },
        ];
      }),
    viewport,
  );
  const found = candidates.map(parseCard).filter((row) => matches(row, target));
  if (found.length > 1)
    throw Error("官网有多个匹配的社团，请从官网目录定位到目标摊位");
  const row = found[0];
  if (!row || !/^\d+$/.test(row.webId)) return;
  return {
    page,
    row,
    card: page.locator('[data-webcatalog-wcid="' + row.webId + '"]'),
  };
}

async function lookup(context, target, signal, work) {
  signal?.throwIfAborted();
  const page = await context.newPage();
  const cancel = () => page.close().catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    const url = new URL("/circle/list", origin);
    url.searchParams.set("keyword", target.name);
    url.searchParams.set("day", String(target.day));
    url.searchParams.set("view", "web");
    url.searchParams.set("sort", "2");
    const response = await page.goto(url.href, {
      waitUntil: "domcontentloaded",
      timeout: 25000,
    });
    if (response?.status() === 429) throw Error("Circle.ms 已限流，请稍后重试");
    if (response && !response.ok())
      throw Error("Circle.ms 返回 HTTP " + response.status());
    await page
      .locator(cards)
      .first()
      .waitFor({ state: "visible", timeout: 9000 })
      .catch(() => {});
    signal?.throwIfAborted();
    const result = await findCard(page, target, false);
    if (!result) throw Error("未在官网确认目标社团，请确认登录状态及摊位信息");
    return await work(result);
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    await cancel();
  }
}

async function openMenu({ card, page }) {
  const panel = page.locator(menu);
  if (!(await panel.isVisible()))
    await card.locator("button.circle-favorite-menu-button").click({ timeout });
  await panel.waitFor({ state: "visible", timeout });
  return panel;
}

async function closeMenu(panel) {
  if (await panel.isVisible()) {
    await panel
      .getByRole("button", { name: "閉じる", exact: true })
      .click({ timeout });
    await panel.waitFor({ state: "hidden", timeout });
  }
}

async function colorOf({ card }) {
  const heart = card.locator("button.menu-favorite");
  const css = await heart.getAttribute("class", { timeout });
  const color = Number(css?.match(/\btext-favorite(\d+)\b/)?.[1] || 0);
  if (color >= 1 && color <= 18) return color;
  if (/\btext-neutralBase\b/.test(css)) return 0;
  throw Error("未识别官网收藏状态，请确认已登录");
}

async function state(target, panel) {
  const color = await colorOf(target);
  const memo = panel.locator("textarea");
  if (color) await memo.waitFor({ state: "visible", timeout });
  return {
    webId: target.row.webId,
    marked: !!color,
    color,
    circleNote: color ? note(await memo.inputValue({ timeout })) : "",
  };
}

async function selectColor(panel, color) {
  const icon = panel.locator(
    ".favorite-color-icon.text-favorite" + color + ":visible",
  );
  if (!(await icon.isVisible())) {
    await panel
      .getByRole("button", { name: "18色", exact: true })
      .click({ timeout });
  }
  await icon.click({ timeout });
}

async function operate(target, patch, signal, memoAfterColor) {
  signal?.throwIfAborted();
  const panel = await openMenu(target);
  try {
    const before = await state(target, panel);
    if (
      patch.inspect ||
      (patch.marked == null && patch.color == null && patch.circleNote == null)
    )
      return { value: before };
    const marked = patch.marked !== false;
    const color = marked ? Number(patch.color ?? (before.color || 1)) : 0;
    const circleNote = marked
      ? note(patch.circleNote ?? before.circleNote)
      : "";
    if (marked && (!Number.isInteger(color) || color < 1 || color > 18))
      throw Error("请选择 1 至 18 的收藏色");
    const expected = { webId: before.webId, marked, color, circleNote };
    if (before.color === color && before.circleNote === circleNote)
      return { value: before };
    if (memoAfterColor !== undefined &&
        (before.color !== color || before.circleNote !== memoAfterColor))
      throw Error("Circle.ms 回读结果与修改不一致，未确认同步");
    signal?.throwIfAborted();
    if (before.color !== color) {
      // The same-color heart toggles the selected favorite. Never click it on
      // a memo-only edit or retry a toggle after an uncertain response.
      const mixed = marked && before.circleNote !== circleNote;
      // Register before clicking, including when the menu updates optimistically.
      // A missing network event still requires a fresh, matching readback.
      const completed = mixed && target.page.waitForEvent("requestfinished", {
        timeout,
        predicate: (req) => {
          const url = new URL(req.url());
          return url.origin === origin && /favou?rite/i.test(url.pathname) &&
            ["fetch", "xhr"].includes(req.resourceType()) &&
            !["GET", "HEAD", "OPTIONS"].includes(req.method());
        },
      }).catch(() => null);
      await selectColor(panel, color || before.color);
      if (mixed) {
        await completed;
        return { value: expected, changed: true, memoAfterColor: before.circleNote };
      }
    }
    if (marked && before.circleNote !== circleNote) {
      signal?.throwIfAborted();
      await openMenu(target);
      const memo = panel.locator("textarea");
      await memo.fill(circleNote, { timeout });
      await memo.blur({ timeout });
      const save = panel.getByRole("button", {
        name: /^(保存|更新|メモを保存)$/,
      });
      if (await save.isVisible()) await save.click({ timeout });
    }
    return { value: expected, changed: true };
  } finally {
    await closeMenu(panel).catch(() => {});
  }
}

export async function editFavorite(context, patch, signal) {
  if (!patch?.name?.trim() || ![1, 2, 3].includes(+patch.day))
    throw Error("需要社团名和参展日期来核对官网收藏");
  let source;
  for (const page of context.pages()) {
    signal?.throwIfAborted();
    if (
      URL.parse(page.url())?.origin !== origin ||
      (await page.locator(menu).isVisible())
    )
      continue;
    source = await findCard(page, patch, true);
    if (source) break;
  }
  const apply = async (target, edit = patch, memoAfterColor) => {
    const result = await operate(target, edit, signal, memoAfterColor);
    if (result.changed) {
      // The current editor saves on change/blur. Keep temporary search pages
      // alive until the browser has sent the edit before verifying in a new tab.
      await target.page
        .waitForLoadState("networkidle", { timeout: 2500 })
        .catch(() => {});
    }
    return result;
  };
  const { value, changed, memoAfterColor } = source
    ? await apply(source)
    : await lookup(context, patch, signal, apply);
  if (!changed) return value;
  const verifyTarget = source?.row ?? { ...patch, webId: value.webId };
  if (memoAfterColor !== undefined)
    await lookup(context, verifyTarget, signal, (target) =>
      apply(target, value, memoAfterColor));
  const verified = await lookup(
    context,
    verifyTarget,
    signal,
    async (target) => (await operate(target, { inspect: true }, signal)).value,
  );
  if (
    verified.marked !== value.marked ||
    verified.color !== value.color ||
    verified.circleNote !== value.circleNote
  ) {
    throw Error("Circle.ms 回读结果与修改不一致，未确认同步");
  }
  return verified;
}
