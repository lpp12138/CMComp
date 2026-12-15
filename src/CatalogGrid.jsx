import { tr, language } from "./i18n.js";
import { activeEvent } from "./events.js";
import React, { Fragment, useRef, useState } from "react";
import { ChevronDown, Heart, MapPin, ShoppingBag, X } from "lucide-react";
import { swatches } from "./circle.js";
import { locate } from "./layout.js";
import "./cataloggrid.css";

function locationLabel(b) {
  const p = activeEvent() === "C109" ? locate(b) : null;
  if (p?.corporate) return tr("企业") + " · " + p.hall + " " + p.code;
  if (!p || language === "en")
    return [
      language === "en" ? "Day " + b.day : b.day + "日目",
      b.hall,
      b.space,
    ].join(" ");
  const area = p.hall[0].replace("东", "東");
  return (
    b.day +
    "日目 " +
    area +
    "「" +
    p.block +
    "」" +
    String(p.n).padStart(2, "0") +
    p.side
  );
}

function Cut({ src, name }) {
  const [failed, fail] = useState(false);
  return src && !failed ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => fail(true)}
    />
  ) : (
    <span className="cg-fallback">{Array.from(name)[0]}</span>
  );
}

function Promotion({ b, src, enlarge }) {
  const [failed, fail] = useState(false);
  if (failed) return null;
  return (
    <button
      type="button"
      className="cg-card cg-pr"
      onClick={() => enlarge({ src, name: b.name })}
      aria-label={"放大社团 PR " + b.name}
    >
      <span className="cg-images">
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => fail(true)}
        />
      </span>
      <span className="cg-name">{b.name}</span>
      <span className="cg-space">社团 PR · 点击放大</span>
    </button>
  );
}

export default function CatalogGrid({
  rows,
  items = [],
  onOpen,
  onLocate,
  onAdd,
  star,
  readOnly,
  onFavorite,
  size = "large",
  prCount = 3,
}) {
  const [preview, setPreview] = useState(null);
  const dialog = useRef(null);
  const purchases = new Set(items.map((i) => i.boothId));
  function enlarge(photo) {
    setPreview(photo);
    dialog.current.showModal();
  }
  return (
    <div className={"cg-wrap cg-" + size}>
      <div className="cg-grid">
        {rows.map((b) => {
          const space = locationLabel(b);
          const double = b.secondThumbnailUrl || /ab$/i.test(b.space);
          const color = b.marked && swatches[b.color];
          return (
            <Fragment key={b.id}>
              <article
                data-cut-id={b.id}
                className={"cg-card" + (double ? " cg-double" : "")}
                style={color ? { "--cg-color": color } : undefined}
              >
                <button
                  type="button"
                  className="cg-open"
                  aria-label={space + " " + b.name}
                  title={b.name}
                  onClick={() => onOpen(b)}
                >
                  <span className="cg-images">
                    <Cut
                      key={b.thumbnailUrl || b.imageUrl || "blank"}
                      src={b.thumbnailUrl || b.imageUrl}
                      name={b.name}
                    />
                    {b.secondThumbnailUrl && (
                      <Cut
                        key={"right-" + b.secondThumbnailUrl}
                        src={b.secondThumbnailUrl}
                        name={b.name}
                      />
                    )}
                  </span>
                  <span className="cg-space">{space}</span>
                  <span className="cg-name">{b.name}</span>
                </button>
                {!readOnly && (
                  <div className="cg-mark">
                    <button
                      type="button"
                      title={(b.marked ? "取消星标 " : "星标 ") + b.name}
                      disabled={b.syncing}
                      aria-busy={!!b.syncing}
                      aria-pressed={!!b.marked}
                      onClick={() => star(b)}
                    >
                      {b.syncing ? (
                        "…"
                      ) : (
                        <Heart fill={b.marked ? "currentColor" : "none"} />
                      )}
                    </button>
                    {onFavorite && (
                      <button
                        type="button"
                        title={"编辑收藏 " + b.name}
                        onClick={() => onFavorite(b)}
                      >
                        <ChevronDown />
                      </button>
                    )}
                  </div>
                )}
                <div className="cg-actions">
                  <button
                    type="button"
                    title={"在地图定位 " + b.name}
                    onClick={() => onLocate(b)}
                  >
                    <MapPin />
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className={purchases.has(b.id) ? "cg-purchased" : ""}
                      title={"添加物品 " + b.name}
                      onClick={() => onAdd(b)}
                    >
                      <ShoppingBag />
                    </button>
                  )}
                </div>
              </article>
              {b.pr?.slice(0, prCount).map((src, index) => (
                <Promotion
                  key={index + src}
                  b={b}
                  src={src}
                  enlarge={enlarge}
                />
              ))}
            </Fragment>
          );
        })}
      </div>
      <dialog
        className="cg-preview"
        ref={dialog}
        onClose={() => setPreview(null)}
        aria-label="社团 PR"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div>
          <strong>{preview?.name}</strong>
          <button
            type="button"
            aria-label="关闭宣传图"
            onClick={() => dialog.current.close()}
          >
            <X />
          </button>
        </div>
        {preview && (
          <img
            src={preview.src}
            alt={preview.name + " 社团 PR"}
            referrerPolicy="no-referrer"
          />
        )}
      </dialog>
    </div>
  );
}
