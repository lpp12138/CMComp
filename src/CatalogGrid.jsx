import { usePreview } from "./ImagePreview.jsx";
import { useMenuImage } from "./menuCache.js";
import { observeCatalogImage, showCatalogImage } from "./catalogImages.js";
import { tr, language } from "./i18n.js";
import { activeEvent } from "./events.js";
import React, { memo, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Heart, MapPin, ShoppingBag } from "lucide-react";
import { swatches } from "./circle.js";
import { locate } from "./layout.js";
import "./cataloggrid.css";
import { doubleDesk, useCatalogWindow } from "./useCatalogWindow.js";

function locationLabel(b, placement, language) {
  const p = activeEvent() === "C109" ? locate(b) : null;
  if (p?.corporate) return tr("企业") + " · " + p.hall + " " + p.code;
  if (language === "ko") return [b.day + "일차", b.hall, b.space].join(" ");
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

function Cut({ src, menu = false }) {
  const ref = useRef(null);
  const poster = useMenuImage(src, ref, menu, { releaseDistant: true });
  const [loaded, setLoaded] = useState();
  const [failed, fail] = useState(false);
  return src && !failed ? (
    <img
      ref={ref}
      className={poster && loaded === poster ? undefined : "cg-loading"}
      onLoad={() => setLoaded(poster)}
      src={poster}
      alt=""
      loading={/^(?:https?|blob):/i.test(src) ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => fail(true)}
    />
  ) : (
    <span className="cg-fallback cut-error">{tr("加载失败")}</span>
  );
}

const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
const gridKeys = arrows.join(" ");

function browseCards(e) {
  if (
    e.defaultPrevented ||
    e.nativeEvent.isComposing ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    !arrows.includes(e.key) ||
    !e.target.matches(".cg-open, .cg-pr") ||
    e.target.closest("dialog, [role=dialog]")
  )
    return;

  const card = e.target.closest(".cg-card");
  const step =
    e.key === "ArrowLeft" || e.key === "ArrowUp"
      ? "previousElementSibling"
      : "nextElementSibling";
  const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
  const origin = vertical && card.getBoundingClientRect();
  let next,
    row,
    distance = Infinity;
  // Flex rows can include double desks, PR and loading slots. Measure only
  // the neighboring row, even when thousands of cards have been appended.
  for (let el = card[step]; el; el = el[step]) {
    if (!el.classList.contains("cg-card")) break;
    if (el.classList.contains("cg-placeholder")) continue;
    if (!vertical) {
      next = el;
      break;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top === origin.top) continue;
    row ??= rect.top;
    if (rect.top !== row) break;
    const x = origin.left + origin.width / 2;
    const gap = Math.max(rect.left - x, x - rect.right, 0);
    if (gap < distance) {
      next = el;
      distance = gap;
      if (!gap) break;
    }
  }
  if (!next) return;
  e.preventDefault();
  const target = next.matches(".cg-pr") ? next : next.querySelector(".cg-open");
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
}

const Promotion = memo(function Promotion({
  name,
  index,
  actions,
  src,
  enlarge,
  number,
  total,
}) {
  const [failed, fail] = useState(false);
  const ref = useRef(null);
  React.useEffect(() => {
    if (failed) return;
    const image = ref.current;
    // PRs are remote display-only images. Share the poster slots without
    // persisting the URLs or competing with the primary cut transfers.
    const clear = () => image.removeAttribute("src");
    const stop = observeCatalogImage(
      image,
      (signal, enqueue) => {
        enqueue("poster", (visible) =>
          showCatalogImage(image, signal, visible, () => {
            image.src = src;
          }),
        );
      },
      clear,
    );
    return () => {
      stop();
      clear();
    };
  }, [src, failed]);
  const position = tr("第 {n} 张，共 {total} 张")
    .replace("{n}", number)
    .replace("{total}", total);
  const action = failed ? tr("重试") + " PR" : tr("放大社团 PR");
  // Keep the slot when a late image fails so subsequent rows stay in place.
  return (
    <button
      type="button"
      className="cg-card cg-pr"
      aria-keyshortcuts={gridKeys}
      onClick={() =>
        failed ? fail(false) : enlarge(actions.current.rows[index], [src], 0, "社团 PR")
      }
      aria-label={action + " " + name + " · " + position}
    >
      <span className="cg-images">
        {failed ? (
          <span className="cg-fallback">PR</span>
        ) : (
          <img
            ref={ref}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => fail(true)}
          />
        )}
      </span>
      <span className="cg-name">{name}</span>
      <span className="cg-space">
        {failed ? tr("社团 PR") + " · " + tr("重试") : tr("社团 PR · 点击放大")}
      </span>
    </button>
  );
});

// Results may be reconstructed on every search, even for unchanged booths.
// Memoize only display fields. Resolve clicks against the committed rows so
// edits still receive the complete, current record and the latest callbacks.
const Card = memo(function Card({
  actions,
  index,
  placement,
  language,
  readOnly,
  editable,
  edge,
  purchased,
  ...b
}) {
  const space = locationLabel(b, placement, language);
  const menu = !b.thumbnailUrl && !!b.imageUrl;
  const images = [b.thumbnailUrl || b.imageUrl, b.secondThumbnailUrl].filter(
    Boolean,
  );
  const double = doubleDesk(b);
  const color = b.marked && swatches[b.color];
  const statusId = useId();
  return (
    <article
      data-cut-id={b.id}
      data-web-id={b.webId}
      data-feed-edge={edge || undefined}
      className={"cg-card cg-booth" + (double ? " cg-double" : "")}
      style={color ? { "--cg-color": color } : undefined}
    >
      <button
        type="button"
        className="cg-open"
        aria-keyshortcuts={gridKeys}
        aria-label={space + " " + b.name}
        aria-describedby={statusId}
        title={b.name}
        onClick={() => actions.current.onOpen(actions.current.rows[index])}
      >
        <span className="cg-images">
          {images.length ? (
            images.map((src, i) => (
              <Cut key={i + src} src={src} menu={menu} />
            ))
          ) : (
            <span className="cg-fallback">{Array.from(b.name)[0]}</span>
          )}
          <span className="directory-cut-status" id={statusId} />
        </span>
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
            onClick={() => actions.current.star(actions.current.rows[index])}
          >
            {b.syncing ? (
              "…"
            ) : (
              <Heart fill={b.marked ? "currentColor" : "none"} />
            )}
          </button>
          {editable && (
            <button
              type="button"
              title={"编辑收藏 " + b.name}
              onClick={() =>
                actions.current.onFavorite(actions.current.rows[index])
              }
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
          onClick={() => actions.current.onLocate(actions.current.rows[index])}
        >
          <MapPin />
          {placement && <span>{tr("定位")}</span>}
        </button>
        {!readOnly && (
          <button
            type="button"
            className={purchased ? "cg-purchased" : ""}
            title={"添加物品 " + b.name}
            onClick={() => actions.current.onAdd(actions.current.rows[index])}
          >
            <ShoppingBag />
          </button>
        )}
      </div>
    </article>
  );
});

export default function CatalogGrid({
  rows,
  positionRef,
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
  edge,
  pendingAt = -1,
}) {
  const enlarge = usePreview();
  const actions = useRef(null);
  useLayoutEffect(() => {
    actions.current = { rows, onOpen, onLocate, onAdd, onFavorite, star };
  });
  const purchases = useMemo(
    () => new Set(items.map((i) => i.boothId)),
    [items],
  );
  const { grid, entries, style, truncated } = useCatalogWindow(
    rows,
    size,
    placement,
    prCount,
    pendingAt,
    positionRef,
  );
  return (
    <div className={"cg-wrap cg-" + size + (placement ? " cg-placement" : "")}>
      <div
        ref={grid}
        style={style}
        className={
          "cg-grid" +
          (style ? " cg-window" : "") +
          (truncated ? " cg-truncated" : "")
        }
        onKeyDown={browseCards}
      >
        {entries.map(({ index, pr, spacer }) => {
          if (spacer !== undefined)
            return (
              <div
                key="window-gap"
                aria-hidden="true"
                style={{ flexBasis: "100%", height: spacer }}
              />
            );
          if (index < 0)
            return (
              <div
                key={"pending-" + pr}
                className="cg-card cg-placeholder"
                aria-hidden="true"
              >
                <span className="cg-images cg-loading" />
              </div>
            );
          const b = rows[index];
          if (pr >= 0)
            return (
              <Promotion
                key={JSON.stringify([b.id, pr, b.pr[pr]])}
                actions={actions}
                index={index}
                name={b.name}
                language={language}
                src={b.pr[pr]}
                number={pr + 1}
                total={Math.min(b.pr.length, prCount)}
                enlarge={enlarge}
              />
            );
          return (
            <Card
              key={"booth-" + b.id}
              actions={actions}
              index={index}
              placement={placement}
              language={language}
              readOnly={readOnly}
              editable={!!onFavorite}
              edge={b.id === edge}
              purchased={purchases.has(b.id)}
              id={b.id}
              webId={b.webId}
              day={b.day}
              hall={b.hall}
              space={b.space}
              name={b.name}
              marked={b.marked}
              syncing={b.syncing}
              color={b.color}
              thumbnailUrl={b.thumbnailUrl}
              secondThumbnailUrl={b.secondThumbnailUrl}
              imageUrl={b.imageUrl}
            />
          );
        })}
      </div>
    </div>
  );
}
