import { FilterToggle } from "./FilterToggle.jsx";
import { Art } from "./Art.jsx";
import { CompanyMapLink, SocialLinks } from "./MenuReader";
export { CompanyMapLink };
import { locale, tr } from "./i18n";
import React, { useState } from "react";
import { MapPin, Star, ShoppingBag, Search } from "lucide-react";
import { companyCards } from "./companies.js";
import { boothMatcher, locate } from "./layout";
import "./companies.css";

export function Companies({
  feed,
  connect,
  rows,
  day,
  open,
  map,
  onHall,
  buy,
  star,
  entries,
  readOnly,
  teamButton,
}) {
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [q, search] = useState(""),
    [area, hall] = useState(""),
    [marked, only] = useState(false);
  const booths = React.useMemo(
    () =>
      companyCards(
        rows.filter((b) => b.corporate || locate(b)?.corporate),
        day,
      ),
    [rows, day],
  );
  const { status, progress, images, total, message } = feed?.frame || {};
  const { received, expected } = feed?.frame || {};
  const login = !feed?.enabled || status === "login";
  const cache = feed?.cache;
  const offline = feed && navigator.onLine === false;
  const busy = status === "busy";
  const retry =
    status === "error" ||
    status === "timeout" ||
    status === "partial" ||
    (status === "ready" && images < total);
  const hasHalls = booths.some(({ booth }) => booth.hall);
  const matches = boothMatcher(q);
  const matched = booths
    .filter(
      ({ booth: b }) =>
        (!hasHalls || !area || b.hall?.startsWith(area)) &&
        (!marked || b.marked) &&
        matches(b),
    )
    .sort((a, b) => Number(a.booth.space) - Number(b.booth.space));
  return (
    <section className="company-directory">
      {onHall && (
        <div className="company-maps">
          {["西", "南"].map((side) => (
            <button key={side} type="button" onClick={() => onHall(side === "西" ? "w34" : "s34")}>
              <MapPin size={16} />{tr(side)} 3·4 · {tr("在地图查看")}
            </button>
          ))}
        </div>
      )}
      <div className="company-session" role="status">
        {login && connect && !feed?.restoring && (
          <button className="primary" onClick={connect}>
            连接 Circle.ms
          </button>
        )}
        {feed && !login && (
          <button disabled={busy} onClick={() => feed.read()}>
            {busy
              ? tr(total ? "加载中" : "正在连接 Circle.ms…")
              : tr(retry ? "重试" : "刷新")}
          </button>
        )}
        {offline && <span>{tr("离线")}</span>}
        {feed?.restoring ? (
          <span>{tr("正在读取本机企业摊目录…")}</span>
        ) : offline && !feed.cacheError && status === "idle" ? (
          <span>
            {cache?.total
              ? tr("正在显示本机保存的企业摊资料，部分图片可能不可用。")
              : tr("本机还没有本届企业摊目录。联网后连接 Circle.ms 即可读取。")}
          </span>
        ) : null}
        {busy && progress != null && <span>{progress}%</span>}
        {received < expected && (
          <span>
            {tr("官网企业摊")} {received}/{expected}
          </span>
        )}
        {!!total && (!cache?.total || feed.cacheError) && (
          <span>
            {tr("企业摊")} {total} · {tr("企业头图")} {images}/{total}
          </span>
        )}
        {!!cache?.total && (
          <details>
            <summary>
              {tr("缓存")} · {cache.total} {tr("个摊位")} · {cache.count}/
              {cache.total} {tr("企业头图")}
            </summary>
            <small>
              {new Date(cache.updated).toLocaleString(locale)} ·{" "}
              {(cache.bytes / 1048576).toFixed(1)} MB
            </small>{" "}
            <button
              type="button"
              onClick={() => {
                if (window.confirm(tr("清空本届企业摊缓存？个人记录会保留。")))
                  feed.clear();
              }}
            >
              {tr("清空企业摊缓存")}
            </button>
          </details>
        )}
        {feed?.cacheError && (
          <span>{tr("企业摊缓存不可用，请检查本机存储")}</span>
        )}
        {status === "timeout" && <span>{tr("企业列表加载超时，请重试")}</span>}
        {status === "login" && (
          <span>{tr("登录 Circle.ms 后自动读取企业摊")}</span>
        )}
        {status === "updateExtension" && (
          <span>{tr("请更新 CMComp 扩展至 1.3.3 或更高版本")}</span>
        )}
        {status === "empty" && <span>{tr("未读取到官网企业摊")}</span>}
        {status === "error" && <span>{tr(message)}</span>}
        {status === "limited" && (
          <span>{tr("Circle.ms 已限流，请稍后再试")}</span>
        )}
        <a
          href="https://webcatalog.circle.ms/booth/list"
          target="_blank"
          rel="noreferrer"
        >
          Circle.ms ↗
        </a>
      </div>
      {!booths.length &&
        (!feed || (!offline && !feed.restoring && ["idle", "ready", "empty"].includes(status))) && (
          <p className="empty">{tr("尚未添加企业摊位")}</p>
        )}
      {!!booths.length && (
        <div className="company-filter">
          <label className="search">
            <Search />
            <input
              aria-label="搜索企业或摊位号"
              placeholder="企业名称或摊位号"
              type="search"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <FilterToggle
            open={filtersOpen}
            onChange={setFiltersOpen}
            values={[hasHalls && area, marked]}
          />
          {filtersOpen && hasHalls &&
            ["", "西", "南"].map((h) => (
              <button key={h} aria-pressed={area === h} onClick={() => hall(h)}>
                {h ? tr(h) + " 3·4" : "全部"}
              </button>
            ))}
          {filtersOpen && (
            <button aria-pressed={marked} onClick={() => only(!marked)}>
              <Star size={16} />
              星标
            </button>
          )}
          <small>{tr("{n} 个摊位").replace("{n}", matched.length)}</small>
        </div>
      )}
      <div className="company-grid">
        {matched.map(({ booth: b, purchase }) => (
          <article key={b.id} data-settings-id={b.id}>
            {(b.thumbnailUrl || b.imageUrl) && <Art b={b} standalone />}
            <button className="company-name" onClick={() => open(b.id)}>
              <small>
                {b.hall}　<strong>{b.space}</strong>{" "}
                {entries.has(b.id) && " · " + entries.get(b.id).length + " 项"}
              </small>
              <span>{b.name}</span>
            </button>
            <div>
              {locate(b) ? (
                <button title="地图定位" onClick={() => map(b)}>
                  <MapPin size={16} />
                  定位
                </button>
              ) : (
                <CompanyMapLink b={b} />
              )}
              {!readOnly && (
                <button title="添加物品" onClick={() => buy(purchase)}>
                  <ShoppingBag size={16} />
                  添加物品
                </button>
              )}
              {star && !b.mapOnly && (
                <button
                  aria-label={(b.marked ? "取消星标 " : "星标 ") + b.name}
                  onClick={() => star(b)}
                >
                  <Star size={18} fill={b.marked ? "#ffbe3a" : "none"} />
                </button>
              )}
            </div>
            <SocialLinks b={b} includeMenu includeCircle />
            {teamButton?.(b)}
          </article>
        ))}
      </div>
      {!!booths.length && !matched.length && (
        <p className="empty">没有匹配的企业摊位</p>
      )}
    </section>
  );
}
