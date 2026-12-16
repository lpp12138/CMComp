import { usePreview } from "./ImagePreview.jsx";
import { useMenuImage } from "./menuCache.js";
import { tr, language } from "./i18n.js";
import { activeEvent } from "./events.js";
import React, { Fragment, useRef, useState } from "react";
import { ChevronDown, Heart, MapPin, ShoppingBag } from "lucide-react";
import { swatches } from "./circle.js";
import { locate } from "./layout.js";
import "./cataloggrid.css";

function locationLabel(b, placement) {
  const p = activeEvent() === "C109" ? locate(b) : null;
  if (p?.corporate) return tr("企业") + " · " + p.hall + " " + p.code;
  if (!p || language === "en")
    return [
      language === "en" ? "Day " + b.day : b.day + "日目",
      b.hall,
      b.space,
    ].join(" ");
  const area = (placement ? p.hall : p.hall[0]).replace("东", "東");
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

function Cut({ src, name, menu = false }) {
  const ref = useRef(null);
  const poster = useMenuImage(menu ? src : undefined, ref);
  const [failed, fail] = useState(false);
  return src && !failed ? (
    <img
      ref={ref}
      src={menu ? poster : src}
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
      onClick={() => enlarge(b, [src], 0, "社团 PR")}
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
  placement = false,
}) {
  const enlarge = usePreview();
  const purchases = new Set(items.map((i) => i.boothId));
  return (
    <div className={"cg-wrap cg-" + size + (placement ? " cg-placement" : "")}>
      <div className="cg-grid">
        {rows.map((b) => {
          const space = locationLabel(b, placement);
          const menu = !b.thumbnailUrl && !!b.imageUrl;
          const images = [
            b.thumbnailUrl || b.imageUrl,
            b.secondThumbnailUrl,
          ].filter(Boolean);
          const double = b.secondThumbnailUrl || /ab$/i.test(b.space);
          const color = b.marked && swatches[b.color];
          return (
            <Fragment key={b.id}>
              <article
                data-cut-id={b.id}
                className={"cg-card" + (double ? " cg-double" : "")}
                style={color ? { "--cg-color": color } : undefined}
              >
                <div className="cg-images">
                  {images.length ? (
                    images.map((src, i) => (
                      <button
                        type="button"
                        className="cg-zoom"
                        key={i + src}
                        aria-label={
                          tr(menu ? "放大品书" : "放大社团头图") +
                          " · " +
                          b.name +
                          (images.length > 1 ? " " + (i + 1) : "")
                        }
                        onClick={(e) =>
                          e.currentTarget.querySelector("img")
                            ? enlarge(
                                b,
                                images,
                                i,
                                menu ? "品书原图" : "社团头图",
                              )
                            : onOpen(b)
                        }
                      >
                        <Cut src={src} name={b.name} menu={menu} />
                      </button>
                    ))
                  ) : (
                    <button
                      type="button"
                      className="cg-fallback"
                      onClick={() => onOpen(b)}
                      aria-label={tr("查看摊位详情") + " · " + b.name}
                    >
                      {Array.from(b.name)[0]}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="cg-open"
                  aria-label={space + " " + b.name}
                  title={b.name}
                  onClick={() => onOpen(b)}
                >
                  <span className="cg-space">{space}</span>
                  <span className="cg-name">{b.name}</span>
                </button>
                {!readOnly && (
                  <div className="cg-mark">
                    <button
                      type="button"
                      title={(b.marked ? "取消星标 " : "星标 ") + b.name}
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
                    className="cg-locate"
                    type="button"
                    aria-label={tr("在地图定位") + " · " + space + " " + b.name}
                    title={"在地图定位 " + b.name}
                    onClick={() => onLocate(b)}
                  >
                    <MapPin />
                    {placement && <span>{tr("定位")}</span>}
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
    </div>
  );
}
