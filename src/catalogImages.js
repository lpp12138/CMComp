import { viewportRange } from "./viewportRange.js";

// Keep the visible cards ahead of speculative images, including when scrolling
// reverses while a lookup is in IndexedDB. One frame for the whole directory.
const cards = new Set();
const transfers = { poster: 0, cut: 0, local: 0 };
const visibleLimit = { poster: 3, cut: 8, local: 16 };
const preloadLimit = { poster: 1, cut: 3, local: 6 };
let observer;
let frame, fallback, lastY, direction;
function schedule() {
  if (frame !== undefined || document.hidden) return;
  frame = requestAnimationFrame(update);
  // WebKit can pause animation callbacks independently of visibility,
  // e.g. while the window is occluded. Never strand the transfer queue.
  fallback = setTimeout(update, 120);
}

function unschedule() {
  cancelAnimationFrame(frame);
  clearTimeout(fallback);
  frame = undefined;
}

function update() {
  unschedule();
  if (scrollY !== lastY) direction = Math.sign(scrollY - lastY);
  lastY = scrollY;
  const waiting = [];
  const background = { cut: [], poster: [], local: [] };
  for (const card of cards) {
    // content-visibility can skip layout of descendants outside the viewport.
    const rect = card.box.getBoundingClientRect();
    const range = viewportRange(rect, direction);
    // Keep finished images for a short reversal. A stalled network transfer
    // outside both lookahead windows must not block the new viewport.
    if (
      range.distance > innerHeight * 3 ||
      (!range.near && card.running) ||
      !card.box.isConnected
    ) {
      card.release();
      continue;
    }
    if (document.hidden || !range.near) continue;
    if (card.running && !range.visible) background[card.lane].push(card);
    if (!card.controller) {
      card.controller = new AbortController();
      card.lookup(card.controller.signal, (lane, transfer) => {
        card.lane = lane;
        card.transfer = transfer;
        schedule();
      });
    }
    if (card.transfer) waiting.push({ card, priority: range.priority });
  }
  for (const { card, priority } of waiting.sort(
    (a, b) => a.priority - b.priority,
  )) {
    // Leave capacity for newly visible images even on a slow connection.
    const lane = card.lane;
    const limit = (priority ? preloadLimit : visibleLimit)[lane];
    if (transfers[lane] >= limit) {
      // Earlier visible transfers can fill every slot before a short scroll.
      // Free only as many slots as the new viewport currently needs.
      if (!priority) background[lane].pop()?.release();
      continue;
    }
    const transfer = card.transfer;
    card.transfer = undefined;
    transfers[lane]++;
    card.running = transfer;
    transfer(!priority).finally(() => {
      if (card.running === transfer) card.running = undefined;
      transfers[lane]--;
      if (cards.size) schedule();
    });
  }
}

export function observeCatalogImage(element, lookup, clear) {
  const card = {
    box: element.closest(".cg-card") || element,
    lookup,
    release() {
      if (!this.controller) return;
      this.controller.abort();
      this.controller = this.transfer = this.running = undefined;
      clear();
    },
  };
  if (!cards.size) {
    direction = 0;
    lastY = scrollY;
    // A reorder or a collapsing panel can move cards without a scroll.
    if (globalThis.IntersectionObserver)
      observer = new IntersectionObserver(schedule);
    document.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", schedule);
  }
  observer?.observe(element);
  cards.add(card);
  schedule();
  return () => {
    observer?.unobserve(element);
    cards.delete(card);
    card.controller?.abort();
    if (cards.size) return;
    observer?.disconnect();
    observer = undefined;
    document.removeEventListener("scroll", schedule, true);
    window.removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", schedule);
    unschedule();
  };
}

// Use the card's actual image for cross-origin cuts. A separate preloader
// could download a no-store URL twice or require CORS where <img> works.
export function showCatalogImage(img, signal, visible, show) {
  if (!img || signal.aborted) return;
  img.fetchPriority = visible ? "high" : "low";
  return new Promise((resolve) => {
    function done() {
      clearTimeout(timeout);
      img.removeEventListener("load", loaded);
      img.removeEventListener("error", done);
      signal.removeEventListener("abort", done);
      resolve();
    }
    function loaded() {
      if (!img.decode) return done();
      img.decode().then(done, done);
    }
    const timeout = setTimeout(done, 20000);
    signal.addEventListener("abort", done, { once: true });
    img.addEventListener("load", loaded, { once: true });
    img.addEventListener("error", done, { once: true });
    show();
  });
}
