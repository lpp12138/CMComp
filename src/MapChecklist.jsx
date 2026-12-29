import React, { useState } from "react";
import { X } from "lucide-react";
import { tr } from "./i18n.js";
import { boothMatcher, normalize } from "./layout.js";

// Use the day's full catalog, including orders without a visible map label.
export default function MapChecklist({ catalog, purchases, inspect, close }) {
  const [query, search] = useState("");
  const [pending, filter] = useState(false);
  const term = normalize(query).toLowerCase();
  const match = boothMatcher(query.trim());
  const groups = new Map();
  for (const row of purchases) {
    if (pending && row.purchased >= row.quantity) continue;
    if (!groups.has(row.boothId)) groups.set(row.boothId, []);
    groups.get(row.boothId).push(row);
  }
  const orders = catalog.filter((booth) => {
    const rows = groups.get(booth.id);
    if (!rows) return false;
    if (!term || match(booth)) return true;
    const hits = rows.filter((row) =>
      [row.name, row.bundle, row.requesterLabel].some((s) =>
        normalize(s).toLowerCase().includes(term),
      ),
    );
    groups.set(booth.id, hits);
    return hits.length > 0;
  });
  return (
    <section className="atlas-panel map-checklist" aria-label={tr("购买清单")}>
      <div className="atlas-header">
        <strong>
          {tr("购买清单")} · {orders.length}
        </strong>
        <button type="button" aria-label={tr("关闭")} onClick={close}>
          <X />
        </button>
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => search(e.target.value)}
        placeholder={tr("搜索摊位或商品") + " / " + tr("需求人")}
        aria-label={tr("搜索摊位或商品")}
      />
      <button
        type="button"
        aria-pressed={pending}
        onClick={() => filter(!pending)}
      >
        {tr("仅看待购")}
      </button>
      {!orders.length && (
        <small>
          {tr(purchases.length ? "没有符合条件的摊位" : "当天暂无购买需求")}
        </small>
      )}
      {orders.map((booth) => (
        <button
          type="button"
          className="map-order"
          key={booth.id}
          onClick={() => inspect(booth)}
        >
          <strong>
            {tr(booth.hall)} {booth.space} · {booth.name}
          </strong>
          {groups.get(booth.id).map((row, i) => (
            <span key={i}>
              {row.requesterLabel} · {row.name} {row.bundle} · {tr("已购")}{" "}
              {row.purchased}/{row.quantity}
            </span>
          ))}
        </button>
      ))}
    </section>
  );
}
