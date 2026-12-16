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
  let scrolled = false;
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
        const rows = [...found].map(([boothId, img]) => ({
          boothId,
          name: img.alt.trim(),
          // The separate displayNumber and hall are not painted on this list.
          space: "",
          hall: "",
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
