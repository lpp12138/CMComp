export function matches(row, target) {
  if (!row) return false;
  if (target.webId) return row.webId === String(target.webId);
  const normalize = (value) =>
    String(value ?? "")
      .normalize("NFKC")
      .replace(/[\s「」『』‐ー–—−·-]/gu, "");
  // Long vowels are part of a Japanese name. Only strip them as separators
  // in a desk code; a fallback name match can authorize a favorite edit.
  const name = (v) =>
    String(v ?? "")
      .normalize("NFKC")
      .replace(/[\s「」『』]/gu, "");
  if (
    row.day !== +target.day ||
    !name(target.name) ||
    name(row.name) !== name(target.name)
  )
    return false;
  const m = normalize(target.space).match(
    /([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})([aAbB]{0,2})$/u,
  );
  if (!m) return false;
  const base = m[1] + m[2].padStart(2, "0"),
    side = m[3].toLowerCase();
  return (
    row.space === base + side ||
    (!side && [base + "a", base + "ab"].includes(row.space))
  );
}

// Run on a dedicated search page in the app or extension. Never type in
// or close a user's active editor. Every change gets a fresh verification.
export async function editor({ id, patch }) {
  if (location.origin !== "https://webcatalog.circle.ms")
    return { error: "请在 Circle.ms 标签页完成登录" };
  const visible = (selector, root = document) =>
    [...root.querySelectorAll(selector)].find(
      (node) => node.getClientRects().length,
    );
  const button = (root, pattern) =>
    [...root.querySelectorAll("button")].find(
      (node) =>
        node.getClientRects().length &&
        pattern.test(
          // Background WKWebViews can return empty innerText for rendered buttons.
          (
            node.getAttribute("aria-label") ||
            node.innerText?.trim() ||
            node.textContent ||
            ""
          ).trim(),
        ),
    );
  const until = async (fn) => {
    const end = Date.now() + 4000;
    while (Date.now() < end) {
      const el = fn();
      if (el) return el;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw Error("官网未响应，请核对收藏状态");
  };
  const card = () =>
    visible('[data-webcatalog-wcid="' + CSS.escape(String(id)) + '"]');
  const panel = () => visible(".menu-favorite-card-root");
  const open = async () => {
    if (!panel())
      (
        await until(() =>
          card()?.querySelector("button.circle-favorite-menu-button"),
        )
      ).click();
    return until(panel);
  };
  const current = () => {
    const cls = card()?.querySelector("button.menu-favorite")?.className || "";
    if (/\btext-neutralBase\b/.test(cls)) return 0;
    const color = Number(cls.match(/\btext-favorite(\d+)\b/)?.[1]);
    if (color >= 1 && color <= 18) return color;
    throw Error("未识别官网收藏状态，请确认已登录");
  };
  if (panel()) return { error: "请先关闭官网收藏面板" };
  try {
    let p = await open();
    const previous = current();
    const note = previous
      ? (await until(() => visible("textarea", p))).value.replace(
          /\r\n?/g,
          "\n",
        )
      : "";
    const inspect =
      patch.inspect ||
      [patch.marked, patch.color, patch.circleNote].every((v) => v == null);
    const color = inspect
      ? previous
      : patch.marked === false
        ? 0
        : Number(patch.color ?? (previous || 1));
    if (
      !inspect &&
      patch.marked !== false &&
      (!Number.isInteger(color) || color < 1 || color > 18)
    )
      throw Error("请选择 1 至 18 的收藏色");
    const circleNote = inspect
      ? note
      : color
        ? String(patch.circleNote ?? note).replace(/\r\n?/g, "\n")
        : "";
    const value = { webId: id, marked: !!color, color, circleNote };
    if (previous === color && circleNote === note) return { value };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 600));
    if (previous !== color) {
      const icon = () =>
        visible(".favorite-color-icon.text-favorite" + (color || previous), p);
      if (!icon()) (await until(() => button(p, /^18色$/))).click();
      (await until(icon)).click();
      await until(() => current() === color);
    }
    if (color && note !== circleNote) {
      // An optimistic heart can change before the color response redraws
      // the memo. Give that edit its own settling interval before typing.
      if (previous !== color) {
        await settle();
        if (current() !== color)
          throw Error("Circle.ms 回读的收藏色不一致，未确认同步");
      }
      p = await open();
      const memo = await until(() => visible("textarea", p));
      memo.focus();
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(memo, circleNote);
      memo.dispatchEvent(new Event("input", { bubbles: true }));
      memo.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      memo.blur();
      button(p, /^(保存|更新|メモを保存)$/)?.click();
    }
    if (panel()) button(panel(), /^閉じる$/)?.click();
    // Allow debounced blur handlers to dispatch before closing the tab.
    await settle();
    return { value, changed: true };
  } catch (error) {
    return { error: error.message };
  } finally {
    const remaining = panel();
    if (remaining) button(remaining, /^閉じる$/)?.click();
  }
}
