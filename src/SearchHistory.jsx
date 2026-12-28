import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, History } from "lucide-react";
import { tr } from "./i18n.js";
import {
  recentSearches,
  forgetSearch,
  saveSearch,
  watchSearchHistory,
} from "./searchHistory.js";
import "./searchHistory.css";
export { saveSearch };

// Keep the popover outside the map's clipped canvas and the directory form.
export function SearchHistory({ onPick }) {
  const anchor = useRef(null);
  const popup = useRef(null);
  const [items, setItems] = useState([]);
  const [position, place] = useState(null);
  const open = !!items.length;
  function remove(item, index) {
    const remaining = forgetSearch(item);
    if (!remaining) return;
    const buttons = popup.current.querySelectorAll(".recent-pick + button");
    const neighbor =
      remaining.length && (buttons[index + 1] || buttons[index - 1]);
    (neighbor || anchor.current.previousElementSibling).focus();
    setItems(remaining);
  }
  useEffect(() => {
    const input = anchor.current.previousElementSibling;
    function show() {
      setItems(recentSearches());
    }
    function hide() {
      setItems([]);
    }
    function keydown(e) {
      if (e.isComposing) return;
      if (e.key === "Enter") hide();
      if (e.key === "ArrowDown" && popup.current) {
        e.preventDefault();
        popup.current.querySelector(".recent-pick")?.focus();
      }
    }
    input.addEventListener("focus", show);
    input.addEventListener("click", show);
    input.addEventListener("input", hide);
    input.addEventListener("keydown", keydown);
    return () => {
      input.removeEventListener("focus", show);
      input.removeEventListener("click", show);
      input.removeEventListener("input", hide);
      input.removeEventListener("keydown", keydown);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const input = anchor.current.previousElementSibling;
    // A blur can save a query while the user is clicking a suggestion.
    // Keep that target stable until the next focus.
    const stop = watchSearchHistory((added) => {
      if (!added) setItems(recentSearches());
    });
    const viewport = window.visualViewport;
    function align() {
      const rect = input.getBoundingClientRect();
      const header = document.querySelector(".directory-header");
      const top = Math.max(
        viewport?.offsetTop || 0,
        header && getComputedStyle(header).position === "sticky"
          ? header.getBoundingClientRect().bottom
          : 0,
      );
      if (header && rect.bottom <= top) {
        setItems([]);
        return;
      }
      const width = Math.min(360, innerWidth - 16, Math.max(rect.width, 280));
      const bottom =
        (viewport?.offsetTop || 0) + (viewport?.height || innerHeight);
      const below = bottom - rect.bottom - 12;
      const above = rect.top - top - 12;
      const flip = below < 150 && above > below;
      place({
        width,
        left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)),
        ...(flip
          ? { bottom: innerHeight - rect.top + 4 }
          : { top: rect.bottom + 4 }),
        maxHeight: Math.max(0, Math.min(320, flip ? above : below)),
      });
    }
    function outside(e) {
      if (e.target !== input && !popup.current?.contains(e.target))
        setItems([]);
    }
    function escape(e) {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      if (popup.current?.contains(e.target)) input.focus();
      setItems([]);
    }
    align();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("scroll", align, true);
    window.addEventListener("resize", align);
    viewport?.addEventListener("resize", align);
    return () => {
      stop();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("scroll", align, true);
      window.removeEventListener("resize", align);
      viewport?.removeEventListener("resize", align);
    };
  }, [open]);
  return (
    <>
      <span ref={anchor} hidden />
      {open &&
        position &&
        createPortal(
          <section
            ref={popup}
            className="recent-searches"
            style={position}
            aria-label={tr("最近搜索")}
          >
            <header>
              <History size={15} />
              {tr("最近搜索")}
              <button type="button" onClick={() => remove()}>
                {tr("清空")}
              </button>
            </header>
            {items.map((item, index) => {
              const { query, day } = item;
              const label = day ? "Day " + day : tr("全部");
              return (
                <div key={day + ":" + query}>
                  <button
                    className="recent-pick"
                    type="button"
                    onClick={() => {
                      setItems([]);
                      saveSearch(query, day);
                      onPick(query, day);
                    }}
                  >
                    <span>{query}</span>
                    <small>{label}</small>
                  </button>
                  <button
                    type="button"
                    aria-label={tr("删除搜索记录") + " " + query + " " + label}
                    onClick={() => remove(item, index)}
                  >
                    <X size={15} />
                  </button>
                </div>
              );
            })}
          </section>,
          document.body,
        )}
    </>
  );
}
