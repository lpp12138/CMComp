import React from "react";
import { MapPin } from "lucide-react";
import { tr } from "./i18n.js";
import {
  boothAlternatives,
  boothTargets,
  queryForTarget,
} from "./boothSearch.js";
import { searchCircles } from "./discovery.js";
import { saveSearch } from "./searchHistory.js";

export default function PlacementSummary({
  address,
  query,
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
}) {
  const date = address.day || day || 0;
  const targets = boothTargets(address, date);
  const alternatives = [
    ...new Map(
      boothAlternatives(address, date).map((t) => [t.code, t]),
    ).values(),
  ];
  const local = online
    ? []
    : searchCircles(booths, [], { query: address.query || query });
  const all = online ? feed.rows : local.filter((b) => !date || b.day === date);
  const hidden = all.length - results.length;
  const otherDays = online
    ? feed.otherDays
    : date > 0 && !all.length
      ? [...new Set(local.map((b) => b.day))].sort()
      : [];
  const retry = online && feed.interrupted;
  function choose(value, d) {
    saveSearch(value, d);
    if (online) {
      feed.setKeyword(value);
      feed.searchDirectory(value, d);
    } else {
      onQuery(value);
      change({ ...filter, query: value, day: d });
    }
  }
  const fallback = !loading && !all.length && targets.length > 0;
  if (
    !fallback &&
    !hidden &&
    !retry &&
    !otherDays.length &&
    !alternatives.length &&
    (loading || all.length)
  )
    return null;
  return (
    <section className="placement-summary" aria-label={tr("匹配的摊位")}>
      {fallback && (
        <div>
          <strong>{tr("在地图查看")}</strong>
          {targets.map((t) => {
            const space = t.code + (t.side || "");
            return (
              <button
                type="button"
                key={t.day + space}
                onClick={() => {
                  saveSearch(queryForTarget(t), t.day);
                  onLocate({ day: t.day, placement: t });
                }}
              >
                <MapPin size={14} />
                Day {t.day} · {tr(t.hall)} {space}
              </button>
            );
          })}
        </div>
      )}
      {hidden > 0 && (
        <div className="placement-hidden">
          <span>
            {tr("被筛选隐藏")} · {hidden}
          </span>
          <button
            type="button"
            onClick={() =>
              change(online ? {} : { query, day: date, order: filter.order })
            }
          >
            {tr("显示全部匹配")}
          </button>
        </div>
      )}
      {retry && (
        <div>
          <button type="button" onClick={() => choose(query, date)}>
            {tr("重试")}
          </button>
        </div>
      )}
      {!loading && !retry && !all.length && (
        <div role="status">
          {tr(
            address.day === -1
              ? "日期与本届日程不符"
              : !targets.length
                ? "该摊位在当天的配置图上没有匹配位置"
                : online
                  ? "官网未找到该摊位的社团"
                  : "本地没有匹配的社团",
          )}
        </div>
      )}
      {!!otherDays.length && (
        <div className="placement-days">
          <strong>{tr("其他日期有匹配")}</strong>
          {otherDays.map((d) => (
            <button
              key={d}
              type="button"
              disabled={loading}
              onClick={() =>
                online
                  ? feed.selectOtherDay(d)
                  : choose(address.query || query, d)
              }
            >
              Day {d}
            </button>
          ))}
        </div>
      )}
      {!!alternatives.length && (
        <div className="placement-alternatives">
          <strong>{tr("相似区块")}</strong>
          {alternatives.map((t) => (
            <button
              key={t.code}
              type="button"
              disabled={loading}
              onClick={() => choose(queryForTarget({ ...t, day: 0 }), date)}
            >
              {tr(t.hall)} {t.code}
              {t.side}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
