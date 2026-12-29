// Serialized into the signed-in page. Read only rendered directory cards.
export async function readCompanies({ next = false } = {}) {
  const empty = (status) => ({ status, rows: [], more: false });
  if (location.origin !== "https://webcatalog.circle.ms") return empty("login");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Join the official index only after the list has rendered.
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
  // Keep the official c1 rectangle in the local cache. A cut is the
  // fallback when the booth has no separately published footprint.
  function footprint(booth, hall) {
    if (booth.area !== "c1") return;
    const west = hall === "西3·4";
    const valid = (r) => Array.isArray(r) && r.length === 4 &&
      r.every(Number.isFinite) && r[0] >= 0 && r[2] > r[0] && r[2] <= 60 &&
      r[1] >= (west ? 58 : 0) && r[3] > r[1] && r[3] <= (west ? 112 : 58);
    const boxes = Array.isArray(booth.geo?.spaces) ? booth.geo.spaces.filter(valid) : [];
    if (!boxes.length) return valid(booth.geo?.cut) ? booth.geo.cut : undefined;
    return [Math.min(...boxes.map(r => r[0])), Math.min(...boxes.map(r => r[1])),
      Math.max(...boxes.map(r => r[2])), Math.max(...boxes.map(r => r[3]))];
  }
  async function placements(found) {
    const result = new Map();
    let index;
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
        // Use the preferred version only. Unioning older snapshots would
        // keep withdrawn booths in the expected set indefinitely.
        if (!index) {
          const ids = new Set(boothInfo.booths.map((b) => String(b?.boothId))
            .filter((id) => /^\d+$/.test(id)));
          if (ids.size) index = ids;
        }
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
          if (space && hall) result.set(id, { space, hall, rect: footprint(booth, hall) });
        }
      }
    } catch {
      // The official app also renders when its optional cache is unavailable.
    } finally {
      db?.close();
    }
    return { desks: result, index };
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
  // Each bridge keeps the same private page while more=true. Keep polls
  // shorter than native request deadlines, even on a cold Circle.ms start.
  const key = Symbol.for("cmcomp.companyReader");
  if (!next || !document[key]) {
    document[key] = { deadline: Date.now() + 180000, sent: new Set() };
  }
  const session = document[key];
  const until = Date.now() + 3500;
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
    if (
      !cards.length &&
      /該当する.*ありません|検索結果.*0件|該当なし/.test(text)
    )
      return empty("empty");

    const found = new Map();
    let pending = false;
    for (const card of cards) {
      if (
        !card.getClientRects().length ||
        getComputedStyle(card).visibility !== "visible"
      )
        continue;
      const img = card.querySelector('img[alt][src*="/BoothImage/" i]');
      if (!img || !img.alt.trim()) {
        pending = true;
        continue;
      }
      if (
        !img.getClientRects().length ||
        getComputedStyle(img).visibility !== "visible"
      )
        continue;
      const url = new URL(img.src, location.href);
      if (url.origin !== location.origin) continue;
      const boothId = url.pathname.match(/^\/Spa\/BoothImage\/(\d+)\//i)?.[1];
      if (boothId) found.set(boothId, img);
    }
    if (Date.now() >= session.deadline) return empty("timeout");
    if (found.size) {
      const signature = [...found.keys()].join(",");
      if (signature !== session.signature) {
        session.signature = signature;
        session.stableAt = Date.now() + 250;
        session.desks = null;
        session.sent.clear();
      }
      if (Date.now() >= session.stableAt && (!pending || Date.now() >= until)) {
        const first = !session.desks;
        if (first) {
          // The site may finish writing its optional index just after paint.
          const end = Date.now() + 1000;
          let base = await placements(found);
          while (base.desks.size < found.size && Date.now() < end) {
            await wait(150);
            base = await placements(found);
          }
          session.desks = base.desks;
          session.index = base.index;
          session.imageDeadline ??= Date.now() + 120000;
          session.deadline = session.imageDeadline;
        }
        // Send every name and address immediately. Limit JPEG payloads per
        // bridge call and let the website load its own lazy images.
        const rows = [];
        let batch = 0;
        let waiting;
        for (const [boothId, img] of found) {
          if (session.sent.has(boothId)) continue;
          let thumbnailUrl = "";
          if (!img.complete) waiting ??= img;
          else if (batch < 12) {
            thumbnailUrl = thumbnail(img);
            session.sent.add(boothId);
            if (thumbnailUrl) batch++;
          }
          if (!first && !thumbnailUrl) continue;
          const desk = session.desks.get(boothId);
          rows.push({
            boothId,
            name: img.alt.trim(),
            space: desk?.space || "",
            hall: desk?.hall || "",
            ...(desk?.rect && { rect: desk.rect }),
            thumbnailUrl,
            circleUrl: location.origin + "/booth/" + boothId,
          });
        }
        if (waiting && session.waiting !== waiting) {
          session.waiting = waiting;
          waiting.scrollIntoView({ block: "center", behavior: "instant" });
        }
        // A stable DOM can still be just the first batch. Do not turn
        // the rendered count into a purported official catalog total.
        const expected = session.index?.size || 0;
        const incomplete = expected > found.size;
        if (incomplete && !first && !waiting && !rows.length)
          cards[cards.length - 1].scrollIntoView({ block: "end", behavior: "instant" });
        const more = incomplete || pending || session.sent.size < found.size;
        if (first || rows.length || !more || Date.now() >= until) {
          return {
            status: "ready",
            rows,
            more,
            total: Math.max(expected, found.size),
            verified: expected === found.size && [...found.keys()].every((id) => session.index.has(id)),
            snapshot: first,
          };
        }
      }
    }
    if (Date.now() >= until) {
      const percent = text.match(/\b(\d{1,3})\s*%/)?.[1];
      return {
        status: "loading",
        rows: [],
        more: true,
        progress: percent ? Number(percent) : null,
      };
    }
    await wait(150);
  }
}
