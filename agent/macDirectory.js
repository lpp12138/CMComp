// Runs only in the Mac app's detached directory reader. Circle rebalances
// its flex groups as it appends cards, so their boundaries need not match
// the 100-record batches. Keep their DOM and IDs, but skip layout for
// groups outside the active batch. Never affect a visible sign-in window.
export function windowDirectory(input) {
  if (
    !input.directory ||
    location.origin !== "https://webcatalog.circle.ms" ||
    location.pathname !== "/circle/list"
  )
    return;
  const parent = document.querySelector(
    ".page-content > div > #p1",
  )?.parentElement;
  if (!parent) return;
  // Hiding a flex group does not release the image resources WebKit
  // retains for its <img> elements. Save the original attribute strings
  // without keeping discarded elements alive or altering the card order.
  const key = Symbol.for("cmcomp.directory.images");
  if (!document[key]) {
    document[key] = new WeakMap();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) windowDirectory({ directory: true });
    });
  }
  const saved = document[key];
  function reconcile(group, parked) {
    // Do not restore a stale <source> over a newer image picked by the SPA.
    for (const picture of group.querySelectorAll("picture")) {
      if (!picture.querySelector("[src],[srcset]")) continue;
      for (const part of picture.querySelectorAll("img,source"))
        saved.delete(part);
    }
    const selector = parked
      ? "img[src],img[srcset],picture source[src],picture source[srcset]"
      : "img,picture source";
    for (const image of group.querySelectorAll(selector)) {
      const old = saved.get(image);
      if (!old && !parked) continue;
      const card = image.closest("[data-webcatalog-wcid]");
      const id =
        card?.getAttribute("data-webcatalog-wcid") ||
        image.closest('[id^="e"][id*="_"]')?.id;
      if (parked) {
        const attrs = { id };
        for (const name of ["srcset", "src"]) {
          if (!image.hasAttribute(name)) continue;
          attrs[name] = image.getAttribute(name);
          image.removeAttribute(name);
        }
        saved.set(image, attrs);
      } else {
        saved.delete(image);
        if (
          old.id !== id ||
          image.hasAttribute("src") ||
          image.hasAttribute("srcset")
        )
          continue;
        for (const name of ["srcset", "src"]) {
          if (old[name] != null) image.setAttribute(name, old[name]);
        }
      }
    }
  }
  const start =
    input.directoryUrl === location.href && Number.isSafeInteger(input.offset)
      ? Math.max(0, input.offset)
      : 0;
  const pages = Array.from(parent.children);
  const changes = [];
  let through = 0;
  for (const group of pages) {
    if (!/^p\d+$/.test(group.id)) continue;
    const count = group.querySelectorAll("[data-webcatalog-wcid]").length;
    const end = through + count;
    const hide =
      document.hidden &&
      count > 0 &&
      (end <= start - 100 || through >= start + 200) &&
      group !== parent.lastElementChild;
    through = end;
    if (hide === group.hasAttribute("data-cmcomp-parked")) continue;
    const height = hide ? group.getBoundingClientRect().height : 0;
    if (!hide || height > 0) changes.push({ group, height });
  }
  if (!changes.length && !document.getElementById("cmcomp-directory-window"))
    return;
  if (!document.getElementById("cmcomp-directory-window")) {
    const sheet = document.createElement("style");
    sheet.id = "cmcomp-directory-window";
    sheet.textContent =
      "[data-cmcomp-parked]{box-sizing:border-box!important;height:var(--cmcomp-height)!important}[data-cmcomp-parked] > *{display:none!important}";
    document.head.append(sheet);
  }
  for (const { group, height } of changes) {
    group.toggleAttribute("data-cmcomp-parked", !!height);
    if (height) group.style.setProperty("--cmcomp-height", height + "px");
    else group.style.removeProperty("--cmcomp-height");
  }
  // A flex rebalance can move individual cards across group boundaries.
  for (const group of pages) {
    if (/^p\d+$/.test(group.id))
      reconcile(group, group.hasAttribute("data-cmcomp-parked"));
  }
}
