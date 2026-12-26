import React, { useState } from "react";
import MenuReader from "./MenuReader";
import { progressLabels } from "./progress";
import { boothMatcher } from "./layout";
import { tr } from "./i18n";
import "./team-directory.css";

const defaults = { member: "", phase: "", hall: "", query: "" };
const phases = { open: "未完成", ...progressLabels };

function savedFilters(key) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (
      saved &&
      Object.keys(defaults).every((k) => typeof saved[k] === "string")
    )
      return saved;
  } catch {
    // Filters also work in memory when browser storage is unavailable.
  }
  return defaults;
}

export function TeamDirectory({
  team,
  rows,
  entries,
  day,
  onOpen,
  onAdd,
  onLocate,
  readOnly,
  renderProgress,
  renderItems,
}) {
  const key =
    "cmcomp.teamFilters." +
    JSON.stringify([team.event, team.id, team.me.id, day]);
  const [filters, setFilters] = useState(() => savedFilters(key));
  const halls = [...new Set(rows.map((b) => b.hall))];
  const member = team.members.some((m) => m.id === filters.member)
    ? filters.member
    : "";
  const hall = halls.includes(filters.hall) ? filters.hall : "";
  const phase = Object.hasOwn(phases, filters.phase) ? filters.phase : "";
  const query = filters.query;
  function update(patch) {
    const next = { member, hall, phase, query, ...patch };
    setFilters(next);
    try {
      if (Object.values(next).some(Boolean))
        sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      // Session storage can be unavailable in private browsing.
    }
  }
  const search = query.trim();
  const itemTerm = search.toLowerCase();
  const matches = boothMatcher(search);
  const shared = React.useMemo(() => {
    const ids = new Set();
    if (member)
      for (const share of team.shares || [])
        if (share.memberId === member) ids.add(share.boothId);
    return ids;
  }, [team.shares, member]);
  const matching = rows.filter(
    (b) =>
      (!hall || hall === b.hall) &&
      (!member ||
        entries.get(b.id)?.some((i) => i.requesterId === member) ||
        b.owners?.includes(member) ||
        shared.has(b.id)) &&
      (!search ||
        matches(b) ||
        entries
          .get(b.id)
          ?.some((i) => i.name.toLowerCase().includes(itemTerm))),
  );
  const open = matching.filter((b) => b.progress !== "bought");
  const queued = matching.filter((b) => b.progress === "queued");
  const groups = { "": matching, open, queued };
  const filtered =
    groups[phase] ??
    matching.filter((b) => (b.progress || "pending") === phase);
  return (
    <div className="team-list panel">
      <div className="team-filters">
        <input
          type="search"
          aria-label="搜索摊位或商品"
          placeholder="搜索摊位或商品"
          value={query}
          onChange={(e) => update({ query: e.target.value })}
        />
        <select
          aria-label="成员"
          value={member}
          onChange={(e) => update({ member: e.target.value })}
        >
          <option value="">全部成员</option>
          {team.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select
          aria-label="展馆"
          value={hall}
          onChange={(e) => update({ hall: e.target.value })}
        >
          <option value="">全部展馆</option>
          {halls.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <select
          aria-label="购买进度"
          value={phase}
          onChange={(e) => update({ phase: e.target.value })}
        >
          <option value="">全部进度</option>
          {Object.entries(phases).map(([id, label]) => (
            <option key={id} value={id}>
              {tr(label)}
            </option>
          ))}
        </select>
        {(member || hall || phase || query) && (
          <button
            type="button"
            className="team-clear"
            onClick={() => update(defaults)}
          >
            清除筛选
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <div className="team-phases">
          {["", "open", "queued"].map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={phase === id}
              onClick={() => update({ phase: id })}
            >
              {tr(id ? phases[id] : "全部")} <span>{groups[id].length}</span>
            </button>
          ))}
        </div>
      )}
      {filtered.length ? (
        <MenuReader
          scope={"team:" + team.id + ":" + day}
          booths={filtered}
          onOpen={onOpen}
          onAdd={onAdd}
          onLocate={onLocate}
          readOnly={readOnly}
          renderProgress={renderProgress}
          renderItems={renderItems}
        />
      ) : (
        <p className="empty">
          {rows.length
            ? "没有匹配的摊位"
            : "本日尚无共享摊位。添加摊位，或从个人品书库加入队伍列表。"}
        </p>
      )}
    </div>
  );
}
