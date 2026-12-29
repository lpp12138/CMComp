import { catalogSearchUrl } from "../src/directoryUrl.js";
import { stat, mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { readCompanies } from "./companyReader.mjs";

const origin = "https://webcatalog.circle.ms";
const selector = "[data-webcatalog-wcid]";
const limit = 60;
// Circle's Web Catalog view appends up to 100 directory entries per search.
// The DOM already contains the names before lazy images enter the viewport.
export const directorySize = 100;

import { mapRequest } from "../src/catalogRequest.js";
export { mapRequest };

// Executed on WebCatalog (also serialized for the extension). The map uses
// a printed catalog index and a separate WCID -> grid rectangle index.
// Keep the joined index only for the lifetime of the warm map page.
export async function mapTiles({
  day,
  spaces,
  tileSpaces = spaces,
  visibleCuts,
}) {
  if (
    location.origin !== "https://webcatalog.circle.ms" ||
    document.querySelector(
      'input[type=password],a[href*="auth2.circle.ms/Account/Login"]',
    )
  )
    return null;
  const request = (req) =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  async function latest(name, store) {
    const open = indexedDB.open(name);
    open.onupgradeneeded = () => open.transaction.abort();
    const db = await request(open);
    try {
      const cursor = await request(
        db.transaction(store).objectStore(store).openCursor(null, "prev"),
      );
      return cursor?.value;
    } finally {
      db.close();
    }
  }
  async function loadIndex() {
    const [catalog, map] = await Promise.all([
      latest("EventBaseDatabase240", "eventBase"),
      latest("MapBaseDatabase240", "mapBase"),
    ]);
    const desks = new Map();
    const geo = new Map();
    for (const { area, geoDataByWcid } of map.comikeMapGeoDataList) {
      for (const cell of geoDataByWcid.values())
        geo.set(String(cell.wcid), { area: area.area, cut: cell.cut });
    }
    for (const c of catalog.eventBase.circleJyunbikais) {
      if (!c.isMain) continue;
      const desk = c.block.normalize("NFKC") + c.space.slice(0, 2);
      const key = c.day + "/" + desk;
      const parts = c.circleImages.map((img) => geo.get(String(img.wcid)));
      if (!desks.has(key)) desks.set(key, []);
      desks.get(key).push({
        webId: String(c.wcid),
        name: c.name,
        genre: c.genre,
        space: desk + (c.is2SP ? "ab" : c.space.slice(2)),
        parts,
      });
    }
    return {
      desks,
      lang: map.acceptLanguage,
      version: map.lastModified,
      expires: Date.now() + 60000,
    };
  }
  const tiles = new Map();
  const controller = new AbortController();
  let limited = false;
  let retryAfter;
  const waiting = [];
  let active = 0;
  async function tile(path) {
    // Sparse search results can span dozens of unrelated map tiles.
    // Keep their fetches and decodes bounded even on HTTP/2 connections.
    if (visibleCuts && active >= 6)
      await new Promise((resolve) => waiting.push(resolve));
    else active++;
    try {
      if (controller.signal.aborted) throw Error("tile");
      const response = await fetch(path, { signal: controller.signal });
      if (response.status === 429) {
        limited = true;
        retryAfter ??= response.headers?.get?.("retry-after");
        controller.abort();
      }
      if (!response.ok) throw Error("tile");
      return await createImageBitmap(await response.blob());
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }
  try {
    let index = globalThis.cmcompMapIndex;
    if (!index || index.expires < Date.now())
      index = globalThis.cmcompMapIndex = await loadIndex();
    const { desks, lang, version } = index;
    // At the site's maximum zoom each half is 56 x 80 pixels. Composite
    // the intersections when a cut straddles one or two tile seams.
    async function crop({ area, cut: [l, t, r, b] }) {
      const left = l * 56,
        top = t * 80,
        right = r * 56,
        bottom = b * 80;
      const canvas = document.createElement("canvas");
      canvas.width = right - left;
      canvas.height = bottom - top;
      const ctx = canvas.getContext("2d");
      const pieces = [];
      for (let x = Math.floor(left / 256); x * 256 < right; x++)
        for (let y = Math.floor(top / 256); y * 256 < bottom; y++) {
          const path = `/MapTiles/tile256/${lang}/160/Day${day}-${area}_w/${x}-${y}.png?t=${version}`;
          if (!tiles.has(path)) tiles.set(path, tile(path));
          pieces.push(
            tiles
              .get(path)
              .then((img) => ctx.drawImage(img, x * 256 - left, y * 256 - top)),
          );
        }
      await Promise.all(pieces);
      return canvas.toDataURL("image/png");
    }
    const wanted = tileSpaces.flatMap(
      (code) => desks.get(day + "/" + code) || [],
    );
    // Publish completed previews promptly. Explicit map reads and retries
    // retain the full window for a slow connection.
    const timeout = setTimeout(
      () => controller.abort(),
      visibleCuts ? 2500 : 5000,
    );
    try {
      const rows = (
        await Promise.all(
          wanted.map(async ({ parts, ...row }) => {
            if (
              parts.length !== (row.space.endsWith("ab") ? 2 : 1) ||
              parts.some((p) => !p?.cut)
            )
              return;
            try {
              return {
                ...row,
                day,
                images: await Promise.all(parts.map(crop)),
                mapPreview: true,
              };
            } catch {
              return undefined;
            }
          }),
        )
      ).filter(Boolean);
      if (limited)
        return {
          status: "limited",
          rows: [],
          ...(retryAfter != null ? { retryAfter } : {}),
        };
      return rows.length ? { status: "ready", rows } : null;
    } finally {
      clearTimeout(timeout);
      // A failed seam may settle a crop while its other pieces are queued.
      if (active) controller.abort();
    }
  } catch {
    return null;
  } finally {
    for (const task of tiles.values())
      task.then(
        (bitmap) => bitmap.close(),
        () => {},
      );
  }
}

export function parseCard({
  webId,
  text,
  images,
  revision,
  pr,
  favoriteColor,
  info,
}) {
  const lines = text
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const match = line
      .normalize("NFKC")
      .match(
        /^([123])日目\s*(?:\([日月火水木金土]\)\s*)?[東西南]\s*(?:[1237](?:ホール)?)?\s*[「『]?([ァ-ヺぁ-ゖA-Za-z])[」』]?\s*[-‐ー]?\s*(\d{1,2})\s*(ab|[ab])?$/iu,
      );
    if (!match || !lines[i + 1]) continue;
    const [, day, block, number, side = ""] = match;
    return {
      webId,
      day: Number(day),
      name: lines[i + 1],
      space: block + number.padStart(2, "0") + side.toLowerCase(),
      images,
      ...info,
      ...(favoriteColor != null ? { favoriteColor } : {}),
      ...(pr?.length ? { pr } : {}),
      ...(revision ? { revision } : {}),
    };
  }
}

// A short final batch and a batch still being mounted can initially look
// identical. Only explicit offline downloads should wait for lazy artwork.
export async function directoryPaint({
  selector, offset, size, cursorUrl, watch, precacheCuts,
}) {
  let previous = "";
  let ready = true;
  for (let paint = 0; paint < 12; paint++) {
    const nodes = document.querySelectorAll(selector);
    if (cursorUrl && location.href !== cursorUrl)
      throw Error("官网返回了其他页面，请重试");
    // A browser reload can replace the DOM without changing its address.
    // Repaint the first batch before returning a reset cursor. A next at
    // exactly the mounted count can still be a legitimate exhausted page.
    if (cursorUrl && offset && (nodes.length < offset || (watch && nodes.length === offset))) {
      ready = { restarted: true };
      offset = 0;
      previous = "";
    }
    const cards = Array.prototype.slice.call(nodes, offset, offset + size);
    if (!cards.length) return ready;
    const complete = cards.every(
      (card) =>
        card.querySelector(".circle-name")?.textContent?.trim() &&
        card.querySelector(".circle-placement")?.textContent?.trim(),
    );
    const ids = cards
      .map((card) => card.getAttribute("data-webcatalog-wcid"))
      .join(",");
    if (complete && (cards.length === size || ids === previous)) {
      if (precacheCuts && !watch && ready === true) {
        // Advancing immediately parks these cards in the Mac reader. Wake
        // only Circle cuts in this batch, never external PR or menu images.
        const pending = [];
        for (const card of cards) {
          for (const img of card.querySelectorAll("img")) {
            if (img.complete) continue;
            const url = URL.parse(img.currentSrc || img.src);
            if (url?.origin === location.origin &&
                /^\/Spa\/(?:CachedImage|BigImage)\//i.test(url.pathname))
              pending.push(img);
          }
        }
        // Limit additional lazy loads, even on a fast connection. A stuck
        // image must not hold the native session indefinitely.
        const deadline = Date.now() + 20000;
        // WebKit navigation delegates see the document status, but not
        // individual image responses. Stop the batch on a visible 429.
        let limited = false;
        const observer = typeof PerformanceObserver === "function" &&
          PerformanceObserver.supportedEntryTypes?.includes("resource")
          ? new PerformanceObserver((list) => {
              if (list.getEntries().some((entry) =>
                entry.responseStatus === 429 && URL.parse(entry.name)?.origin === location.origin
              )) limited = true;
            })
          : null;
        observer?.observe({entryTypes: ["resource"]});
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        try {
          for (let i = 0; i < pending.length; i += 8) {
            if (Date.now() >= deadline) break;
            if (cursorUrl && location.href !== cursorUrl)
              throw Error("官网返回了其他页面，请重试");
            const batch = pending.slice(i, i + 8);
            for (const img of batch)
              if (!img.complete && img.loading === "lazy") img.loading = "eager";
            const until = Math.min(deadline, Date.now() + 2500);
            await wait(400);
            while (!limited && batch.some((img) => !img.complete) && Date.now() < until)
              await wait(100);
            if (limited) return { status: "limited" };
          }
        } finally {
          observer?.disconnect();
        }
      }
      return ready;
    }
    previous = complete ? ids : "";
    await new Promise((resolve) => {
      if (document.hidden) setTimeout(resolve, 50);
      else requestAnimationFrame(() => resolve());
    });
  }
  throw Error("官网社团列表尚未加载完成，请稍后重试");
}

// Use the mounted directory batch or the requested viewport. Only export
// images the site has already loaded.
export function readCards({
  selector,
  limit,
  known,
  scroll,
  probe,
  pageStart,
  focusId,
  targetIds,
  passive,
  precacheCuts,
  resumeLimit,
  directoryUrl,
  cursorUrl,
}) {
  if (cursorUrl && location.href !== cursorUrl)
    throw Error("官网返回了其他页面，请重试");
  const first = document.querySelector(selector);
  const paged = pageStart != null;
  const needsViewport = !paged || scroll || probe || (focusId && !passive);
  let container = needsViewport ? first?.parentElement : null;
  while (container && container !== document.scrollingElement) {
    if (
      /^(auto|scroll|overlay)$/.test(getComputedStyle(container).overflowY) &&
      container.scrollHeight > container.clientHeight + 1
    )
      break;
    container = container.parentElement;
  }
  const root = document.scrollingElement;
  container ||= root;
  const bounds =
    container === root
      ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth }
      : container.getBoundingClientRect();
  const y0 = Math.max(bounds.top, 0),
    y1 = Math.min(bounds.bottom, innerHeight);
  const x0 = Math.max(bounds.left, 0),
    x1 = Math.min(bounds.right, innerWidth);
  const remaining = needsViewport
    ? container.scrollHeight - container.scrollTop - container.clientHeight
    : 0;
  // Circle puts an intersection trigger after the page wrapper while
  // more results exist, and a spinner there during a fetch. Only a known
  // wrapper with neither sibling confirms the end, even at exactly 100.
  const pageWrapper = () =>
    document.querySelector(selector)?.closest?.(".page-content > div > #p1")
      ?.parentElement;
  const exhausted = () => {
    const pages = pageWrapper();
    return !!pages && !pages.nextElementSibling;
  };
  if (paged && scroll) {
    // All bridges execute this same wait in the page. A queued next can
    // race the removal of the trigger, including during the wait.
    return (async () => {
      const start = Date.now();
      const pending = () =>
        pageWrapper()?.nextElementSibling?.querySelector?.('[role="progressbar"]');
      if (document.querySelectorAll(selector).length === pageStart && !exhausted() && !pending())
        container.scrollBy({ top: remaining, behavior: "instant" });
      // Circle replaces the intersection target with a spinner while
      // appending. Leave that request alone even on a slow connection.
      while (Date.now() - start < 30000) {
        if (cursorUrl && location.href !== cursorUrl)
          throw Error("官网返回了其他页面，请重试");
        const count = document.querySelectorAll(selector).length;
        if (count !== pageStart || exhausted()) break;
        if (Date.now() - start >= 8000 && !pending()) break;
        await new Promise((resolve) => setTimeout(resolve, 90));
      }
      return true;
    })();
  }
  if (scroll) {
    const before = container.scrollTop;
    if (first && remaining > 1)
      container.scrollBy({
        top: Math.max(1, Math.floor((y1 - y0) * 0.8)),
        behavior: "instant",
      });
    return { moved: container.scrollTop > before, top: container.scrollTop };
  }
  // A temporary map tab can be inactive. Its logical viewport is the
  // set of desks visible on CMComp's map, not the first screen of the list.
  const targets = targetIds ? new Set(targetIds) : null;
  const visibleIds = [];
  let total = 0;
  const cards = [];
  const seen = new Set();
  const nodes = document.querySelectorAll(selector);
  const ended = paged && exhausted();
  // A warm WebView can already contain thousands of ordered cards. Read
  // only IDs and text presence from the parked groups, without restoring
  // their images or forcing layout. The client checks the entire sequence
  // against its own cache before trusting a single additional batch.
  let prefix;
  if (
    pageStart === 0 &&
    Number.isSafeInteger(resumeLimit) &&
    resumeLimit >= 2 * limit &&
    directoryUrl === location.href
  ) {
    const ids = [];
    const unique = new Set();
    const count = Math.min(nodes.length, resumeLimit);
    for (let i = 0; i < count; i++) {
      const card = nodes[i];
      const id = card.getAttribute("data-webcatalog-wcid");
      if (
        !/^\d+$/.test(id) ||
        unique.has(id) ||
        !card.querySelector(".circle-name")?.textContent?.trim() ||
        !card.querySelector(".circle-placement")?.textContent?.trim()
      )
        break;
      ids.push(id);
      unique.add(id);
    }
    ids.length -= ids.length % limit;
    if (ids.length > limit)
      prefix = {
        verifiedIds: ids,
        verifiedMore: ids.length < nodes.length || !ended,
      };
  }
  const candidates = paged
    ? Array.prototype.slice.call(nodes, pageStart, pageStart + limit)
    : nodes;
  for (const card of candidates) {
    const webId = card.getAttribute("data-webcatalog-wcid");
    if (!webId || seen.has(webId) || (targets && !targets.has(webId))) continue;
    // A directory page is defined by its ordinal range. Only the optional
    // focus target below needs geometry, even in a hidden reader.
    if (!paged) {
      const { width, height, top, bottom, left, right } =
        card.getBoundingClientRect();
      if (!width || !height) continue;
      if (!targets && (bottom <= y0 || top >= y1 || right <= x0 || left >= x1))
        continue;
    }
    seen.add(webId);
    total++;
    visibleIds.push(webId);
    cards.push({ card, webId });
  }
  const focus =
    paged && !passive && focusId
      ? cards.findIndex(({ webId }) => webId === focusId)
      : -1;
  if (focus >= 0) {
    const target = cards[focus].card;
    const rect = target.getBoundingClientRect();
    if (rect.bottom <= y0 || rect.top >= y1)
      target.scrollIntoView({ block: "center", behavior: "instant" });
  }
  // The official list may briefly reach its end before adding a new page.
  // Probe readiness without encoding the same cuts on every check.
  if (probe) {
    if (!cards.length || remaining <= 1) return false;
    return cards.every(({ card }) => {
      if (!card.innerText.trim()) return false;
      const images = card.querySelectorAll("img");
      return (
        images.length > 0 &&
        Array.from(images).every(
          (img) => img.complete && (img.currentSrc || img.src),
        )
      );
    });
  }
  const loading =
    !paged && remaining <= 1 &&
    Array.from(
      container.querySelectorAll('[aria-busy="true"], [role="progressbar"]'),
    ).some((el) => el.getClientRects().length);
  // A shared page wrapper can hold thousands of cards. Index direct PR
  // siblings once per parent per read, preserving DOM order and isolation.
  const promotions = new Map();
  function promotionNodes(parent, webId) {
    if (!paged || !/^\d+$/.test(webId))
      return parent.querySelectorAll(':scope > [id^="e' + CSS.escape(webId) + '_"]');
    let slots = promotions.get(parent);
    if (!slots) {
      slots = new Map();
      promotions.set(parent, slots);
      for (const node of parent.querySelectorAll(':scope > [id^="e"]')) {
        const id = /^e(\d+)_/.exec(node.id)?.[1];
        if (!seen.has(id)) continue;
        if (!slots.has(id)) slots.set(id, []);
        slots.get(id).push(node);
      }
    }
    return slots.get(webId) || [];
  }
  let changed = 0;
  // Each bridge evaluates this function afresh. Scope the retry budget to
  // the mounted card so navigation and replacement nodes get a fresh try.
  const cutFailure = Symbol.for("cmcomp.cutFailure");
  // A hidden WebView may never trigger native lazy loading. Follow the
  // reader's focus, not all 100 mounted cards, and never wait for a cut
  // before returning the labels. A subsequent watch picks up the new URL.
  const wakeStart = Math.max(0, focus - 8);
  let wakeBudget = paged && !passive && !precacheCuts ? 24 : 0;
  return {
    total,
    visibleIds,
    ...prefix,
    atStart: paged ? pageStart === 0 : container.scrollTop <= 1,
    exhausted: ended && pageStart === nodes.length,
    more: paged
      ? nodes.length > pageStart + limit ||
        (candidates.length === limit && !ended)
      : !!first && (remaining > 1 || loading),
    login:
      !first &&
      !!document.querySelector(
        'a[href*="auth2.circle.ms/Account/Login"],input[type=password]',
      ),
    cards: cards
      .map(({ card, webId }, index) => {
        if (changed >= limit) return null;
        const images = [],
          loaded = [];
        const placement = card
          .querySelector?.(".circle-placement")
          ?.innerText?.trim();
        const label = card.querySelector?.(".circle-name")?.innerText?.trim();
        const text =
          placement && label ? placement + "\n" + label : card.innerText;
        const classes =
          card.querySelector?.("button.menu-favorite")?.className || "";
        const color = classes.match(/\btext-favorite(\d+)\b/);
        const favoriteColor = color
          ? Number(color[1])
          : classes.includes("text-neutralBase")
            ? 0
            : undefined;
        const urls = new Set();
        for (const img of card.querySelectorAll("img")) {
          const wake =
            !img.complete &&
            img.loading === "lazy" &&
            wakeBudget > 0 &&
            index >= wakeStart &&
            index < wakeStart + 20;
          if (!precacheCuts && !wake && (!img.complete || !img.naturalWidth)) continue;
          const url = URL.parse(img.currentSrc || img.src);
          if (
            url?.origin !== location.origin ||
            (!/^\/Spa\/(?:CachedImage|BigImage)\//i.test(url.pathname) &&
              !(
                img.matches?.("img.native-cut-image") &&
                !url.pathname.startsWith("/images/")
              )) ||
            urls.has(url.href)
          )
            continue;
          // Never store the right image of an AB booth in the left slot.
          if (precacheCuts && (!img.complete || !img.naturalWidth)) break;
          if (wake) {
            wakeBudget--;
            img.loading = "eager";
            continue;
          }
          if (!targets && (!img.clientWidth || !img.clientHeight)) continue;
          urls.add(url.href);
          loaded.push(img);
          if (loaded.length === 2) break;
        }
        const pr = [];
        for (const sibling of promotionNodes(card.parentElement, webId)) {
          for (const img of sibling.querySelectorAll("img")) {
            if (
              !img.complete ||
              !img.naturalWidth ||
              !img.clientWidth ||
              !img.clientHeight
            )
              continue;
            const url = URL.parse(img.currentSrc || img.src);
            if (
              !url ||
              !["http:", "https:"].includes(url.protocol) ||
              pr.includes(url.href)
            )
              continue;
            pr.push(url.href);
            if (pr.length === 3) break;
          }
          if (pr.length === 3) break;
        }
        // Only author-supplied links on this card, never banners or PR.
        const social = new Set(),
          info = {};
        for (const a of card.querySelectorAll("a[href]")) {
          const target = URL.parse(a.href);
          if (!target || !/^(https?:)$/.test(target.protocol)) continue;
          const label = [a.innerText, a.title, a.getAttribute?.("aria-label")]
            .join(" ")
            .trim();
          if (/お品書き|おしながき|品書|menu$/i.test(label)) {
            info.menuUrl = target.href;
            const img = URL.parse(a.querySelector?.("img")?.src);
            if (
              img &&
              /^https?:$/.test(img.protocol) &&
              !img.pathname.startsWith("/Spa/CachedImage/")
            )
              info.imageUrl = img.href;
          } else if (
            target.origin !== location.origin &&
            !/(^|\.)circle\.ms$/.test(target.hostname)
          )
            social.add(target.href);
        }
        if (social.size) {
          info.socialUrls = [...social];
          info.socialUrl =
            info.socialUrls.find((href) =>
              /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com|bsky\.app)\//i.test(
                href,
              ),
            ) || info.socialUrls[0];
        }
        for (const [key, query] of Object.entries({
          author: ".circle-author,.circle-penname,[data-author]",
          description: ".circle-description,.circle-comment",
          circleNote: ".favorite-memo,.favorite-comment",
        })) {
          const value = card.querySelector?.(query)?.innerText?.trim();
          if (value) info[key] = value;
        }
        // A compact change token keeps repeated watch requests small.
        let hash = 2166136261;
        for (const ch of [
          webId,
          text,
          favoriteColor,
          ...urls,
          ...pr,
          JSON.stringify(info),
        ].join("\n"))
          hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
        const revision = (hash >>> 0).toString(36);
        if (known?.[webId] === revision) return null;
        const failed = card[cutFailure];
        const attempts = failed?.revision === revision ? failed.attempts : 0;
        if (attempts >= 3) {
          if (known?.[webId] === failed.partial) return null;
          changed++;
          return { webId, text, images, revision: failed.partial, pr, favoriteColor, info };
        }
        for (const img of loaded) {
          let canvas;
          try {
            canvas = document.createElement("canvas");
            const scale = Math.min(
              1,
              256 / img.naturalWidth,
              360 / img.naturalHeight,
            );
            canvas.width = Math.round(img.naturalWidth * scale);
            canvas.height = Math.round(img.naturalHeight * scale);
            canvas
              .getContext("2d")
              .drawImage(img, 0, 0, canvas.width, canvas.height);
            const encoded = canvas.toDataURL("image/jpeg", 0.91);
            if (!encoded || encoded === "data:,") break;
            images.push(encoded);
          } catch {
            // Never shift the right half of a double booth into the left slot.
            break;
          } finally {
            // Drop the backing bitmap before encoding the next cut. WebKit
            // can otherwise retain thousands of surfaces until a later GC.
            if (canvas) canvas.width = canvas.height = 0;
          }
        }
        let token = revision;
        if (images.length < loaded.length) {
          token += "-" + images.length;
          card[cutFailure] = { revision, partial: token, attempts: attempts + 1 };
          if (known?.[webId] === token) return null;
        } else if (failed) delete card[cutFailure];
        changed++;
        return { webId, text, images, revision: token, pr, favoriteColor, info };
      })
      .filter(Boolean),
  };
}

// This is evaluated in an isolated, temporary WebCatalog tab. Pick only
// controls actually shown by the site, leaving the user's list untouched.
export async function catalogPanel({
  event: expectedEvent = "C109",
  action,
  day,
  block,
  spaces,
  profileId,
  lookup,
  cutId,
  visibleCuts,
}) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) =>
    !!el.getClientRects().length &&
    getComputedStyle(el).visibility !== "hidden";
  const cards = () =>
    Array.from(document.querySelectorAll("[data-webcatalog-wcid]")).filter(
      visible,
    );
  const signedOut = () =>
    Array.from(
      document.querySelectorAll(
        'input[type=password],a[href*="/account/login" i]',
      ),
    ).some(visible);
  const control = (pattern) =>
    Array.from(
      document.querySelectorAll(
        'button,a,[role="button"],[role="menuitem"],label,summary',
      ),
    ).find(
      (el) =>
        visible(el) &&
        !el.disabled &&
        pattern.test(
          (el.textContent || el.title || el.getAttribute("aria-label") || "")
            .normalize("NFKC")
            .replace(/\s/g, ""),
        ),
    );
  async function until(find, ms = 4000) {
    const end = Date.now() + ms;
    do {
      if (signedOut()) return;
      const value = find();
      if (value) return value;
      await wait(90);
    } while (Date.now() < end);
  }
  function wrongEvent() {
    const event = (
      document.title +
      " " +
      (document.querySelector("h1")?.innerText || "")
    )
      .normalize("NFKC")
      .match(/(?:コミックマーケット|\bC)\s*(1\d{2})\b/i);
    return event && event[1] !== String(expectedEvent).replace(/^C/i, "");
  }
  if (action === "mapCuts") {
    if (profileId) {
      // The list can omit profiles. Let the official detail page resolve
      // them, excluding promotional artwork, adjacent circles and footers.
      const findProfile = () =>
        document.querySelector(".circle-base-information");
      // Detached WebKit pages throttle polling. Watch the SPA render instead
      // of waiting for unrelated images or the next background timer tick.
      let base;
      if (typeof MutationObserver === "function" && document.readyState) {
        base = await new Promise((resolve) => {
          const observer = new MutationObserver(check);
          let grace, signature;
          const deadline = setTimeout(() => finish(findProfile()), 8500);
          function finish(value) {
            clearTimeout(deadline);
            clearTimeout(grace);
            document.removeEventListener("readystatechange", check);
            observer.disconnect();
            document.removeEventListener("DOMContentLoaded", check);
            resolve(value);
          }
          function check() {
            if (document.readyState === "loading") return;
            const panel = findProfile();
            if (panel?.innerText?.includes("日目")) {
              // A placement may mount one render before the link buttons.
              const group = panel.closest(".circle") || panel;
              // Platforms may arrive in separate renders. Wait for the
              // link set to settle, ignoring unrelated carousel mutations.
              const links = Array.from(group.querySelectorAll("a[href]"))
                .filter(
                  (a) =>
                    !a.closest(".circle-announcement-image") &&
                    /^https?:$/.test(a.protocol) &&
                    !/(^|\.)circle\.ms$/.test(a.hostname),
                )
                .map((a) => a.href);
              const next = JSON.stringify(links);
              if (next === signature) return;
              signature = next;
              clearTimeout(grace);
              grace = setTimeout(
                () => finish(findProfile()),
                links.length ? 120 : 400,
              );
            } else if (document.readyState === "complete" && signedOut())
              finish();
          }
          observer.observe(document, {
            attributeFilter: ["href"],
            childList: true,
            subtree: true,
            characterData: true,
          });
          document.addEventListener("DOMContentLoaded", check);
          document.addEventListener("readystatechange", check);
          check();
        });
      } else base = await until(findProfile, 8500);
      if (signedOut()) return { status: "login" };
      if (wrongEvent()) return { status: "wrongEvent" };
      const empty = { status: "empty", rows: [] };
      if (
        !base ||
        location.pathname.replace(/\/$/, "") !== "/circle/" + profileId
      )
        return empty;
      const placement = base.innerText
        .normalize("NFKC")
        .replace(/[\s「」『』‐ー–—−-]/gu, "")
        .match(
          /([123])日目(?:\([日月火水木金土]\))?[東西南][1237]?(?:ホール)?([ァ-ヺぁ-ゖA-Za-z])(\d{1,2})(ab|[ab])?/u,
        );
      if (!placement || +placement[1] !== day || placement[2] !== block)
        return empty;
      const desk = block + placement[3].padStart(2, "0");
      if (!spaces.includes(desk)) return empty;
      const links = new Set();
      const profiles = new Set();
      const group = base.closest(".circle") || base;
      const info = {};
      for (const [field, selector] of Object.entries({
        name: ".circle-name",
        author: ".circle-author,.circle-penname,[data-author]",
        genre: ".circle-genre,[data-genre]",
        description: ".circle-description,.circle-comment",
      })) {
        const el =
          base.querySelector?.(selector) || group.querySelector?.(selector);
        const value = el?.innerText?.trim();
        if (value && !el.closest?.(".circle-announcement-image"))
          info[field] = value;
      }
      for (const anchor of group.querySelectorAll("a[href]")) {
        if (anchor.closest(".circle-announcement-image")) continue;
        const link = URL.parse(anchor.href);
        const label = [
          anchor.innerText,
          anchor.title,
          anchor.getAttribute?.("aria-label"),
        ]
          .join(" ")
          .trim();
        if (
          link &&
          /^https?:$/.test(link.protocol) &&
          /お品書き|おしながき|品書|menu$/i.test(label)
        ) {
          info.menuUrl = link.href;
          const image = URL.parse(anchor.querySelector?.("img")?.src);
          if (
            image &&
            /^https?:$/.test(image.protocol) &&
            !image.pathname.startsWith("/Spa/CachedImage/")
          )
            info.imageUrl = image.href;
          continue;
        }
        if (
          link &&
          /^https?:$/.test(link.protocol) &&
          !/(^|\.)circle\.ms$/.test(link.hostname)
        ) {
          links.add(link.href);
          // A comment can credit another creator. Preserve the link for
          // display, but never use that mention to look up more accounts.
          if (
            !anchor.closest(
              ".circle-description,.circle-comment,.favorite-memo,.favorite-comment",
            )
          )
            profiles.add(link.href);
        }
      }
      return {
        status: "ready",
        rows: [
          {
            ...info,
            webId: profileId,
            day,
            space: desk + (placement[4] || ""),
            socialUrls: [...links],
            ...(profiles.size < links.size ? { profileUrls: [...profiles] } : {}),
          },
        ],
      };
    }
    await until(() => cards().length, 8500);
    if (signedOut()) return { status: "login" };
    if (wrongEvent()) return { status: "wrongEvent" };
    const wanted = new Set(spaces);
    const last = Math.max(...spaces.map((s) => Number(s.slice(1))));
    // The SPA can render placements, the other half of a table and its
    // native image elements in separate updates. Re-scan after paging too.
    const byName = new URL(location.href).searchParams.has("keyword");
    const targets = new Map();
    const cutSelector =
      'img.native-cut-image,img[src*="/Spa/CachedImage/"],img[src*="/Spa/BigImage/"]';
    let list, needMore;
    const collect = () => {
      list = cards();
      targets.clear();
      needMore = false;
      let pending = false;
      const halves = new Set();
      for (const card of list) {
        const text = (
          card.querySelector(".circle-placement")?.textContent || card.innerText
        )
          .normalize("NFKC")
          .split(/[\r\n]+/)
          .map((line) => line.trim());
        const match = text
          .map((line) =>
            line.match(
              /^([123])日目\s*(?:\([日月火水木金土]\)\s*)?[東西南]\s*(?:[1237](?:ホール)?)?\s*[「『]?([ァ-ヺぁ-ゖA-Za-z])[」』]?\s*[-‐ー]?\s*(\d{1,2})\s*(ab|[ab])?$/iu,
            ),
          )
          .find(Boolean);
        if (!match || +match[1] !== day || match[2] !== block) continue;
        const side = match[4]?.toLowerCase() || "a";
        needMore =
          Number(match[3]) < last ||
          (Number(match[3]) === last && side === "a");
        const desk = block + match[3].padStart(2, "0");
        if (!wanted.has(desk)) continue;
        const id = card.getAttribute("data-webcatalog-wcid");
        if (cutId && id !== cutId) continue;
        targets.set(id, card);
        for (const half of side) halves.add(desk + half);
        const cuts = card.querySelectorAll(cutSelector);
        if (cuts.length < side.length) pending = true;
        for (const img of cuts) {
          if (img.loading !== "eager") {
            img.fetchPriority = "high";
            img.loading = "eager";
          }
        }
        if (cutId && !pending) return true;
      }
      return (
        !pending &&
        (halves.size === wanted.size * 2 ||
          (byName && targets.size > 0) ||
          (list.length === 100 && needMore))
      );
    };
    // Web view appends up to 100 circles per page. A C109 block has at
    // most 95 desks (190 circles). A/b may straddle the page boundary.
    for (let page = 0; page < 2; page++) {
      await until(collect, 450);
      if (signedOut()) return { status: "login" };
      if ((cutId && targets.has(cutId)) || page || !needMore || list.length !== 100) break;
      const area = list.at(-1).closest(".page-content");
      const sentinel = area?.lastElementChild;
      if (sentinel?.contains(list.at(-1))) break;
      (sentinel || list.at(-1)).scrollIntoView({
        block: "end",
        behavior: "instant",
      });
      // Bring the site's load-more sentinel beneath the last row into view.
      const root = document.scrollingElement;
      root.scrollTop = root.scrollHeight;
      if (!(await until(() => cards().length > list.length, 3000))) break;
    }
    if (lookup && (!list?.length || (list.length === 100 && needMore))) {
      return { status: "unavailable", targetIds: [] };
    }
    // Native lazy images may not load in an inactive tab. Wake only the
    // requested desks, including both halves of a double-space circle.
    const cuts = [...targets.values()].flatMap((card) => [
      ...card.querySelectorAll(cutSelector),
    ]);
    // A new page can still display an old HTTP-cached image at the same
    // URL. Revalidate only the selected card, never the whole block.
    if (cutId && targets.has(cutId)) {
      const urls = [...new Set(cuts.map(img => img.currentSrc || img.src))];
      if (urls.length && urls.length <= 2 && urls.every(src => {
        const url = URL.parse(src);
        return url?.origin === location.origin && /^\/Spa\/(CachedImage|BigImage)\//i.test(url.pathname);
      })) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const images = [];
        try {
          for (const url of urls) {
            const response = await fetch(url, {
              cache: "reload", mode: "same-origin", signal: controller.signal,
            });
            if (response.status === 429)
              return { status: "limited", retryAfter: response.headers.get("retry-after"), targetIds: [] };
            if (!response.ok) return { status: "empty", targetIds: [] };
            const img = await createImageBitmap(await response.blob());
            const canvas = document.createElement("canvas");
            try {
              const scale = Math.min(1, 256 / img.width, 360 / img.height);
              canvas.width = Math.round(img.width * scale);
              canvas.height = Math.round(img.height * scale);
              canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
              images.push(canvas.toDataURL("image/jpeg", 0.91));
            } finally {
              img.close();
              canvas.width = canvas.height = 0;
            }
          }
          return { status: "ready", targetIds: [cutId], freshCut: { webId: cutId, images } };
        } catch {
          return { status: "empty", targetIds: [] };
        } finally {
          clearTimeout(timer);
        }
      }
    }
    if (cuts.length) {
      // A single stalled cut must not hold a whole screen for ten seconds.
      // Once usable artwork arrives allow nearby images to finish too.
      // A retry or an explicit map read still gets the full time budget.
      let firstReady;
      await until(
        () => {
          if (cuts.every((img) => img.complete && (img.currentSrc || img.src)))
            return true;
          if (!visibleCuts) return false;
          if (cuts.some((img) => img.complete && img.naturalWidth))
            firstReady ??= Date.now();
          return firstReady != null && Date.now() - firstReady >= 500;
        },
        visibleCuts ? 2500 : 10000,
      );
    }
    return { status: "ready", targetIds: [...targets.keys()] };
  }
  const exportButton = () =>
    control(
      /^(?:CSVを保存|CSV(?:ファイル)?(?:を)?(?:保存|ダウンロード|エクスポート)|Webカタログで作成したお気に入りを書き出す|お気に入り(?:データ)?を書き出す)$/i,
    );
  const menu = [
    /^(?:オプション|お気に入りデータ)$/,
    /^外部連携$/,
    /^CSVインポート[・\/／]?エクスポート$/i,
  ];
  const find = () =>
    exportButton() || menu.some((p) => control(p)) || cards().length;
  await until(find, 6000);
  if (signedOut()) return { status: "login" };
  if (wrongEvent()) return { status: "wrongEvent" };
  for (let i = 0; i < menu.length && !exportButton(); i++) {
    const item = control(menu[i]);
    if (!item) continue;
    item.click();
    await until(
      () => exportButton() || menu.slice(i + 1).some((p) => control(p)),
      1700,
    );
  }
  const button = exportButton();
  if (!button) return { status: "partial" };
  // Read a real export hyperlink or the CSV download created by the
  // page's save button. Do not modify WebCatalog data or local files.
  async function csv(href) {
    const url = URL.parse(href, location.href);
    if (
      !url ||
      !(
        url.origin === location.origin ||
        /^data:(?:text\/csv|application\/octet-stream)/i.test(href)
      )
    )
      return null;
    const response = await fetch(url.href);
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    let text = new TextDecoder().decode(bytes);
    if (text.includes("\uFFFD"))
      text = new TextDecoder("shift_jis").decode(bytes);
    return text.startsWith("Header,ComicMarketCD-ROMCatalog,") ? text : null;
  }
  if (
    button.tagName === "A" &&
    button.getAttribute("href") &&
    !button.getAttribute("href").startsWith("#")
  ) {
    const text = await csv(button.href).catch(() => null);
    if (text) return { status: "ready", csv: text };
  }
  // The WebCatalog export already reads the full set in batches. The CSV
  // drops external profiles. Observe just the parsed directory rows in this
  // short-lived export tab, without requesting any additional pages.
  const profiles = [];
  const readJSON = Response.prototype.json;
  async function readDetails(...args) {
    const data = await readJSON.apply(this, args);
    const url = URL.parse(this.url);
    if (
      url?.origin === location.origin &&
      url.pathname.startsWith("/api/v3/Circle/Detail/") &&
      Array.isArray(data?.circles)
    ) {
      for (const row of data.circles) {
        if (!row?.updateId || !row.wcid) continue;
        const links = [];
        for (const group of [
          row.snsExternalSites,
          row.bookStoreExternalSites,
        ]) {
          if (!Array.isArray(group)) continue;
          for (const site of group) {
            const link = URL.parse(site?.url);
            if (link && /^https?:$/.test(link.protocol)) links.push(link.href);
          }
        }
        profiles.push({
          updateId: String(row.updateId),
          webId: String(row.wcid),
          links,
        });
      }
    }
    return data;
  }
  Response.prototype.json = readDetails;
  try {
    const result = await new Promise((resolve) => {
      const finish = (value) => {
        clearTimeout(timer);
        window.removeEventListener("click", capture, true);
        resolve(
          value ? { status: "ready", csv: value } : { status: "partial" },
        );
      };
      const timer = setTimeout(() => finish(null), 20000);
      function capture(e) {
        const a = e.target.closest?.("a[href]");
        if (
          !a ||
          a === button ||
          (!a.hasAttribute("download") &&
            !a.href.startsWith("blob:") &&
            !/\.csv(?:$|\?)/i.test(a.href))
        )
          return;
        e.preventDefault();
        csv(a.href).then(finish, () => finish(null));
      }
      window.addEventListener("click", capture, true);
      button.click();
    });
    return profiles.length ? { ...result, profiles } : result;
  } finally {
    if (Response.prototype.json === readDetails)
      Response.prototype.json = readJSON;
  }
}

export async function launch({
  headless = false,
  profile = "webcatalog",
} = {}) {
  const { chromium } = await import("playwright-core").catch(() => {
    throw Error(
      "未安装网页连接组件，请在 CMComp 目录运行 npm install playwright-core",
    );
  });
  const path = join(homedir(), ".cmcomp", profile);
  const choices = process.env.CMCOMP_BROWSER
    ? [{ executablePath: process.env.CMCOMP_BROWSER }]
    : [{ channel: "chrome" }, { channel: "msedge" }, {}];
  for (const option of choices) {
    try {
      return await chromium.launchPersistentContext(path, {
        ...option,
        headless,
        viewport: headless ? { width: 1440, height: 1000 } : null,
      });
    } catch (err) {
      if (
        /SingletonLock|ProcessSingleton|user data directory is already in use/i.test(
          err.message,
        )
      )
        throw Error("CMComp 的专用浏览器仍被占用，请关闭该窗口后重试");
    }
  }
  throw Error(
    "无法打开专用浏览器。请在本机桌面上使用 Chrome 或 Edge，也可通过 CMCOMP_BROWSER 指定浏览器路径。",
  );
}

// Playwright's readiness waits do not take AbortSignal. They only observe
// the page, so a newer directory action can safely proceed without them.
async function waitForDirectoryRead(promise, signal) {
  if (!signal) return promise;
  let cancel;
  const aborted = new Promise((_, reject) => {
    cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel, { once: true });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

function official(page) {
  return URL.parse(page.url())?.origin === origin;
}

// Only observe rendered controls on WebCatalog. A redirect or the absence of
// a login form alone cannot establish that authentication succeeded.
async function loginState(page) {
  if (!official(page)) {
    return /^(?:auth2?\.)circle\.ms$/i.test(URL.parse(page.url())?.hostname)
      ? "login"
      : "unknown";
  }
  return page
    .evaluate(() => {
      const visible = (selector) =>
        Array.from(document.querySelectorAll(selector)).some(
          (el) =>
            el.getClientRects().length &&
            getComputedStyle(el).visibility !== "hidden",
        );
      if (
        visible(
          'input[type="password"],a[href*="auth2.circle.ms/Account/Login" i],a[href*="/account/login" i]',
        )
      )
        return "login";
      if (
        visible(
          'a[href*="/account/logout" i],a[href*="/account/logoff" i],form[action*="/account/logout" i], [data-webcatalog-wcid] button.circle-favorite-menu-button:not(:disabled),[data-webcatalog-wcid] button.menu-favorite:not(:disabled)',
        )
      )
        return "signed-in";
      if (
        /^\/(?:home(?:\/index)?)?\/?$/i.test(location.pathname) &&
        visible(
          'a[href^="/circle/list" i],a[href^="https://webcatalog.circle.ms/circle/list" i]',
        )
      )
        return "signed-in";
      return "unknown";
    })
    .catch(() => "unknown");
}

export function createWebCatalog(
  start = launch,
  now = Date.now,
  file = start === launch
    ? join(homedir(), ".cmcomp", "catalog-state.json")
    : null,
  interval = 750,
) {
  const list = new URL("/circle/list", origin).href;
  const listURL = (url) => {
    const page = URL.parse(url);
    return page?.origin === origin && /^\/circle\/list\/?$/i.test(page.pathname)
      ? page.href
      : null;
  };
  let last = list,
    loaded = false;
  async function remember(url, until = next, force = false) {
    const current = listURL(url) || last;
    if (!force && current === last && until === next) return;
    last = current;
    next = until;
    if (!file) return;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(
        file + ".tmp",
        JSON.stringify({ last, limitedUntil: next }),
      );
      await rename(file + ".tmp", file);
    } catch (err) {
      console.warn("未能保存上次浏览的社团列表", err.message);
    }
  }
  let context,
    pending,
    busy = null,
    next = 0;
  let limited = false;
  let mapLoginRequired = false;
  // Keep at most one private headless page while panning within a block.
  // The foreground catalog must never adopt it as its own result list.
  let companyPage, chatPage;
  let warmMap;
  async function takeMap(url) {
    if (!warmMap) return;
    const { page, key, timer } = warmMap;
    warmMap = undefined;
    clearTimeout(timer);
    if (key === url && !page.isClosed() && official(page)) return page;
    await page.close().catch(() => {});
  }
  function keepMap(page, key) {
    const timer = setTimeout(() => {
      if (warmMap?.page === page) void takeMap();
    }, 30000).unref();
    warmMap = { page, key, timer };
  }
  let background = false,
    monitor,
    needsManual = false;
  function stopMonitor() {
    clearTimeout(monitor?.timer);
    monitor = null;
  }
  function observeLogin(required) {
    if (needsManual) return;
    if (monitor) {
      monitor.required ||= required;
      return;
    }
    const watcher = (monitor = { browser: context, required });
    const schedule = () => {
      if (monitor === watcher)
        watcher.timer = setTimeout(check, interval).unref();
    };
    const check = async () => {
      if (monitor !== watcher) return;
      if (busy) return schedule();
      try {
        const states = await Promise.all(
          watcher.browser.pages().map(loginState),
        );
        if (monitor !== watcher) return;
        if (busy) return schedule();
        if (states.includes("signed-in")) {
          // A manual open of an authenticated catalog must stay visible.
          stopMonitor();
          if (watcher.required)
            await run({ action: "resume" }, undefined, watcher.browser);
          return;
        }
        if (states.includes("login")) watcher.required = true;
      } catch (err) {
        if (context === watcher.browser || background)
          console.warn("目录登录后恢复失败", err.message);
      }
      schedule();
    };
    schedule();
  }
  const failed = new WeakSet();
  // A blank day list can recover while the SPA paints. Keep watching it,
  // but let an explicit retry navigate again if it never populated.
  const blankLists = new WeakMap();
  function recordLimit(response) {
    if (response.status() !== 429) return;
    cooldown(response.headers()["retry-after"]);
  }
  function cooldown(retryAfter) {
    limited = true;
    const value = retryAfter?.trim();
    if (value) {
      const until = /^\d+$/.test(value)
        ? now() + Number(value) * 1000
        : Date.parse(value);
      if (Number.isFinite(until)) next = Math.max(next, until);
    }
    if (!(next > now())) next = now() + 60000;
  }
  function checkLimit() {
    if (limited && next && next <= now()) limited = false;
    if (next > now())
      throw Error(
        "Circle.ms 已限流，请在 " +
          Math.ceil((next - now()) / 1000) +
          " 秒后再试",
      );
    if (limited) throw Error("Circle.ms 已限流，未指定恢复时间，请稍后再试");
  }
  async function getBrowser(headless = false) {
    if (context) return context;
    pending ??= Promise.resolve()
      .then(() => start({ headless, profile: "webcatalog" }))
      .then((browser) => {
        context = browser;
        background = headless;
        browser.on?.("response", (response) => {
          if (
            response.status() === 429 &&
            URL.parse(response.url())?.origin === origin &&
            ["xhr", "fetch", "image"].includes(response.request().resourceType())
          )
            recordLimit(response);
        });
        browser.once("close", () => {
          if (context === browser) {
            chatPage = null;
            companyPage = null;
            context = null;
            stopMonitor();
          }
        });
        return browser;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }
  async function close() {
    stopMonitor();
    chatPage = null;
    companyPage = null;
    await takeMap();
    const current = context || (await pending?.catch(() => null));
    context = null;
    await current?.close?.().catch(() => {});
  }

  async function requestLogin(url, restoreFrom) {
    await remember(url);
    if (restoreFrom) needsManual = true;
    if (needsManual) return;
    if (background) {
      checkLimit();
      await close();
      const browser = await getBrowser(false);
      const page =
        browser.pages().find((p) => p.url() === "about:blank") ||
        (await browser.newPage());
      observeLogin(true);
      const response = await page.goto(last, {
        waitUntil: "domcontentloaded",
        timeout: 25000,
      });
      if (response?.status() === 429) {
        failed.add(page);
        recordLimit(response);
        await remember(last, next, true);
        checkLimit();
      }
      await page.bringToFront();
    } else observeLogin(true);
  }

  async function run(input, signal, restoreFrom) {
    let { action, query, known, day } = input;
    signal?.throwIfAborted();
    if (
      ![
        "companies",
        "favorite",
        "refreshFavorites",
        "mapCuts",
        "open",
        "search",
        "read",
        "watch",
        "resume",
        "next",
      ].includes(action)
    )
      throw Error("请选择网页操作");
    const idle = {
      status: "idle",
      rows: [],
      more: false,
      visibleIds: [],
      url: "",
      message: "等待网页目录",
    };
    if ((action === "watch" || action === "next") && !context) return idle;
    const target = action === "mapCuts" ? mapRequest(input) : null;
    if (action === "mapCuts" && !target) return idle;
    while (busy) {
      if (action === "watch" && !input.chat)
        throw Error("正在读取网页，请稍后再试");
      await busy.promise;
      signal?.throwIfAborted();
    }
    const search = action === "search";
    const chat = input.chat === true && (search || action === "watch");

    const url = new URL(
      search
        ? catalogSearchUrl(query, day, chat ? undefined : input.directoryFilters)
        : origin,
    );
    busy = Promise.withResolvers();
    try {
      if (!loaded && file) {
        loaded = true;
        const saved = await readFile(file, "utf8")
          .then(JSON.parse)
          .catch(() => null);
        last = listURL(saved?.last) || last;
        next = Number(saved?.limitedUntil) || 0;
      }
      const login = {
        ...idle,
        status: "login",
        url: last,
        message: needsManual
          ? "官网登录状态未能保留，请打开官网并保持窗口开启"
          : "请在 Circle.ms 窗口登录，完成后将自动收起并在后台同步",
      };
      if (restoreFrom && context !== restoreFrom) return idle;
      if (monitor?.required && !restoreFrom) {
        if (search && !chat) await remember(url.href);
        if (action === "favorite") throw Error(login.message);
        if (action === "open") await context.pages().at(-1)?.bringToFront();
        return login;
      }
      if (target) {
        if ((mapLoginRequired && !input.force) || (context && !background))
          return login;
        // A warm browser is not required. Restore only the application's
        // dedicated profile and never call the visible login flow for a map.
        if (!context && start === launch) {
          const profile = join(homedir(), ".cmcomp", "webcatalog", "Default");
          const savedProfile = await stat(profile).catch(() => null);
          if (!savedProfile?.isDirectory()) return login;
        } else if (!context && !file) return idle;
        checkLimit();
      } else if (action !== "watch") await takeMap();
      const manual = action === "open" || (action === "read" && !context);
      if (restoreFrom || (manual && background && context)) {
        await close();
        url.href = last;
      }
      await getBrowser(!manual);
      signal?.throwIfAborted();
      if (action === "companies") {
        checkLimit();
        const directory = origin + "/booth/list";
        const resume =
          !!input.next &&
          companyPage &&
          !companyPage.isClosed() &&
          official(companyPage);
        if (!companyPage || companyPage.isClosed())
          companyPage = await context.newPage();
        const page = companyPage;
        const cancel = () => page.close().catch(() => {});
        signal?.addEventListener("abort", cancel, { once: true });
        let keep = false;
        try {
          signal?.throwIfAborted();
          if (!resume) {
            const response = await page.goto(directory, {
              waitUntil: "domcontentloaded",
              timeout: 20000,
            });
            if (response?.status() === 429) recordLimit(response);
            checkLimit();
            if (!official(page) || response?.status() === 401) return login;
            if (response && !response.ok())
              throw Error("无法读取 Circle.ms · HTTP " + response.status());
          }
          const result = await page.evaluate(readCompanies, { next: !!resume });
          signal?.throwIfAborted();
          if (result.status === "limited") {
            limited = true;
            if (!(next > now())) next = now() + 60000;
          }
          checkLimit();
          if (result.status === "login") return login;
          keep = !!result.more;
          return result;
        } catch (err) {
          signal?.throwIfAborted();
          checkLimit();
          if (!page.isClosed() && !official(page)) return login;
          throw err;
        } finally {
          signal?.removeEventListener("abort", cancel);
          if (!keep) {
            companyPage = null;
            await cancel();
          }
          if (limited) await remember(last, next, true);
        }
      }
      if (action === "mapCuts" || action === "refreshFavorites") {
        checkLimit();
        const map = !!target;
        const signedOut = () => {
          mapLoginRequired = true;
          return login;
        };
        if (!background && action === "refreshFavorites")
          return { ...login, message: "请先在当前 Circle.ms 窗口完成登录" };
        const panel = target?.url || origin + "/user/favorites";
        if (
          map &&
          input.tiles === true &&
          !input.force &&
          !input.query &&
          start === launch
        ) {
          const home = origin + "/";
          const existing = await takeMap(home);
          const source = existing || (await context.newPage());
          const cancel = () => source.close().catch(() => {});
          signal?.addEventListener("abort", cancel, { once: true });
          let keep = false;
          try {
            signal?.throwIfAborted();
            if (!existing) {
              const user = source
                .waitForResponse(
                  (r) => new URL(r.url()).pathname === "/api/v2/UserInfo",
                  { timeout: 3500 },
                )
                .catch(() => null);
              await source.goto(home, {
                waitUntil: "domcontentloaded",
                timeout: 6000,
              });
              const response = await user;
              if (response?.status() === 401 || !official(source))
                return signedOut();
              if (!response?.ok()) throw Error("Catalog unavailable");
            }
            const result = await source.evaluate(mapTiles, target);
            signal?.throwIfAborted();
            if (result?.status === "limited") cooldown(result.retryAfter);
            checkLimit();
            if (result?.rows.length) {
              keep = true;
              return result;
            }
          } catch {
            signal?.throwIfAborted();
            checkLimit();
            // No local index yet or the website changed: use the list below.
          } finally {
            signal?.removeEventListener("abort", cancel);
            if (keep) keepMap(source, home);
            else await cancel();
            if (limited) await remember(last, next, true);
          }
        }
        const existing = await takeMap(map && !input.force ? panel : undefined);
        const work = existing || (await context.newPage());
        let keep = false;
        const cancel = () => work.close().catch(() => {});
        signal?.addEventListener("abort", cancel, { once: true });
        try {
          signal?.throwIfAborted();
          const response = existing
            ? null
            : await work.goto(panel, {
                waitUntil: "domcontentloaded",
                timeout: 20000,
              });
          if (response?.status() === 429) recordLimit(response);
          checkLimit();
          if (!official(work) || response?.status() === 401) return signedOut();
          if (response && !response.ok())
            throw Error("无法读取 Circle.ms · HTTP " + response.status());
          // Direct attachment responses may not create an anchor in the page.
          let attachment;
          if (!map)
            work.once("download", (download) => {
              attachment = (async () => {
                try {
                  if (!/\.csv$/i.test(download.suggestedFilename())) return;
                  const bytes = await readFile(await download.path());
                  const text = bytes.toString("utf8");
                  if (text.startsWith("Header,ComicMarketCD-ROMCatalog,"))
                    return text.includes("\uFFFD")
                      ? new TextDecoder("shift_jis").decode(bytes)
                      : text;
                } finally {
                  await download.delete().catch(() => {});
                }
              })().catch(() => null);
            });
          const result = await work.evaluate(catalogPanel, {
            action,
            event: input.event,
            ...target,
          });
          if (result.status === "login" || !official(work)) return signedOut();
          if (result.status === "limited") cooldown(result.retryAfter);
          if (target?.profileId) {
            checkLimit();
            keep = result.status === "ready";
            return result;
          }
          if (result.status === "wrongEvent") return { ...result, rows: [] };
          if (attachment && !result.csv) {
            result.csv = await attachment;
            if (result.csv) result.status = "ready";
          }
          signal?.throwIfAborted();
          checkLimit();
          const { targetIds } = result;
          delete result.targetIds;
          const frame = await work.evaluate(readCards, {
            selector,
            limit: targetIds?.length ?? limit,
            targetIds,
          });
          if (frame.login) return signedOut();
          if (frame.total || result.csv) mapLoginRequired = false;
          const rows = frame.cards.map(parseCard).filter(Boolean);
          signal?.throwIfAborted();
          checkLimit();
          // Leave empty or failed cuts uncached so a retry can reload them.
          if (
            map &&
            rows.length === targetIds.length &&
            rows.every(
              (row) => row.images?.length >= (/ab$/.test(row.space) ? 2 : 1),
            )
          ) {
            const desks = new Set(
              rows.map((row) => row.space.replace(/[ab]+$/, "")),
            );
            keep = target.spaces.every((space) => desks.has(space));
          }
          return { ...result, rows };
        } catch (error) {
          signal?.throwIfAborted();
          checkLimit();
          if (!official(work) && (await loginState(work)) === "login")
            return signedOut();
          throw error;
        } finally {
          signal?.removeEventListener("abort", cancel);
          if (keep && !signal?.aborted && !limited) keepMap(work, panel);
          else await cancel();
          if (limited) await remember(last, next, true);
        }
      }
      if (action === "favorite") {
        checkLimit();
        const { editFavorite } = await import("./favorite.mjs");
        const result = await editFavorite(context, input, signal).catch(
          async (err) => {
            if (
              /登录/.test(err.message) &&
              !signal?.aborted &&
              !(await Promise.all(context.pages().map(loginState))).includes(
                "signed-in",
              )
            ) {
              await requestLogin(last);
              throw Error(login.message + "。登录后请重新确认收藏操作");
            }
            throw err;
          },
        );
        checkLimit();
        return result;
      }
      if (chat && (!chatPage || chatPage.isClosed())) {
        if (!search) return idle;
        checkLimit();
        chatPage = await context.newPage();
      }
      const tabs = chat
        ? [chatPage]
        : context
            .pages()
            .filter(
              (page) =>
                page !== warmMap?.page &&
                page !== companyPage &&
                page !== chatPage,
            );
      const pages = tabs.filter((page) => !failed.has(page));
      const active = await Promise.all(
        pages.map(async (page) => {
          if (!official(page)) return false;
          return page
            .evaluate(() => document.visibilityState === "visible")
            .catch(() => false);
        }),
      );
      const current =
        pages.find((p, i) => active[i]) || pages.findLast(official);
      let page = search ? pages.find((p) => p.url() === url.href) : current;
      if (action !== "watch" && action !== "read" && action !== "open") {
        checkLimit();
      }
      if (!page && !search)
        page = pages.findLast((p) =>
          /(^|\.)circle\.ms$/i.test(URL.parse(p.url())?.hostname),
        );
      if (!page && (action === "watch" || action === "next")) return idle;
      if (!page && action === "resume") url.href = last;
      if (!page && action === "read") action = "open";
      if (
        !page ||
        (search && !query?.trim() && blankLists.get(page) === url.href)
      ) {
        checkLimit();
        page ??=
          pages.find((p) => p.url() === "about:blank") ||
          (chat ? chatPage : current) ||
          tabs.find((p) => failed.has(p)) ||
          (await context.newPage());
        signal?.throwIfAborted();
        failed.add(page);
        // Interrupt only a private, still-navigating list tab. Never close
        // a visible browser, a login window or a completed viewport.
        const cancelNavigation = () => page.close().catch(() => {});
        const cancellable = background && (search || action === "resume");
        if (cancellable)
          signal?.addEventListener("abort", cancelNavigation, { once: true });
        let response;
        try {
          response = await page.goto(url.href, {
            waitUntil: "domcontentloaded",
            timeout: 25000,
          });
        } catch {
          signal?.throwIfAborted();
          throw Error("目录未能加载，可在网页加载完成后读取当前页");
        } finally {
          if (cancellable)
            signal?.removeEventListener("abort", cancelNavigation);
        }
        if (response?.status() === 429) {
          recordLimit(response);
          await remember(chat ? last : url.href, next, true);
          checkLimit();
        }
        if (response?.status() === 401) {
          failed.delete(page);
          if (!chat) await requestLogin(search ? url.href : last, restoreFrom);
          return login;
        }
        if (response && !response.ok())
          throw Error(
            "Circle.ms 返回 HTTP " + response.status() + "，请在目录窗口查看",
          );
        failed.delete(page);
      }
      signal?.throwIfAborted();
      if (action === "open") {
        await page.bringToFront();
        const state = await loginState(page);
        if (state !== "signed-in") observeLogin(state === "login");
        return {
          ...login,
          url: official(page) ? page.url() : origin + "/",
          message:
            state === "login" && !needsManual
              ? login.message
              : "已打开 Circle.ms 目录窗口",
        };
      }
      if (!official(page)) {
        if (!chat) await requestLogin(search ? url.href : last, restoreFrom);
        return login;
      }
      const result = { ...idle, url: page.url() };
      if (search || action === "resume") {
        await waitForDirectoryRead(
          page
            .locator(
              selector +
                ',input[type="password"],a[href*="auth2.circle.ms/Account/Login" i]',
            )
            .first()
            .waitFor({ state: "visible", timeout: 8000 })
            .catch(() => {}),
          signal,
        );
        if (!(background && input.directory === true && listURL(page.url())))
          await waitForDirectoryRead(
            page.waitForLoadState("load", { timeout: 2500 }).catch(() => {}),
            signal,
          );
      }
      signal?.throwIfAborted();
      if (!official(page)) {
        if (!chat) await requestLogin(search ? url.href : last, restoreFrom);
        return login;
      }

      if (!chat) await remember(page.url());
      // Only the private directory reader owns its scroll position. Keep
      // visible windows, chat, and map lookups on their viewport contract.
      const paged =
        background &&
        input.directory === true &&
        !!listURL(page.url()) &&
        ["resume", "search", "next", "watch"].includes(action);
      const offset =
        paged &&
        input.directoryUrl === page.url() &&
        Number.isSafeInteger(input.offset) &&
        input.offset >= 0
          ? input.offset
          : 0;
      const opts = { selector, limit, known };
      if (paged) {
        opts.limit = directorySize;
        if (offset) opts.cursorUrl = input.directoryUrl;
        if (action === "next" && offset) {
          await waitForDirectoryRead(
            page.evaluate(readCards, {
              selector,
              pageStart: offset,
              scroll: true,
              cursorUrl: opts.cursorUrl,
            }),
            signal,
          );
          signal?.throwIfAborted();
        }
        const painted = await waitForDirectoryRead(
          page.evaluate(directoryPaint, {
            selector,
            offset,
            size: directorySize,
            cursorUrl: opts.cursorUrl,
            watch: action === "watch",
            precacheCuts: input.precacheCuts === true,
          }),
          signal,
        );
        if (painted?.status === "limited") {
          if (!limited) cooldown();
          await remember(last, next, true);
          checkLimit();
        }
        opts.precacheCuts = input.precacheCuts === true;
        if (painted?.restarted) result.restarted = true;
        opts.pageStart = result.restarted ? 0 : offset;
        if ((action === "resume" || result.restarted) && input.resumeLimit) {
          opts.resumeLimit = input.resumeLimit;
          opts.directoryUrl = input.directoryUrl;
        }
        if (action === "watch" && !result.restarted) opts.focusId = input.focusId;
      } else if (action === "next") {
        await page.evaluate(readCards, { selector, scroll: true });
        // Return immediately for a fully painted screen. Keep waiting bounded
        // even when some images fail. Only the original action can scroll.
        for (const delay of [20, 30, 40, 60, 80, 100, 120]) {
          signal?.throwIfAborted();
          if (!official(page)) return idle;
          if (await page.evaluate(readCards, { selector, probe: true })) break;
          await page.waitForTimeout(delay);
        }
        signal?.throwIfAborted();
        if (!official(page)) return idle;
      }
      if (limited && action !== "watch" && action !== "read") {
        await remember(chat ? last : page.url(), next, true);
        checkLimit();
      }
      if (next > now()) opts.passive = true;
      const snapshot = await page.evaluate(readCards, opts);
      if (
        snapshot.login ||
        ((search || action === "resume" || !snapshot.total) &&
          (await loginState(page)) === "login")
      ) {
        if (!chat) await requestLogin(search ? url.href : last, restoreFrom);
        return login;
      }
      if (paged) {
        if (offset && !snapshot.total && !snapshot.exhausted)
          throw Error("官网暂未返回下一页，请稍后重试");
        result.pageSize = directorySize;
        if (snapshot.verifiedIds) {
          result.verifiedIds = snapshot.verifiedIds;
          result.verifiedMore = snapshot.verifiedMore;
        }
      }
      if (snapshot.total || snapshot.exhausted) blankLists.delete(page);
      else if (listURL(page.url())) blankLists.set(page, page.url());
      result.atStart = !!snapshot.atStart;
      signal?.throwIfAborted();
      result.rows = snapshot.cards.map(parseCard).filter(Boolean);
      result.visibleIds =
        snapshot.visibleIds || snapshot.cards.map((c) => c.webId);
      result.more = !!snapshot.more;
      if (snapshot.total) {
        needsManual = false;
        mapLoginRequired = false;
      }
      result.status = snapshot.total || snapshot.exhausted ? "ready" : "empty";
      result.message =
        result.status === "empty"
          ? "当前屏幕没有社团"
          : result.rows.length
            ? "已读取 " + result.rows.length + " 个社团"
            : "当前屏幕已同步";
      return result;
    } finally {
      busy.resolve();
      busy = null;
    }
  }
  async function shutdown() {
    stopMonitor();
    await busy?.promise;
    return close();
  }
  return { run, close: shutdown };
}
const catalog = createWebCatalog();
export const webCatalog = catalog.run;
export const closeWebCatalog = catalog.close;
