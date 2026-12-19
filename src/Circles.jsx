import PlacementSummary from "./PlacementSummary.jsx";
import { boothQuery } from "./discovery.js";
import { tr } from "./i18n.js";
import { activeEvent, eventKey, dayNumbers } from "./events.js";
import React, { useState, useLayoutEffect, useRef } from "react";
import { X, Star, MapPin, ShoppingBag, BookOpen, Plug } from "lucide-react";
import CatalogGrid from "./CatalogGrid.jsx";
import WebCatalog, { Countdown, useEndScroll } from "./WebCatalog.jsx";
import Discovery from "./Discovery.jsx";
import { swatches } from "./circle.js";
import "./circles.css";
import "./catalog-mobile.css";

const directoryPositions = new Map();

export function Circles({ scope = "personal", ...params }) {
  const { online, feed, filter } = params;
  const key = JSON.stringify([
    activeEvent(),
    scope,
    online && feed.url,
    online && feed.keyword,
    filter,
  ]);
  return <Directory key={scope} positionKey={key} scope={scope} {...params} />;
}
function Directory({
  scope,
  positionKey,
  onConnect,
  online,
  cachedDirectory,
  feed,
  onFavorite,
  onManual,
  booths,
  results,
  items,
  filter,
  change,
  aliases,
  expansionStatus,
  onQuery,
  prefs,
  setPrefs,
  onOpen,
  onLocate,
  star,
  onAdd,
  Art,
  readOnly,
}) {
  const [count, show] = useState(
    () => directoryPositions.get(positionKey)?.count || 40,
  );
  const [size, resize] = useState(
    () => localStorage["cmcomp.cards"] || "large",
  );
  const [prCount, setPr] = useState(() =>
    Number(localStorage["cmcomp.pr"] ?? 3),
  );
  const rendered = (online || cachedDirectory) && feed.pageSize ? results.length : count;
  const shown = results.slice(0, rendered);
  const nextPage = online ? feed.more : cachedDirectory && feed.cachedNext;
  const more = nextPage || rendered < results.length;
  const edge = nextPage && rendered >= results.length
    ? results.at(-1)?.id
    : null;
  function next(lead) {
    if (rendered < results.length) show((n) => n + 40);
    else if (nextPage) feed.next(lead);
  }
  const loading =
    online &&
    rendered >= results.length &&
    !feed.cachedNext &&
    (feed.busy || feed.paging || !!feed.until);
  const end = useEndScroll(
    more,
    loading || (online && feed.waiting),
    next,
    positionKey,
  );
  const filterKey = eventKey("cmcomp.browser.filter." + scope);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (online) {
      try {
        sessionStorage.setItem(
          filterKey,
          JSON.stringify({ ...filter, query: feed.keyword, day: feed.day }),
        );
      } catch {}
      restored.current = "online";
      return;
    }
    if (restored.current !== true) {
      const disconnected = restored.current === "online";
      restored.current = true;
      if (disconnected || !Object.keys(filter).length)
        try {
          const value = JSON.parse(sessionStorage.getItem(filterKey));
          if (value && Object.keys(value).length) {
            if (!dayNumbers(activeEvent()).includes(value.day))
              delete value.day;
            change(value);
            return;
          }
        } catch {}
    }
    try {
      sessionStorage.setItem(filterKey, JSON.stringify(filter));
    } catch {}
  }, [filterKey, online, filter, feed.keyword, feed.day]);
  const limit = useRef(count);
  limit.current = count;
  useLayoutEffect(() => {
    const saved = directoryPositions.get(positionKey);
    let y = saved?.y || 0;
    const scroll = () => {
      y = window.scrollY;
    };
    show(saved?.count || 40);
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: y, behavior: "instant" });
      window.addEventListener("scroll", scroll, { passive: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll);
      directoryPositions.set(positionKey, { y, count: limit.current });
      if (directoryPositions.size > 24)
        directoryPositions.delete(directoryPositions.keys().next().value);
    };
  }, [positionKey]);
  const byBooth = new Map();
  for (const i of items)
    byBooth.set(i.boothId, (byBooth.get(i.boothId) || 0) + 1);
  const applied = online ? feed.keyword.trim() : filter.query;
  const day = online ? feed.day : filter.day;
  const address =
    activeEvent() === "C109" &&
    (!online || feed.placement) &&
    boothQuery(applied);
  const chips = [
    ["query", applied?.trim()],
    ["day", day ? "Day " + day : ""],
    ["hall", tr(filter.hall)],
    ["genre", filter.genre],
    ["marked", filter.marked && tr("仅星标")],
    ["hasMenu", filter.hasMenu && tr("有品书")],
    ["color", filter.color ? tr("色号") + " " + filter.color : ""],
    ["preferred", filter.preferred && tr("偏好优先")],
  ].filter(([, label]) => label);
  const remote = (key) =>
    online && (key === "query" || key === "day" || (!key && (applied || day)));
  function remove(key) {
    if (remote(key)) {
      const query = key === "day" ? applied : "";
      feed.setKeyword(query);
      feed.searchDirectory(query, key === "query" ? day : 0);
    }
    if (!online && (!key || key === "query")) onQuery("");
    if (!key) {
      if (online && !remote(key)) feed.setKeyword("");
      change(filter.order ? { order: filter.order } : {});
    } else if (!remote(key)) {
      const next = { ...filter };
      if (key === "day" && address?.query) next.query = address.query;
      delete next[key];
      change(next);
    }
  }
  return (
    <section className="panel directory">
      <div className="wc-tabs">
        {onConnect && (
          <button onClick={onConnect}>
            <Plug />
            连接 Circle.ms
          </button>
        )}
        {online && <WebCatalog feed={feed} />}
        <div className="wc-view">
          <select
            aria-label="展示方式"
            value={size}
            onChange={(e) => {
              resize(e.target.value);
              localStorage["cmcomp.cards"] = e.target.value;
            }}
          >
            <option value="large">大图</option>
            <option value="small">小图</option>
            <option value="list">详细列表</option>
          </select>
          {size !== "list" && (
            <select
              aria-label="社团 PR 数量"
              value={prCount}
              onChange={(e) => {
                setPr(Number(e.target.value));
                localStorage["cmcomp.pr"] = e.target.value;
              }}
            >
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n ? "PR · " + n + " 张" : "隐藏 PR"}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      {expansionStatus && (
        <div className="wc-status" role="status">
          {tr(expansionStatus)}
        </div>
      )}
      {online && feed.pendingAliases?.length > 0 ? (
        <div className="wc-status">
          {tr("翻到底自动查别名，也可点选直接搜索")}
          {feed.pendingAliases.map((word) => (
            <button
              type="button"
              key={word}
              onClick={() => {
                feed.setKeyword(word);
                feed.run("search", word, feed.day);
              }}
            >
              {word}
            </button>
          ))}
        </div>
      ) : (
        aliases?.length > 0 && (
          <div className="wc-status">
            {tr("同时查找")} · {aliases.join(" · ")}
          </div>
        )
      )}
      {online && (feed.until || feed.message) && (
        <div className="wc-status" role="status">
          {feed.until ? <Countdown until={feed.until} /> : feed.message}
          {feed.retryList && (
            <button type="button" onClick={() => feed.searchDirectory("", feed.day)}>
              {tr("重试")}
            </button>
          )}
        </div>
      )}
      {!online && (
        <Discovery
          booths={booths}
          filter={filter}
          onChange={(next) => {
            if (next.query !== filter.query) {
              onQuery(next.query);
              const explicit = boothQuery(next.query)?.day;
              if (explicit > 0) next = { ...next, day: explicit };
            }
            change(next);
          }}
          preferences={prefs}
          onPreferences={setPrefs}
        />
      )}
      <div className="dir-summary">
        {online ? (
          <strong role="status" aria-live="polite">
            {tr("已加载社团")} {results.length}
          </strong>
        ) : (
          <>
            <strong role="status" aria-live="polite">
              {tr("已匹配")} {results.length}{" "}
              <small>
                {" "}
                / {booths.length} {tr("已加载社团")}
              </small>
            </strong>
            <select
              aria-label="社团排序"
              value={filter.order || ""}
              onChange={(e) => change({ ...filter, order: e.target.value })}
            >
              <option value="">相关度</option>
              <option value="space">日期和摊位</option>
              <option value="name">社团名</option>
            </select>
          </>
        )}
        {(online || results.length > 0) && (chips.length > 0 || (online && feed.keyword)) && (
          <button
            type="button"
            className="flat"
            onClick={() => remove()}
          >
            {tr(online ? "清空" : "清除筛选")}
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <div className="dir-chips" role="group" aria-label={tr("已选条件")}>
          {chips.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => remove(key)}
              aria-label={tr("移除条件") + " " + label}
            >
              <span>{label}</span>
              <X aria-hidden="true" size={15} />
            </button>
          ))}
        </div>
      )}
      {address && (
        <PlacementSummary
          {...{
            address,
            query: applied,
            day,
            online,
            feed,
            filter,
            booths,
            results,
            loading,
            onLocate,
            change,
            onQuery,
          }}
        />
      )}
      {online &&
        !loading &&
        !results.length &&
        !feed.message &&
        !feed.waiting &&
        !address && (
          <p className="wc-status" role="status">
            {tr("当前屏幕没有社团")}
          </p>
        )}
      {size !== "list" ? (
        <CatalogGrid
          rows={shown}
          edge={edge}
          pendingAt={
            online &&
            !applied &&
            (feed.paging ? loading && !feed.catchingUp : !results.length) &&
            (feed.busy || feed.waiting)
              ? feed.paging
                ? results.length
                : 0
              : -1
          }
          placement={!!address}
          items={items}
          onOpen={onOpen}
          onLocate={onLocate}
          onAdd={onAdd}
          star={star}
          readOnly={readOnly}
          onFavorite={onFavorite}
          size={size}
          prCount={prCount}
        />
      ) : (
        <div className="dir-rows">
          {shown.map((b) => (
            <article
              key={b.id}
              data-cut-id={b.id}
              data-web-id={b.webId}
              data-feed-edge={b.id === edge || undefined}
              className="dir-row"
            >
              <button className="dir-main flat" onClick={() => onOpen(b)}>
                <Art b={b} />
                <div className="dir-copy">
                  <div>
                    <strong>{b.name}</strong>
                    {b.author && <small>{b.author}</small>}
                  </div>
                  <div className="dir-badges">
                    <span
                      style={{
                        borderLeftColor: swatches[b.color] || "#8584de",
                      }}
                    >
                      Day {b.day}　{b.hall} {b.space}
                    </span>
                    {b.genre && <small>{b.genre}</small>}
                    {b.owner && <small>@{b.owner}</small>}
                    {(b.imageUrl || b.menuUrl) && (
                      <small className="dir-has">
                        <BookOpen size={13} /> 有品书
                      </small>
                    )}
                    {b.reasons?.map((r, i) => (
                      <small key={i} className="dir-reason">
                        {r}
                      </small>
                    ))}
                  </div>
                  <p>
                    {b.description || b.note || b.circleNote || b.socialUrl}
                  </p>
                </div>
              </button>
              <div className="dir-btns">
                <button
                  onClick={() => onLocate(b)}
                  title={"在地图定位 " + b.name}
                >
                  <MapPin size={17} />
                  <span>定位</span>
                </button>
                {!readOnly && (
                  <>
                    <button
                      onClick={() => onAdd(b)}
                      title={"添加物品 " + b.name}
                    >
                      <ShoppingBag size={17} />
                      {byBooth.get(b.id) || <span>添加</span>}
                    </button>
                    <button
                      aria-label={(b.marked ? "取消星标 " : "星标 ") + b.name}
                      aria-pressed={b.marked}
                      onClick={() => star(b)}
                    >
                      <Star
                        size={18}
                        fill={b.marked ? "#ffc040" : "none"}
                        color={b.marked ? "#eba321" : "#8791a4"}
                      />
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <div ref={end} className="wc-end">
        {more ? (
          <button type="button" disabled={loading} onClick={() => next()}>
            {loading
              ? "正在加载下一屏…"
              : online && !results.length
                ? tr("加载下一屏")
                : "继续向下滑动加载"}
          </button>
        ) : results.length > 0 && !(online && feed.preview) ? (
          "已到底"
        ) : (
          ""
        )}
      </div>
      {!online && !results.length && (
        <div className="empty">
          {!address && (
            <>
              <h3>{booths.length ? "本地没有匹配的社团" : "当前清单还没有社团"}</h3>
              <p>
                {booths.length
                  ? "试试社团名、作者、题材或摊位号。"
                  : "导入收藏或摊位表后，可在这里跨日查找。"}
              </p>
            </>
          )}
          {!!chips.length && (
            <button type="button" onClick={() => remove()}>清除筛选</button>
          )}
          {onManual && (
            <button type="button" onClick={onManual}>添加摊位</button>
          )}
        </div>
      )}
    </section>
  );
}
