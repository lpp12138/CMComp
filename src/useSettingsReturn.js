import { useLayoutEffect, useRef } from "react";

const rows = "main [data-settings-id]";

function sidebar() {
  const list = document.querySelector("#map-list .rows");
  return list && list.scrollHeight > list.clientHeight ? list : null;
}

function capture() {
  // Readers, the directory and the virtual menu grid own their bookmarks.
  if (document.querySelector("[data-virtual-menu]")) return;
  const entries = document.querySelectorAll(rows);
  if (!entries.length) return;
  const pane = sidebar();
  const top = pane?.getBoundingClientRect().top ?? 0;
  const anchor = Array.from(entries).find((node) => {
    const rect = node.getBoundingClientRect();
    return rect.bottom > top && rect.top < window.innerHeight;
  });
  const bounds = anchor?.getBoundingClientRect();
  return {
    y: window.scrollY,
    inside: pane?.scrollTop ?? 0,
    id: anchor?.dataset.settingsId,
    index: Number(anchor?.dataset.settingsIndex),
    offset: bounds && bounds.top - top,
    height: bounds?.height,
  };
}

function restore(saved) {
  const pane = sidebar();
  window.scrollTo({ top: saved.y, behavior: "instant" });
  if (pane) pane.scrollTop = saved.inside;
  if (!saved.id || !(saved.inside || saved.y)) return;
  const list = document.querySelector("#map-list .rows");
  const estimate = Number(list?.dataset.estimatedHeight);
  let frame;
  function align(attempt) {
    const anchor = document.querySelector(
      `main [data-settings-id="${CSS.escape(saved.id)}"]`,
    );
    const top = pane?.getBoundingClientRect().top ?? 0;
    if (anchor) {
      const bounds = anchor.getBoundingClientRect();
      // A more compact layout can shrink the row past its old reading point.
      // Preserve the same fraction in that case so the row remains visible.
      const offset =
        -saved.offset >= bounds.height && saved.height
          ? saved.offset * (bounds.height / saved.height)
          : saved.offset;
      const delta = bounds.top - top - offset;
      if (pane) pane.scrollTop += delta;
      else window.scrollBy({ top: delta, behavior: "instant" });
    } else if (estimate && attempt < 5) {
      // Wait for the map sidebar to mount the requested virtual window.
      frame = requestAnimationFrame(() => align(attempt + 1));
    }
  }
  if (estimate) {
    const index = saved.index;
    if (index >= 0) {
      const y = estimate * index - saved.offset;
      if (pane) pane.scrollTop = y;
      else
        window.scrollBy({
          top: list.getBoundingClientRect().top + y,
          behavior: "instant",
        });
    }
  }
  align(0);
  return () => cancelAnimationFrame(frame);
}

export function useSettingsReturn(page, go) {
  const origin = useRef();
  useLayoutEffect(() => {
    if (page === 4) return;
    const saved = origin.current;
    origin.current = null;
    if (saved?.back && saved.page === page && saved.position)
      return restore(saved.position);
  }, [page]);
  return {
    rememberPage() {
      if (page !== 4) origin.current = { page, position: capture() };
    },
    back() {
      const saved = origin.current;
      if (saved) saved.back = true;
      go(saved?.page ?? 0);
    },
  };
}
