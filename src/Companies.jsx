import { Art } from "./Art.jsx";
import { SocialLinks } from "./MenuReader";
import { tr } from "./i18n";
import React, { useState } from "react";
import { MapPin, Star, ShoppingBag, Search } from "lucide-react";
import { boothMatches, locate } from "./layout";
import "./companies.css";
export function Companies({
  rows,
  day,
  open,
  map,
  buy,
  star,
  entries,
  readOnly,
  teamButton,
}) {
  const [q, search] = useState(""),
    [area, hall] = useState(""),
    [marked, only] = useState(false);
  const booths = rows.filter((b) => b.corporate || locate(b)?.corporate);
  if (!booths.length)
    return (
      <p className="empty company-directory">
        Day {day} · {tr("本日尚未添加企业摊位")}
      </p>
    );
  const matched = booths
    .filter(
      (b) =>
        (!area || b.hall.startsWith(area)) &&
        (!marked || b.marked) &&
        boothMatches(b, q),
    )
    .sort((a, b) => Number(a.space) - Number(b.space));
  return (
    <section className="company-directory">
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
        {["", "西", "南"].map((h) => (
          <button key={h} aria-pressed={area === h} onClick={() => hall(h)}>
            {h ? tr(h) + " 3·4" : "全部"}
          </button>
        ))}
        <button aria-pressed={marked} onClick={() => only(!marked)}>
          <Star size={16} />
          星标
        </button>
        <small>
          Day {day} · {matched.length}
          {tr("个摊位")} · 10:30–{day === 3 ? "16" : "17"}:00
        </small>
      </div>
      <div className="company-grid">
        {matched.map((b) => (
          <article key={b.id}>
            {(b.thumbnailUrl || b.imageUrl) && <Art b={b} standalone />}
            <button className="company-name" onClick={() => open(b.id)}>
              <small>
                {b.hall}　<strong>{b.space}</strong>{" "}
                {entries.has(b.id) && " · " + entries.get(b.id).length + " 项"}
              </small>
              <span>{b.name}</span>
            </button>
            <div>
              <button title="地图定位" onClick={() => map(b)}>
                <MapPin size={16} />
                定位
              </button>
              {!readOnly && (
                <button title="添加物品" onClick={() => buy(b.id)}>
                  <ShoppingBag size={16} />
                  添加物品
                </button>
              )}
              {star && (
                <button
                  aria-label={(b.marked ? "取消星标 " : "星标 ") + b.name}
                  onClick={() => star(b)}
                >
                  <Star size={18} fill={b.marked ? "#ffbe3a" : "none"} />
                </button>
              )}
            </div>
            <SocialLinks b={b} includeMenu />
            {teamButton?.(b)}
          </article>
        ))}
      </div>
      {!matched.length && <p className="empty">没有匹配的企业摊位</p>}
    </section>
  );
}
