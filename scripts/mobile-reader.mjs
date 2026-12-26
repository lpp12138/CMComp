// Preserve the original page functions across Vite bundling and minification.
// The resulting strings run in the official page's JavaScript context.
import { mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { urlMethods } from "../src/urlMethods.js";
import { readCompanies } from "../agent/companyReader.mjs";
import { matches, editor } from "../agent/catalogEditor.js";
import {
  mapRequest,
  mapTiles,
  parseCard,
  directoryPaint,
  directorySize,
  readCards,
  catalogPanel,
} from "../agent/webcatalog.mjs";

async function read(input) {
  const { action, known, target, patch } = input;
  if (
    ![
      "open",
      "resume",
      "watch",
      "next",
      "search",
      "companies",
      "tiles",
      "mapCuts",
      "refreshFavorites",
      "favorite",
    ].includes(action)
  )
    return { status: "idle" };
  const selector = "[data-webcatalog-wcid]";
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const login = { status: "login" };
  if (location.origin !== "https://webcatalog.circle.ms" || action === "open")
    return login;
  if (action === "companies") return readCompanies({ next: !!input.next });
  const signedOut = () =>
    document.querySelector('input[type=password],a[href*="/account/login" i]');
  if (action === "tiles")
    return (await mapTiles(target)) || { status: "unavailable" };
  // The mobile shell can briefly show the signed-out header before it
  // restores a session. Wait for the actual list or export UI before
  // asking the shared reader to decide whether sign-in is needed.
  if (action === "refreshFavorites") {
    const end = Date.now() + 21000;
    while (Date.now() < end) {
      if (document.querySelector(selector)) break;
      if (document.querySelector("input[type=password]")) return login;
      const controls = document.querySelectorAll('button, a, [role="button"]');
      if (
        Array.from(controls).some(
          (el) =>
            el.getClientRects().length &&
            /^(?:CSV|外部連携|お気に入りデータ|Webカタログで作成したお気に入りを書き出す)/i.test(
              (el.innerText || "").trim(),
            ),
        )
      )
        break;
      await wait(250);
    }
  }
  let panel;
  const paged =
    input.directory === true &&
    ["resume", "watch", "next", "search"].includes(action) &&
    /^\/circle\/list\/?$/i.test(location.pathname);
  const offset =
    paged &&
    location.href === input.directoryUrl &&
    Number.isSafeInteger(input.offset) &&
    input.offset >= 0
      ? input.offset
      : 0;
  if (action === "refreshFavorites" || action === "mapCuts") {
    panel = await catalogPanel({ ...target, action });
    if (target?.profileId) return panel;
    if (!["ready", "partial"].includes(panel.status)) return panel;
  } else {
    if (
      ["watch", "resume"].includes(action) &&
      !/^\/circle\/list\/?$/i.test(location.pathname)
    ) {
      return signedOut() ? login : { status: "redirect" };
    }
    if (["resume", "search", "favorite"].includes(action)) {
      // Background WebKit can finish navigation several seconds before
      // Circle mounts even the shell. A blank document isn't an empty list.
      // A favorite lookup also needs the cards after the header appears.
      const start = Date.now();
      const blank = () => !document.body?.innerText?.trim();
      while (
        !document.querySelector(selector) &&
        !signedOut() &&
        Date.now() - start < 21000 &&
        (action === "favorite" || Date.now() - start < 8000 || blank())
      )
        await wait(90);
      if (!document.querySelector(selector) && !signedOut() && blank())
        return { error: "官网社团列表尚未加载完成，请稍后重试" };
    }
    if (!document.querySelector(selector) && signedOut()) return login;
    if (action === "favorite") {
      const rows = [...document.querySelectorAll(selector)]
        .filter((el) => el.getClientRects().length)
        .map((el) =>
          parseCard({
            webId: el.getAttribute("data-webcatalog-wcid"),
            text: el.innerText,
          }),
        )
        .filter((row) => matches(row, patch));
      if (rows.length > 1)
        return { error: "官网有多个匹配的社团，请从官网目录定位到目标摊位" };
      const id = rows[0]?.webId;
      if (!/^\d+$/.test(id))
        return { error: "未在官网确认目标社团，请确认登录状态及摊位信息" };
      return editor({ id, patch });
    }
    if (paged) {
      if (action === "next" && offset) {
        await readCards({ selector, pageStart: offset, scroll: true });
      }
      await directoryPaint({ selector, offset, size: directorySize });
    } else if (action === "next") {
      readCards({ selector, scroll: true });
      for (const delay of [20, 30, 40, 60, 80, 100, 120]) {
        await wait(delay);
        if (readCards({ selector, probe: true })) break;
      }
    }
  }
  const { targetIds, ...info } = panel || {};
  const frame = readCards({
    selector,
    known,
    limit: paged ? directorySize : (targetIds?.length ?? 60),
    pageStart: paged ? offset : undefined,
    focusId: action === "watch" ? input.focusId : undefined,
    targetIds,
  });
  if (frame.login) return login;
  if (paged && offset && !frame.total && !frame.exhausted)
    return { error: "官网暂未返回下一页，请稍后重试" };
  const rows = frame.cards.map(parseCard).filter(Boolean);
  if (panel) return { ...info, rows };
  return {
    status: frame.total || frame.exhausted ? "ready" : "empty",
    rows,
    url: location.href,
    ...(paged ? { pageSize: directorySize } : {}),
    more: frame.more,
    atStart: frame.atStart,
    visibleIds: frame.visibleIds,
  };
}

export const reader = {
  mapRequest,
  script: [
    "const URL = (" + urlMethods.toString() + ")(globalThis.URL);",
    parseCard,
    directoryPaint,
    "const directorySize = " + directorySize + ";",
    readCards,
    readCompanies,
    mapTiles,
    catalogPanel,
    editor,
    matches,
    read,
  ].join("\n"),
};

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  await mkdir(new URL("../output/", import.meta.url), { recursive: true });
  await writeFile(
    new URL("../output/mobile-reader.js", import.meta.url),
    "export default { mapRequest: " + mapRequest.toString() + " };\n",
  );
  await writeFile(
    new URL("../output/catalog-reader.js", import.meta.url),
    reader.script + "\nreturn JSON.parse(JSON.stringify(await read(input)));",
  );
}
