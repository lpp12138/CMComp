import { afterRead, readable } from "./menuQueue.js";
import { publicLink } from "./circle.js";
import { usePreview } from "./ImagePreview.jsx";
import { useMenuImage, cacheMenuImage } from "./menuCache.js";
import { tr } from "./i18n.js";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LocateFixed,
  Plus,
  BookOpen,
} from "lucide-react";
import { fetchVisibleCuts, missingVisibleCut } from "./useVisibleCuts.js";
import { socialLinks, socialDisplayLinks } from "./social.js";
import { MenuZoom } from "./MenuZoom.jsx";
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

function Picture({ src, alt, menu = false }) {
  const ref = useRef(null);
  const poster = useMenuImage(menu ? src : undefined, ref);
  const [broken, fail] = useState(null);
  if (broken === src) return <span>图片无法加载</span>;
  return (
    <img
      ref={ref}
      src={menu ? poster : src}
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
  if (!links.length) return null;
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

function Story({
  booth: b,
  onOpen,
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
}) {
  const preview = usePreview();
  const cuts = [b.thumbnailUrl, b.secondThumbnailUrl].filter(Boolean);

  return (
    <article className="mr-story" aria-label={b.name}>
      <div className="mr-heading">
        <button
          type="button"
          className="mr-space"
          onClick={() => onLocate(b)}
          title="地图定位"
        >
          <LocateFixed />
          {b.hall} {b.space}
        </button>
        <button type="button" className="mr-name" onClick={() => onOpen(b)}>
          {b.name}
        </button>
        {renderProgress ? (
          <div className="mr-team">{renderProgress(b)}</div>
        ) : (
          <button
            type="button"
            className="mr-seen"
            aria-pressed={seen}
            onClick={toggle}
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
          onClick={(e) => {
            if (b.imageUrl) enlarge();
            else if (cuts.length)
              preview(
                b,
                cuts,
                Math.max(0, cuts.indexOf(e.target.getAttribute("src"))),
                b.corporate ? "企业头图" : "社团头图",
              );
            else onOpen(b);
          }}
          aria-label={
            tr(
              b.imageUrl
                ? "放大品书"
                : cuts.length
                  ? b.corporate
                    ? "放大企业头图"
                    : "放大社团头图"
                  : "查看摊位详情",
            ) +
            " " +
            b.name
          }
        >
          {b.imageUrl ? (
            <Picture menu src={b.imageUrl} alt={b.name + " 品书"} />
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
              <small>{b.menuUrl ? "可前往原帖查看品书" : "暂未收录品书"}</small>
            </>
          )}
        </button>
        <div className="mr-info">
          {b.author && <strong>{b.author}</strong>}
          {b.note && <p className="mr-note">{b.note}</p>}
          {b.description && <p>{b.description}</p>}
          <div className="mr-links">
            {publicLink(b.menuUrl) && (
              <a href={b.menuUrl} target="_blank" rel="noreferrer">
                品书原帖
                <ExternalLink />
              </a>
            )}
            <SocialLinks b={b} />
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
}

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

function Reader({ booths, storageKey, ...props }) {
  const pane = useRef(null);
  const [seen, setSeen] = useState(
    () => new Set(saved(storageKey + ".seen", [])),
  );
  const [unread, filter] = useState(
    () => !props.renderProgress && saved(storageKey + ".unread", false),
  );
  const [viewId, setViewId] = useState(null);
  useEffect(() => {
    if (!props.renderProgress) store(storageKey + ".unread", unread);
  }, [unread, storageKey, props.renderProgress]);
  const [cursor, setCursor] = useState(() =>
    saved(storageKey + ".cursor", null),
  );
  const stories = unread ? booths.filter((b) => !seen.has(b.id)) : booths;
  const index = Math.max(
    0,
    stories.findIndex((b) => b.id === cursor),
  );
  const count = booths.reduce((n, b) => n + Number(seen.has(b.id)), 0);
  const order = JSON.stringify(stories.map((b) => b.id));

  // A live team update can reorder or remove the open booth. Never fall
  // back to another circle while someone is reading or adding an item.
  const zoomIndex =
    viewId == null
      ? -1
      : stories.findIndex((b) => b.id === viewId && readable(b));
  useEffect(() => {
    if (zoomIndex < 0) setViewId(null);
  }, [zoomIndex]);
  function enlarge(i) {
    jump(i);
    setViewId(stories[i].id);
  }
  const current = stories[index];
  const afterUpdate = useRef(null);
  afterUpdate.current = props.onUpdated;
  const missingCut = !!(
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
    if (navigator.connection?.saveData || document.hidden) return;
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
  }, [src1, src2]);
  function jump(i) {
    if (!stories[i]) return;
    setCursor(stories[i].id);
    const node = pane.current;
    node.scrollTop = node.children[i].offsetTop;
  }
  function toggle(id) {
    const next = new Set(seen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (unread && next.has(id)) {
      const successor = afterRead(stories, id);
      // An old scroll offset may belong to a previous visit to the successor.
      store(storageKey + ".anchor", null);
      setCursor(successor);
    }
    setSeen(next);
    store(storageKey + ".seen", [...next]);
  }

  // Follow the existing desk across filter changes and periodic team refreshes.
  useLayoutEffect(() => {
    const anchor = saved(storageKey + ".anchor", null);
    jump(index);
    if (anchor?.id === stories[index]?.id && anchor?.id && anchor.offset > 0)
      pane.current.scrollTop += Math.min(
        anchor.offset,
        pane.current.children[index].offsetHeight - 1,
      );
  }, [order]);
  useEffect(() => {
    if (cursor != null) store(storageKey + ".cursor", cursor);
  }, [storageKey, cursor]);

  function track() {
    const node = pane.current;
    if (!stories.length) return;
    const anchor = node.scrollTop + Math.min(96, node.clientHeight * 0.25);
    let first = 0,
      last = stories.length - 1;
    while (first < last) {
      const mid = Math.ceil((first + last) / 2);
      if (node.children[mid].offsetTop <= anchor) first = mid;
      else last = mid - 1;
    }
    if (stories[first].id !== cursor) setCursor(stories[first].id);
    store(storageKey + ".anchor", {
      id: stories[first].id,
      offset: node.scrollTop - node.children[first].offsetTop,
    });
  }
  useEffect(() => {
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
          jump(index - 1);
          break;
        case "arrowright":
        case "j":
          jump(index + 1);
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
      <div className="mr-bar">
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
            enlarge={() => enlarge(i)}
            seen={seen.has(b.id)}
            toggle={() => toggle(b.id)}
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
          onAdd={props.readOnly ? undefined : props.onAdd}
          close={() => setViewId(null)}
        />
      )}
    </section>
  );
}
