import React, { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkPlus, Trash2, X } from "lucide-react";
import { tr } from "./i18n.js";

function read(key) {
  const list = JSON.parse(localStorage.getItem(key) || "[]");
  if (!Array.isArray(list)) throw Error("Invalid bookmarks");
  return list.filter(
    (b) =>
      typeof b?.id === "string" &&
      typeof b.name === "string" &&
      typeof b.key === "string" &&
      typeof b.query === "string" &&
      b.filter &&
      typeof b.filter === "object" &&
      Number.isInteger(b.day),
  );
}

export default function DirectoryBookmarks({
  storageKey,
  capture,
  jump,
  disabled,
}) {
  const dialog = useRef(null);
  const toolbar = useRef(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) dialog.current.showModal();
  }, [open]);
  const [marks, setMarks] = useState([]);
  const [floating, float] = useState(false);
  const [message, say] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const refresh = () => {
      try {
        setMarks(read(storageKey));
        setError("");
      } catch {
        setError(tr("无法读取书签"));
      }
    };
    refresh();
    window.addEventListener("storage", refresh);
    const node = toolbar.current;
    const observer = new IntersectionObserver(() => {
      const away = node.getBoundingClientRect().bottom < 1;
      if (away) {
        node.style.width =
          Math.round(node.getBoundingClientRect().width) + "px";
        node.style.height = node.offsetHeight + "px";
      } else {
        node.style.width = "";
        node.style.height = "";
      }
      float(away);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.removeEventListener("storage", refresh);
    };
  }, [storageKey]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => say(""), 2800);
    return () => clearTimeout(timer);
  }, [message]);
  function write(transform) {
    try {
      const next = transform(read(storageKey));
      localStorage.setItem(storageKey, JSON.stringify(next));
      setMarks(next);
      setError("");
      return true;
    } catch {
      setError(tr("无法保存书签，请检查本机存储"));
      return false;
    }
  }
  function add() {
    const mark = capture();
    if (!mark) return say(tr("当前没有可添加的社团"));
    if (write((list) => [mark, ...list.filter((b) => b.key !== mark.key)]))
      say(tr("已添加书签") + " · " + mark.name);
  }
  return (
    <>
      <div ref={toolbar} className="db-slot">
        <div className={"db-tools" + (floating ? " db-floating" : "")}>
          <button
            type="button"
            onClick={add}
            disabled={disabled}
            title={tr("添加书签")}
            aria-label={tr("添加书签")}
          >
            <BookmarkPlus size={18} />
            <span>{tr("添加书签")}</span>
          </button>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
            title={tr("跳转书签")}
            aria-label={tr("跳转书签")}
          >
            <Bookmark size={18} />
            <span>{tr("跳转书签")}</span>
            {marks.length > 0 && <small>{marks.length}</small>}
          </button>
        </div>
      </div>
      {(message || error) && (
        <div role="status" className="db-toast">
          {error || message}
        </div>
      )}
      {open && (
        <dialog
          onClose={() => setOpen(false)}
          className="db-dialog"
          ref={dialog}
          aria-label={tr("跳转书签")}
        >
          <div className="db-title">
            <h2>{tr("跳转书签")}</h2>
            <button
              type="button"
              aria-label={tr("关闭")}
              onClick={() => dialog.current.close()}
            >
              <X size={18} />
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {!marks.length && (
            <p>{tr("浏览到想保留的位置，点击「添加书签」。")}</p>
          )}
          {marks.map((b) => (
            <div className="db-row" key={b.key}>
              <button
                type="button"
                className="db-jump"
                onClick={() => {
                  dialog.current.close();
                  jump(b);
                }}
              >
                <strong>{b.name}</strong>
                <small>
                  {b.location}
                  {b.query && " · " + b.query}
                </small>
              </button>
              <button
                type="button"
                aria-label={tr("删除书签") + " " + b.name}
                onClick={(e) => {
                  const next =
                    e.currentTarget.parentElement.nextElementSibling?.querySelector(
                      "button",
                    ) || dialog.current.querySelector(".db-title button");
                  if (write((list) => list.filter((m) => m.key !== b.key)))
                    next.focus();
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </dialog>
      )}
    </>
  );
}
