import { afterRead, readable, readerIndex } from "./menuQueue.js";
import { companyId, companyMapUrl } from "./companyArt.js";
import { hasSeenMenu, loadMenuSeen, menuVersion } from "./menuSeen.js";
import { locate } from "./layout.js";
import { publicLink } from "./circle.js";
import { useMenuImage, cacheMenuImage } from "./menuCache.js";
import { tr } from "./i18n.js";
import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LocateFixed,
  Plus,
  BookOpen,
  ZoomIn,
} from "lucide-react";
import { fetchVisibleCuts, missingVisibleCut } from "./useVisibleCuts.js";
import { socialDisplayLinks, socialLinks } from "./social.js";
import { MenuZoom } from "./MenuZoom.jsx";
import { readerPreferences } from "./menuReaderPreferences.js";
import "./menu-reader.css";

function saved(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Reading can continue in an ephemeral browser session. */
  }
}

function Picture({ src, alt, menu = false, recoveries, boothId }) {
  const ref = useRef(null);
  const poster = useMenuImage(src, ref, menu);
  const [broken, fail] = useState(null);
  // A successful zoom load also repairs a failed inline copy, but only for
  // the same booth and URL. Do not re-render other cards on every image load.
  useLayoutEffect(() => {
    if (!recoveries || broken !== src) return;
    const pending = recoveries.current;
    pending.set(boothId, (url) => {
      if (url === src) fail(null);
    });
    return () => pending.delete(boothId);
  }, [recoveries, boothId, src, broken]);
  if (broken === src) return <span>图片无法加载</span>;
  return (
    <img
      ref={ref}
      src={poster}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => fail(src)}
    />
  );
}

export function SocialLinks({
  b,
  includeMenu = false,
  includeCircle = false,
  children,
}) {
  const links = socialLinks(b);
  if (includeMenu && publicLink(b.menuUrl))
    links.unshift({ label: tr("品书原帖"), href: b.menuUrl });
  if (includeCircle && (!b.corporate || b.boothId)) {
    const href = b.webId
      ? "https://webcatalog.circle.ms/circle/" + encodeURIComponent(b.webId)
      : b.circleUrl;
    if (
      /^https?:\/\//i.test(href) &&
      URL.canParse(href) &&
      !links.some((link) => link.href === href)
    )
      links.push({ label: "Circle.ms", href });
  }
  if (!links.length && !children) return null;
  return (
    <span className="mr-links">
      {socialDisplayLinks(links).map(({ label, href }) => (
        <a key={href} href={href} target="_blank" title={href} rel="noreferrer">
          {label}
          <ExternalLink size={13} />
        </a>
      ))}
      {children}
    </span>
  );
}

export function CompanyMapLink({ b, showSpace = false }) {
  const exact = companyId(b);
  return (
    <a
      className={showSpace ? "mr-space" : undefined}
      href={companyMapUrl(b)}
      target="_blank"
      rel="noreferrer"
      title={tr(exact ? "地图定位" : "官方企业手册 ↗")}
    >
      <LocateFixed size={16} />
      {showSpace &&
        (b.hall || b.space) &&
        [b.hall, b.space].filter(Boolean).join(" ")}
      {(!showSpace || !exact || (!b.hall && !b.space)) &&
        tr(exact ? "定位" : "场馆资料 ↗")}
    </a>
  );
}

const Story = memo(function Story({
  position,
  recoveries,
  booth: b,
  current,
  onOpen,
  socialCard,
  onAdd,
  onLocate,
  readOnly,
  seen,
  toggle,
  renderProgress,
  renderTeam,
  onBrowse,
  enlarge,
  renderItems,
  renderRemoval,
}) {
  const cuts = [b.thumbnailUrl, b.secondThumbnailUrl].filter(Boolean);
  const hasMenuLink = publicLink(b.menuUrl);

  return (
    <article className="mr-story" aria-label={b.name} aria-current={current}>
      <div className="mr-heading">
        {b.corporate && !locate(b) ? (
          <CompanyMapLink b={b} showSpace />
        ) : (
          <button
            type="button"
            className="mr-space"
            onClick={() => onLocate(b)}
            title="地图定位"
          >
            <LocateFixed />
            {b.hall} {b.space}
          </button>
        )}
        <button type="button" className="mr-name" onClick={() => onOpen(b)}>
          {b.name}
        </button>
        {!readOnly && renderRemoval?.(b)}
        {renderProgress ? (
          <div className="mr-team">{renderProgress(b)}</div>
        ) : (
          <button
            type="button"
            className="mr-seen"
            aria-pressed={seen}
            onClick={() => toggle(b.id)}
            title="切换已看状态（M）"
          >
            <Check />
            {seen ? "已看" : "标为已看"}
          </button>
        )}
      </div>
      <div className="mr-body">
        <button
          type="button"
          className={b.imageUrl ? "mr-poster" : "mr-cuts"}
          onClick={() => onOpen(b)}
          aria-label={tr("查看摊位详情") + " " + b.name}
        >
          {b.imageUrl ? (
            <Picture
              menu
              src={b.imageUrl}
              alt={b.name + " 品书"}
              recoveries={recoveries}
              boothId={b.id}
            />
          ) : (
            <>
              {cuts.length > 0 && (
                <span>
                  {cuts.map((url, i) => (
                    <Picture
                      src={url}
                      key={i}
                      alt={b.name + " 社团图 " + (i + 1)}
                    />
                  ))}
                </span>
              )}
              <small>
                {hasMenuLink ? "可前往原帖查看品书" : "暂未收录品书"}
              </small>
            </>
          )}
        </button>
        <div className="mr-info">
          {b.author && <strong>{b.author}</strong>}
          {b.note && <p className="mr-note">{b.note}</p>}
          {b.description && <p>{b.description}</p>}
          <div className="mr-links">
            {b.imageUrl && (
              <button
                type="button"
                className="mr-enlarge"
                onClick={() => enlarge(position)}
                aria-label={tr("放大品书") + " " + b.name}
              >
                <ZoomIn />
                放大品书
              </button>
            )}
            {hasMenuLink && (
              <a href={b.menuUrl} target="_blank" rel="noreferrer">
                品书原帖
                <ExternalLink />
              </a>
            )}
            <SocialLinks b={socialCard ? socialCard(b) : b} />
          </div>
          {onBrowse && !b.corporate && (
            <button
              type="button"
              className="mr-browse"
              onClick={() => onBrowse(b)}
            >
              <BookOpen size={16} />
              社团浏览器
            </button>
          )}
          {renderTeam?.(b)}
          {renderItems?.(b)}
          <div className="mr-actions">
            <button type="button" onClick={() => onOpen(b)}>
              摊位详情
            </button>
            {!readOnly && (
              <button
                className="primary"
                type="button"
                onClick={() => onAdd(b)}
              >
                <Plus />
                添加物品
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
});

export default function MenuReader({ booths, scope = "personal", ...props }) {
  if (!booths.length) return null;
  const storageKey = "cmcomp.reader." + scope + "." + booths[0].day;
  return (
    <Reader
      key={storageKey}
      storageKey={storageKey}
      booths={booths}
      {...props}
    />
  );
}

function readingLine(pane) {
  return Math.min(96, pane.clientHeight * 0.25);
}

// Keep the tracking line inside the same card, even if the new layout
// shortens that card by more than the gap to the next row.
function restoreOffset(pane, card, offset) {
  const line = readingLine(pane);
  return Math.max(0, Math.min(offset || 0, card.offsetHeight - line - 1));
}

function Reader({ booths, storageKey, ...props }) {
  const pane = useRef(null);
  const [{ resume, preload, fillCuts }] = useState(readerPreferences);
  // Keep layout restoration working during this visit even if resume is off.
  const position = useRef(null);
  const remember = useCallback(
    (anchor) => {
      if (resume) store(storageKey + ".anchor", anchor);
      else position.current = anchor;
    },
    [resume, storageKey],
  );
  const recoveries = useRef(new Map());
  const [seen, setSeen] = useState(() => loadMenuSeen(storageKey));
  const [unread, filter] = useState(
    () => !props.renderProgress && saved(storageKey + ".unread", false),
  );
  const [viewId, setViewId] = useState(null);
  useEffect(() => {
    if (!props.renderProgress) store(storageKey + ".unread", unread);
  }, [unread, storageKey, props.renderProgress]);
  const [cursor, setCursor] = useState(() =>
    resume ? saved(storageKey + ".cursor", null) : null,
  );
  const stories = useMemo(
    () => (unread ? booths.filter((b) => !hasSeenMenu(seen, b)) : booths),
    [booths, unread, seen],
  );
  const index = readerIndex(booths, stories, cursor);
  const count = useMemo(
    () => booths.reduce((n, b) => n + Number(hasSeenMenu(seen, b)), 0),
    [booths, seen],
  );
  const order = useMemo(
    () => JSON.stringify(stories.map((b) => b.id)),
    [stories],
  );

  // A live team update can reorder or remove the open booth. Never fall
  // back to another circle while someone is reading or adding an item.
  const zoomIndex =
    viewId == null
      ? -1
      : stories.findIndex((b) => b.id === viewId && readable(b));
  useEffect(() => {
    if (zoomIndex < 0) setViewId(null);
  }, [zoomIndex]);
  const current = stories[index];
  const afterUpdate = useRef(null);
  afterUpdate.current = props.onUpdated;
  const missingCut = !!(
    fillCuts &&
    props.onUpdated &&
    !props.renderProgress &&
    missingVisibleCut(current)
  );
  useEffect(() => {
    if (!missingCut || navigator.connection?.saveData || document.hidden)
      return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetchVisibleCuts([current], {
        query: current.name,
        signal: ctrl.signal,
      })
        .then(({ matched, enriched }) => {
          if (!ctrl.signal.aborted && (matched || enriched))
            return afterUpdate.current?.();
        })
        .catch(() => {
          // Missing thumbnails must not interrupt offline reading.
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [missingCut, current?.id, current?.space, current?.name, current?.day]);

  const src1 = stories[index + 1]?.imageUrl,
    src2 = stories[index - 1]?.imageUrl;
  useEffect(() => {
    if (!preload || navigator.connection?.saveData || document.hidden) return;
    const timer = setTimeout(() => {
      for (const url of new Set([src1, src2].filter(Boolean))) {
        if (/^https?:/i.test(url)) {
          void cacheMenuImage(url);
          continue;
        }
        const image = new Image();
        image.referrerPolicy = "no-referrer";
        image.decoding = "async";
        image.fetchPriority = "low";
        image.src = url;
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [preload, src1, src2]);
  const jump = useCallback(
    (i) => {
      if (!stories[i]) return;
      setCursor(stories[i].id);
      const node = pane.current;
      node.scrollTop = node.children[i].offsetTop;
    },
    [stories],
  );
  const enlarge = useCallback(
    (i) => {
      jump(i);
      setViewId(stories[i].id);
    },
    [jump, stories],
  );
  const toggle = useCallback(
    (id) => {
      const booth = stories.find((b) => b.id === id);
      if (!booth) return;
      const next = new Map(seen);
      if (hasSeenMenu(seen, booth)) next.delete(id);
      else next.set(id, menuVersion(booth));
      if (unread && next.has(id)) {
        const successor = afterRead(stories, id);
        // An old scroll offset may belong to a previous visit to the successor.
        remember(null);
        setCursor(successor);
      }
      setSeen(next);
      store(storageKey + ".seen", [...next]);
    },
    [seen, unread, stories, storageKey, remember],
  );

  // Follow the existing desk across filter changes and periodic team refreshes.
  useLayoutEffect(() => {
    const anchor = resume
      ? saved(storageKey + ".anchor", null)
      : position.current;
    jump(index);
    if (anchor?.id === stories[index]?.id && anchor?.id && anchor.offset > 0)
      pane.current.scrollTop += restoreOffset(
        pane.current,
        pane.current.children[index],
        anchor.offset,
      );
  }, [order]);
  useEffect(() => {
    if (resume && cursor != null) store(storageKey + ".cursor", cursor);
  }, [storageKey, cursor, resume]);

  // Rotation can turn two columns into one. The old pixel position may
  // then point at an unrelated booth, even before the resize callback.
  const dimensions = useRef({});
  useLayoutEffect(() => {
    const node = pane.current;
    function align() {
      const { clientWidth: width, clientHeight: height } = node;
      const last = dimensions.current;
      if (last.width === width && last.height === height) return;
      dimensions.current = { width, height };
      if (last.width == null || !stories[index]) return;
      const card = node.children[index];
      const anchor = resume
        ? saved(storageKey + ".anchor", null)
        : position.current;
      const offset = anchor?.id === stories[index].id ? anchor.offset : 0;
      node.scrollTop = card.offsetTop + restoreOffset(node, card, offset);
    }
    align();
    if (!globalThis.ResizeObserver) return;
    const observer = new ResizeObserver(align);
    observer.observe(node);
    return () => observer.disconnect();
  }, [index, stories, storageKey, resume]);

  function track() {
    const node = pane.current;
    if (!stories.length) return;
    if (
      globalThis.ResizeObserver &&
      (node.clientWidth !== dimensions.current.width ||
        node.clientHeight !== dimensions.current.height)
    )
      return;
    const anchor = node.scrollTop + readingLine(node);
    let first = 0,
      last = stories.length - 1;
    while (first < last) {
      const mid = Math.ceil((first + last) / 2);
      if (node.children[mid].offsetTop <= anchor) first = mid;
      else last = mid - 1;
    }
    // A short final row may hit the scroll limit before the reading line.
    const selected = node.children[index];
    const atEnd = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
    const top = node.children[first].offsetTop;
    if (selected.offsetTop === top || (atEnd && selected.offsetTop > top))
      first = index;
    else
      while (first && node.children[first - 1].offsetTop === top) first--;
    if (stories[first].id !== cursor) setCursor(stories[first].id);
    remember({
      id: stories[first].id,
      offset: node.scrollTop - node.children[first].offsetTop,
    });
  }
  useEffect(() => {
    function moveByKey(i) {
      if (!stories[i]) return;
      const focus = document.activeElement;
      jump(i);
      if (focus?.closest(".mr-story")?.parentElement !== pane.current) return;
      const card = pane.current.children[i];
      // Optional controls differ between booths. Never carry an action over
      // by position, since the same slot may perform a different operation.
      const action = [
        ".mr-space",
        ".mr-seen",
        ".mr-poster, .mr-cuts",
        ".mr-enlarge",
        ".mr-browse",
        ".mr-actions > button:first-child",
        ".mr-actions > .primary",
      ].find((selector) => focus.matches(selector));
      const target = action && card.querySelector(action);
      (target || card.querySelector(".mr-name")).focus({ preventScroll: true });
    }
    function handle(e) {
      if (
        !stories.length ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector("dialog[open]") ||
        e.target.closest?.(
          'input:not([type="checkbox"]),select,textarea,[contenteditable]',
        )
      )
        return;
      switch (e.key.toLowerCase()) {
        case "arrowleft":
        case "k":
          moveByKey(index - 1);
          break;
        case "arrowright":
        case "j":
          moveByKey(index + 1);
          break;
        case "m":
          if (props.renderProgress) return;
          if (!e.repeat) toggle(stories[index].id);
          break;
        default:
          return;
      }
      e.preventDefault();
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });

  return (
    <section className="menu-reader" aria-label="连续浏览品书">
      {props.renderSelection?.(stories)}
      <div className="mr-bar">
        {props.toolbar}
        {!props.renderProgress && (
          <>
            <div className="mr-progress">
              <b>
                已看 {count} / {booths.length}
              </b>
              <progress
                max={booths.length}
                value={count}
                aria-label="已看进度"
              />
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={unread}
                onChange={(e) => filter(e.target.checked)}
              />
              只看未读
            </label>
            <small>← → 切换 · M 标为已看</small>
          </>
        )}
        <div className="mr-nav">
          <button
            type="button"
            title="上一家（←）"
            aria-label="上一家"
            disabled={!index}
            onClick={() => jump(index - 1)}
          >
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            {stories.length ? index + 1 : 0} / {stories.length}
          </span>
          <button
            type="button"
            title="下一家（→）"
            aria-label="下一家"
            disabled={index + 1 >= stories.length}
            onClick={() => jump(index + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div
        className="mr-pane"
        ref={pane}
        onScroll={track}
        tabIndex={0}
        aria-label="品书列表"
      >
        {stories.map((b, i) => (
          <Story
            key={b.id}
            booth={b}
            current={i === index}
            position={i}
            recoveries={recoveries}
            enlarge={enlarge}
            seen={hasSeenMenu(seen, b)}
            toggle={toggle}
            {...props}
          />
        ))}
        {!stories.length && (
          <div className="empty">
            当前筛选的摊位都看完了
            <button type="button" onClick={() => filter(false)}>
              查看全部
            </button>
          </div>
        )}
      </div>
      {zoomIndex >= 0 && (
        <MenuZoom
          stories={stories}
          index={zoomIndex}
          move={enlarge}
          onImageLoad={(b) => recoveries.current.get(b.id)?.(b.imageUrl)}
          onAdd={props.readOnly ? undefined : props.onAdd}
          close={() => setViewId(null)}
        />
      )}
    </section>
  );
}
