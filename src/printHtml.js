// This function travels with the map. Keep it independent of module scope so
// the viewer can run from file:// without a server or the app's JS bundle.
function viewer({ pages, title, labels }) {
  const byId = (id) => document.getElementById(id);
  document.title = byId("title").textContent = title;
  const [
    pageName,
    previous,
    next,
    find,
    markers,
    less,
    more,
    fit,
    close,
    none,
  ] = labels;
  const select = byId("page"),
    search = byId("search"),
    results = byId("results"),
    viewport = byId("viewport"),
    image = byId("map"),
    pins = byId("pins"),
    info = byId("info"),
    toggle = byId("toggle");
  select.setAttribute("aria-label", pageName);
  search.placeholder = find;
  search.setAttribute("aria-label", find);
  toggle.textContent = markers;
  if (!pages.some((p) => p.marks.length))
    byId("lookup").parentElement.hidden = true;
  byId("fit").textContent = fit;
  for (const [id, name] of [
    ["prev", previous],
    ["next", next],
    ["less", less],
    ["more", more],
    ["close", close],
  ]) {
    byId(id).setAttribute("aria-label", name);
    byId(id).title = name;
  }

  let index = -1,
    zoom = 1,
    left = 0,
    top = 0,
    w = 0,
    h = 0,
    width = 0,
    height = 0;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  function draw() {
    const x = viewport.clientWidth,
      y = viewport.clientHeight;
    left = clamp(left, x * 0.15 - w * zoom, x * 0.85);
    top = clamp(top, y * 0.15 - h * zoom, y * 0.85);
    const transform =
      "translate(" + left + "px," + top + "px) scale(" + zoom + ")";
    image.style.transform = pins.style.transform = transform;
    pins.style.setProperty("--inverse", 1 / zoom);
    byId("scale").textContent = Math.round(100 * zoom) + "%";
    byId("less").disabled = zoom === 1;
    byId("more").disabled = zoom === 32;
  }
  function resize(reset) {
    if (!image.naturalWidth || !viewport.clientWidth || !viewport.clientHeight)
      return;
    // Keep the same map point centered when rotating or closing a mobile keyboard.
    const x = reset || !w ? 0.5 : (width / 2 - left) / (w * zoom);
    const y = reset || !h ? 0.5 : (height / 2 - top) / (h * zoom);
    if (reset) zoom = 1;
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    const scale = Math.min(
      width / image.naturalWidth,
      height / image.naturalHeight,
    );
    w = image.naturalWidth * scale;
    h = image.naturalHeight * scale;
    image.style.width = pins.style.width = w + "px";
    image.style.height = pins.style.height = h + "px";
    left = width / 2 - x * w * zoom;
    top = height / 2 - y * h * zoom;
    draw();
  }
  function focusMark(mark) {
    zoom = Math.max(zoom, 4);
    left = viewport.clientWidth / 2 - mark.x * w * zoom;
    top = viewport.clientHeight * 0.38 - mark.y * h * zoom;
    draw();
    byId("name").textContent = mark.title;
    byId("details").textContent = mark.lines.join("\n");
    info.hidden = false;
    for (const pin of pins.children)
      pin.setAttribute("aria-pressed", pin.mark === mark);
  }
  function dismiss() {
    info.hidden = results.hidden = true;
    for (const pin of pins.children) pin.setAttribute("aria-pressed", "false");
  }
  function showPage(i, mark) {
    dismiss();
    search.blur();
    if (index === i && image.naturalWidth) {
      if (mark) focusMark(mark);
      return;
    }
    index = i;
    select.value = String(i);
    byId("prev").disabled = i === 0;
    byId("next").disabled = i === pages.length - 1;
    const page = pages[i];
    pins.replaceChildren();
    image.alt = page.title;
    image.onload = () => {
      resize(true);
      for (const item of page.marks) {
        const pin = document.createElement("button");
        pin.mark = item;
        if (item.color) pin.style.backgroundColor = item.color;
        pin.title = item.title;
        pin.setAttribute("aria-label", item.title);
        pin.style.left = item.x * 100 + "%";
        pin.style.top = item.y * 100 + "%";
        pin.onclick = () => focusMark(item);
        pins.append(pin);
      }
      if (mark) focusMark(mark);
    };
    image.src = page.src;
  }
  pages.forEach((p, i) =>
    select.add(new Option(i + 1 + " / " + pages.length + " · " + p.title, i)),
  );
  select.onchange = () => showPage(Number(select.value));
  byId("prev").onclick = () => showPage(index - 1);
  byId("next").onclick = () => showPage(index + 1);
  byId("close").onclick = dismiss;
  toggle.onclick = () => {
    pins.hidden = !pins.hidden;
    toggle.setAttribute("aria-pressed", !pins.hidden);
    dismiss();
  };
  const normalize = (text) =>
    text.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  function matches() {
    const query = normalize(search.value);
    results.replaceChildren();
    for (const [i, p] of pages.entries()) {
      for (const mark of p.marks) {
        if (
          query &&
          !normalize(mark.title + " " + mark.lines.join(" ")).includes(query)
        )
          continue;
        const button = document.createElement("button");
        button.textContent =
          i + 1 + " · " + mark.title + " — " + mark.lines.join(" · ");
        button.onclick = () => {
          pins.hidden = false;
          toggle.setAttribute("aria-pressed", "true");
          showPage(i, mark);
        };
        results.append(button);
      }
    }
    if (!results.childElementCount) results.textContent = none;
    results.hidden = false;
  }
  search.oninput = search.onfocus = matches;
  search.onclick = () => {
    if (results.hidden) matches();
  };
  byId("lookup").onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && e.target === search) {
      if (results.hidden) matches();
      results.firstElementChild?.click();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.hidden) matches();
      const down = e.key === "ArrowDown";
      if (e.target === search) {
        (down ? results.firstElementChild : results.lastElementChild)?.focus();
      } else {
        const adjacent = down
          ? e.target.nextElementSibling
          : e.target.previousElementSibling;
        (adjacent || search).focus();
      }
    }
  };
  document.onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      if (results.contains(e.target)) search.focus();
      dismiss();
    }
  };
  document.onpointerdown = (e) => {
    if (!byId("lookup").contains(e.target)) results.hidden = true;
  };

  function scaleAt(
    factor,
    x = viewport.clientWidth / 2,
    y = viewport.clientHeight / 2,
  ) {
    const z = clamp(zoom * factor, 1, 32);
    left = x - ((x - left) * z) / zoom;
    top = y - ((y - top) * z) / zoom;
    zoom = z;
    draw();
  }
  byId("more").onclick = () => scaleAt(1.5);
  byId("less").onclick = () => scaleAt(1 / 1.5);
  byId("fit").onclick = () => {
    dismiss();
    resize(true);
  };
  viewport.onwheel = (e) => {
    e.preventDefault();
    const box = viewport.getBoundingClientRect();
    scaleAt(
      Math.exp(clamp(-e.deltaY * 0.002, -1, 1)),
      e.clientX - box.left,
      e.clientY - box.top,
    );
  };
  const pointers = new Map();
  function gesture() {
    const [a, b = a] = pointers.values();
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      d: Math.hypot(b.x - a.x, b.y - a.y) || 1,
    };
  }
  viewport.onpointerdown = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    dismiss();
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  };
  viewport.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const a = gesture();
    pointers.set(e.pointerId, e);
    const b = gesture(),
      rect = viewport.getBoundingClientRect();
    left += b.x - a.x;
    top += b.y - a.y;
    scaleAt(b.d / a.d, b.x - rect.left, b.y - rect.top);
  };
  viewport.onlostpointercapture =
    viewport.onpointerup =
    viewport.onpointercancel =
      (e) => pointers.delete(e.pointerId);
  new ResizeObserver(() => resize(false)).observe(viewport);
  showPage(0);
}

const strings = {
  "zh-CN": [
    "页码",
    "上一页",
    "下一页",
    "搜索摊位或物品",
    "标记",
    "缩小",
    "放大",
    "适应窗口",
    "关闭",
    "没有匹配项",
  ],
  "zh-TW": [
    "頁碼",
    "上一頁",
    "下一頁",
    "搜尋攤位或物品",
    "標記",
    "縮小",
    "放大",
    "符合視窗",
    "關閉",
    "沒有符合項目",
  ],
  ja: [
    "ページ",
    "前のページ",
    "次のページ",
    "スペース・品名を検索",
    "マーク",
    "縮小",
    "拡大",
    "全体表示",
    "閉じる",
    "該当なし",
  ],
  ko: [
    "페이지",
    "이전 페이지",
    "다음 페이지",
    "부스 또는 상품 검색",
    "표시",
    "축소",
    "확대",
    "화면에 맞추기",
    "닫기",
    "검색 결과 없음",
  ],
  en: [
    "Page",
    "Previous page",
    "Next page",
    "Search booths or items",
    "Markers",
    "Zoom out",
    "Zoom in",
    "Fit",
    "Close",
    "No matches",
  ],
};

const template = `
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
*{box-sizing:border-box}
body{margin:0;height:100vh;height:100dvh;display:flex;flex-direction:column;font:14px system-ui,sans-serif;color:#172844;background:#edf2f7}
header,nav,section,footer{display:flex;align-items:center;gap:6px}
[hidden]{display:none}
header{background:white;padding:10px;flex-wrap:wrap;z-index:2;border-bottom:1px solid #dce3ed}
button,input,select{background:white;color:inherit;font:inherit;padding:7px 10px;border:1px solid #cbd6e3;border-radius:9px;min-height:38px;min-width:0}
button,select{cursor:pointer}
button:disabled{opacity:.35}
button:hover,button[aria-pressed=true]{background:#e7e8ff;color:#3833ab}
nav{flex:1 1 240px;min-width:0}
select,input{width:100%}
section{flex:1 1 250px;min-width:0}
#lookup{position:relative;flex:1;min-width:0}
#results,aside,footer{background:white;box-shadow:0 3px 18px #19395d26;border-radius:12px;padding:8px;position:absolute}
#results{top:100%;width:100%;max-height:40vh;overflow:auto;overscroll-behavior:contain}
#results button{display:block;text-align:left;width:100%;border:none;overflow-wrap:anywhere}
#results button:focus-visible{background:#e7e8ff;outline:2px solid #5048c8}
main{flex:1;position:relative;min-height:0}
#viewport{position:absolute;inset:0;overflow:hidden;touch-action:none;cursor:grab;user-select:none}
#viewport:active{cursor:grabbing}
img,#pins{position:absolute;top:0;left:0;transform-origin:0 0;pointer-events:none}
#pins button{pointer-events:auto;position:absolute;transform:translate(-50%,-50%) scale(var(--inverse));background:#5048c8;border:2px solid white;border-radius:50%;box-shadow:0 0 0 1px #29267866;width:17px;height:17px;padding:0;min-height:0}
#pins button:hover,#pins button[aria-pressed=true]{background:#ec572b;z-index:1;outline:3px solid #ec572b66}
aside{left:12px;bottom:76px;max-width:min(410px,92vw);max-height:35%;overflow:auto;padding:14px;white-space:pre-wrap;overflow-wrap:anywhere}
#close{float:right;margin-left:10px}
footer{bottom:12px;left:50%;transform:translateX(-50%);white-space:nowrap}
#scale{text-align:center;min-width:54px}
@media(max-width:600px){#title{width:100%}header{padding:7px}select,input{font-size:16px}}
</style>
<header><strong id="title"></strong><nav><button id="prev">‹</button><select id="page"></select><button id="next">›</button></nav>
<section><div id="lookup"><input type="search" id="search" autocomplete="off"><div hidden id="results"></div></div><button aria-pressed="true" id="toggle"></button></section></header>
<main><div id="viewport"><img id="map" draggable="false"><div id="pins"></div></div>
<aside hidden id="info"><button id="close">×</button><strong id="name"></strong><div id="details"></div></aside>
<footer><button id="less">−</button><span id="scale"></span><button id="more">＋</button><button id="fit"></button></footer></main>`;

async function pngUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes.toBase64) return "data:image/png;base64," + bytes.toBase64();
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return "data:image/png;base64," + chunks.join("");
}

function scriptJson(value) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export async function printHtml(pages, { event, day, language = "zh-CN" }) {
  const lang = Object.hasOwn(strings, language) ? language : "zh-CN";
  const metadata = scriptJson({
    title: day ? event + " · Day " + day : event,
    labels: strings[lang],
  });
  const parts = [
    '<!doctype html><html lang="' + lang + '">',
    template,
    "<script>(",
    viewer.toString(),
    ")(",
    metadata.slice(0, -1),
    ',"pages":[',
  ];
  let separator = "";
  for (const { title, blob, marks = [] } of pages) {
    const page = {
      title,
      src: await pngUrl(blob),
      marks: marks.map(({ x, y, title, lines = [] }) => ({
        x,
        y,
        title,
        lines,
      })),
    };
    // Release each page's base64 string before encoding the next image.
    parts.push(new Blob([separator, scriptJson(page)]));
    separator = ",";
  }
  parts.push("]})</script></html>");
  return new Blob(parts, { type: "text/html;charset=utf-8" });
}
