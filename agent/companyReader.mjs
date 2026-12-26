// Serialized into the Circle.ms list page. Only inspect visible, rendered
// cards. The directory shows names as image alt text, not desk numbers.
export async function readCompanies({ next = false } = {}) {
  const empty = (status) => ({ status, rows: [], more: false });
  if (location.origin !== "https://webcatalog.circle.ms") return empty("login");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const root = document.scrollingElement;
  function container(el) {
    for (let p = el.parentElement; p && p !== root; p = p.parentElement)
      if (
        /auto|scroll|overlay/.test(getComputedStyle(p).overflowY) &&
        p.scrollHeight > p.clientHeight + 1
      )
        return p;
    return root;
  }
  function visible(el, box) {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.top < Math.min(innerHeight, box.bottom) &&
      r.left < Math.min(innerWidth, box.right) &&
      r.bottom > Math.max(0, box.top) &&
      r.right > Math.max(0, box.left) &&
      getComputedStyle(el).visibility === "visible"
    );
  }
  // The detail sheet and map share the C109 booth index. Join it only
  // after the signed-in list has rendered, and only for visible cards.
  function hallFor(booth, areaName) {
    // C109's c1 is one 60 x 112 grid. The South and West 4F plans
    // are separated by an empty band at rows 55–60 on the official map.
    if (booth.area === "c1") {
      const rect = booth.geo?.spaces?.[0] ?? booth.geo?.cut;
      if (
        Array.isArray(rect) &&
        rect.length === 4 &&
        rect.every(Number.isFinite)
      ) {
        const [, top, , bottom] = rect;
        if (top >= 0 && bottom > top && bottom <= 58) return "南3·4";
        if (top >= 58 && bottom > top && bottom <= 112) return "西3·4";
      }
    }
    const label = areaName?.normalize("NFKC").match(/([西南])\s*[34]/);
    if (label) return label[1] + "3·4";
    // C109 floor guide, for detail records without a map rectangle.
    const desk = String(booth.displayNumber ?? "").normalize("NFKC");
    if (/^1[1-49]\d{2}$/.test(desk)) return "西3·4";
    if (/^(?:[19]|2[1-69])\d{2}$/.test(desk)) return "南3·4";
    return "";
  }
  async function placements(found) {
    const result = new Map();
    const request = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    let db;
    try {
      const open = indexedDB.open("BoothBaseDatabase240");
      open.onupgradeneeded = () => open.transaction.abort();
      db = await request(open);
      const bases = await request(
        db.transaction("boothBase").objectStore("boothBase").getAll(),
      );
      const lang = document.documentElement.lang.split("-")[0];
      function version(value) {
        if (typeof value === "string") {
          const text = value.trim();
          // Decimal version strings can exceed Number.MAX_SAFE_INTEGER.
          if (/^\d+$/.test(text)) return BigInt(text);
          // Date.parse silently rolls some impossible dates into March.
          const iso = text.match(/^(\d{4}-\d{2}-\d{2})(?:T|\s|$)/);
          if (iso) {
            const date = new Date(iso[1]);
            if (
              !Number.isFinite(+date) ||
              !date.toISOString().startsWith(iso[1])
            )
              return -Infinity;
          }
          value = Date.parse(text);
        } else if (value instanceof Date) value = value.getTime();
        return Number.isFinite(value) ? value : -Infinity;
      }
      const matches = (base) =>
        typeof base?.acceptLanguage === "string" &&
        base.acceptLanguage.startsWith(lang);
      bases.sort((a, b) => {
        const language = Number(matches(b)) - Number(matches(a));
        if (language) return language;
        const left = version(a?.lastModified);
        const right = version(b?.lastModified);
        return left < right ? 1 : left > right ? -1 : 0;
      });
      for (const base of bases) {
        const boothInfo = base?.boothInfo;
        if (!Array.isArray(boothInfo?.booths)) continue;
        const halls = new Map();
        if (Array.isArray(boothInfo.areas))
          for (const area of boothInfo.areas)
            if (typeof area?.name === "string")
              halls.set(String(area.area), area.name);
        for (const booth of boothInfo.booths) {
          const id = String(booth?.boothId);
          if (!found.has(id) || result.has(id)) continue;
          const hall = hallFor(booth, halls.get(String(booth.area)));
          const space = String(booth.displayNumber ?? "")
            .normalize("NFKC")
            .trim();
          if (space && hall) result.set(id, { space, hall });
        }
      }
    } catch {
      // The official app also renders when its optional cache is unavailable.
    } finally {
      db?.close();
    }
    return result;
  }
  function thumbnail(img) {
    if (!img.complete || !img.naturalWidth) return "";
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(
        1,
        768 / img.naturalWidth,
        512 / img.naturalHeight,
      );
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.91);
    } catch {
      return "";
    }
  }
  const deadline = Date.now() + 10000;
  let scrolled = false,
    firstRead;
  while (true) {
    const text = document.body?.innerText || "";
    if (
      /Too Many Requests|アクセスが集中|アクセス制限中|リクエストが多すぎ|^429\b/im.test(
        text,
      )
    )
      return empty("limited");
    if (
      !/^\/booth\/list\/?$/i.test(location.pathname) ||
      document.querySelector('input[type=password],a[href*="/Account/Login" i]')
    )
      return empty("login");
    const cards = document.querySelectorAll(".booth-grid .booth-cell");
    const expired = Date.now() >= deadline;
    if (cards.length) {
      const list = container(cards[0]);
      if (next && !scrolled) {
        scrolled = true;
        list.scrollBy({
          top: Math.max(1, Math.floor(list.clientHeight * 0.8)),
          behavior: "instant",
        });
        await wait(250);
        continue;
      }
      const box =
        list === root
          ? { top: 0, bottom: innerHeight, left: 0, right: innerWidth }
          : list.getBoundingClientRect();
      const found = new Map();
      let loading = false;
      for (const card of cards) {
        if (!visible(card, box)) continue;
        const img = card.querySelector('img[alt][src*="/BoothImage/" i]');
        if (!img || !img.complete) loading = true;
        if (!img || !visible(img, box) || !img.alt.trim()) continue;
        const url = new URL(img.currentSrc || img.src, location.href);
        if (url.origin !== location.origin) continue;
        const boothId = url.pathname.match(/^\/Spa\/BoothImage\/(\d+)\//i)?.[1];
        if (boothId) found.set(boothId, img);
      }
      if (found.size && (!loading || expired)) {
        firstRead ??= Date.now();
        const desks = await placements(found);
        if (
          desks.size < found.size &&
          Date.now() < Math.min(deadline, firstRead + 1000)
        ) {
          await wait(150);
          continue;
        }
        const rows = [...found].map(([boothId, img]) => ({
          boothId,
          name: img.alt.trim(),
          space: desks.get(boothId)?.space || "",
          hall: desks.get(boothId)?.hall || "",
          thumbnailUrl: thumbnail(img),
          circleUrl: location.origin + "/booth/" + boothId,
        }));
        return {
          status: "ready",
          rows,
          more: list.scrollHeight - list.scrollTop - list.clientHeight > 1,
        };
      }
    }
    if (
      expired ||
      (!cards.length &&
        /該当する.*ありません|検索結果.*0件|該当なし/.test(text))
    )
      return empty("empty");
    await wait(150);
  }
}
