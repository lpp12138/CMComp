import { FilterToggle } from "./FilterToggle.jsx";
import React, { useState } from "react";
import { ArrowDownNarrowWide, UserMinus } from "lucide-react";
import MenuReader from "./MenuReader";
import { progressLabels } from "./progress";
import { orderProgress } from "./shopping";
import { boothMatcher } from "./layout";
import { tr } from "./i18n";
import { swatches } from "./circle";
import { markInk } from "./markColor";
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
  socialCard,
  onAdd,
  onLocate,
  readOnly,
  renderProgress,
  onPriority,
  renderItems,
  onRemove,
  busy,
  cloud,
}) {
  const key =
    "cmcomp.teamFilters." +
    JSON.stringify([team.event, team.id, team.me.id, day]);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [filters, setFilters] = useState(() => savedFilters(key));
  const halls = [...new Set(rows.map((b) => b.hall))];
  const member = team.members.some((m) => m.id === filters.member)
    ? filters.member
    : "";
  const hall = halls.includes(filters.hall) ? filters.hall : "";
  const phase = Object.hasOwn(phases, filters.phase) ? filters.phase : "";
  const query = filters.query;
  const byPriority = filters.byPriority === true;
  const levels = [...new Set(rows.map((b) => b.priority).filter(Boolean))].sort(
    (a, b) => a - b,
  );
  const level = ["any", "0", ...levels.map(String)].includes(filters.level)
    ? filters.level
    : "";
  function update(patch) {
    const next = { member, hall, phase, query, byPriority, level, ...patch };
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
  // Different personal sources can resolve to the same team card.
  const mine = new Map();
  const sharedIds = new Set();
  for (const row of team.shares || []) {
    sharedIds.add(row.boothId);
    if (row.memberId !== team.me.id) continue;
    // Cloud-only rows hold independent orders. Remove those individually.
    if (
      cloud &&
      row.source.startsWith("team-") &&
      entries.get(row.boothId)?.some((i) => i.requesterId === team.me.id)
    )
      continue;
    if (!mine.has(row.boothId)) mine.set(row.boothId, []);
    mine.get(row.boothId).push({ id: row.source });
  }
  const matching = rows.filter(
    (b) =>
      (!level ||
        (level === "any"
          ? !!b.priority
          : (b.priority || 0) === Number(level))) &&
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
  if (byPriority)
    matching.sort((a, b) => (a.priority || 19) - (b.priority || 19));
  const progress = new Map(
    matching.map((b) => [b.id, orderProgress(b, entries.get(b.id))]),
  );
  const open = matching.filter((b) => progress.get(b.id) !== "bought");
  // Queue and note filters still point to explicit team updates, even if
  // the last outstanding item has since been checked off separately.
  const queued = matching.filter((b) => b.progress === "queued");
  const other = matching.filter((b) => b.progress === "other");
  const groups = { "": matching, open, queued, other };
  const filtered =
    groups[phase] ??
    matching.filter((b) => progress.get(b.id) === phase);
  const toolbar = rows.length > 0 && (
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
      <button
        type="button"
        aria-label="按优先级排序"
        aria-pressed={byPriority}
        onClick={() => update({ byPriority: !byPriority })}
      >
        <ArrowDownNarrowWide size={16} />
        {tr("优先级")}
      </button>
    </div>
  );
  return (
    <div className="team-list panel">
      <div className="team-filters" data-collapsed={!filtersOpen || undefined}>
        <div className="team-search">
          <input
            type="search"
            aria-label="搜索摊位或商品"
            placeholder="搜索摊位或商品"
            value={query}
            onChange={(e) => update({ query: e.target.value })}
          />
          <FilterToggle
            compact
            open={filtersOpen}
            onChange={setFiltersOpen}
            values={[member, hall, phase, level]}
          />
        </div>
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
        <select
          aria-label="筛选优先级"
          value={level}
          onChange={(e) => update({ level: e.target.value })}
        >
          <option value="">全部优先级</option>
          <option value="any">有优先级</option>
          <option value="0">无优先级</option>
          {levels.map((n) => (
            <option
              key={n}
              value={n}
              style={{ background: swatches[n], color: markInk(swatches[n]) }}
            >
              {tr("优先级")} {n}
            </option>
          ))}
        </select>
        {(member || hall || phase || query || level) && (
          <button
            type="button"
            className="team-clear"
            onClick={() => update({ ...defaults, level: "" })}
          >
            清除筛选
          </button>
        )}
      </div>
      {filtered.length ? (
        <MenuReader
          toolbar={toolbar}
          scope={"team:" + team.id + ":" + day}
          booths={filtered}
          socialCard={socialCard}
          onOpen={onOpen}
          onAdd={onAdd}
          onLocate={onLocate}
          readOnly={readOnly}
          renderProgress={(b) => (
            <>
              <label className="team-priority">
                <span
                  style={
                    swatches[b.priority]
                      ? {
                          background: swatches[b.priority],
                          color: markInk(swatches[b.priority]),
                        }
                      : undefined
                  }
                >
                  {b.priority || "–"}
                </span>
                {tr("优先级")}
                <select
                  aria-label={b.name + " · " + tr("优先级")}
                  disabled={!onPriority}
                  value={b.priorityOverride ?? ""}
                  onChange={(e) =>
                    onPriority(
                      b,
                      e.target.value === "" ? null : Number(e.target.value),
                    )
                  }
                >
                  <option value="">
                    {tr("跟随 Circle 收藏颜色")}
                    {b.color ? " · " + b.color : ""}
                  </option>
                  <option value="0">无优先级</option>
                  {swatches.map(
                    (hex, n) =>
                      hex && (
                        <option
                          key={n}
                          value={n}
                          style={{ background: hex, color: markInk(hex) }}
                        >
                          {n}
                          {n === 1 ? " · " + tr("最高") : ""}
                        </option>
                      ),
                  )}
                </select>
              </label>
              {renderProgress(b, progress.get(b.id))}
            </>
          )}
          renderItems={renderItems}
          renderRemoval={(b) => {
            const sources = mine.get(b.id);
            const ownEmpty =
              b.creatorId === team.me.id &&
              !sharedIds.has(b.id) &&
              !entries.get(b.id)?.length;
            if (!onRemove || (!sources && !ownEmpty)) return null;
            return (
              <button
                type="button"
                className="team-withdraw"
                aria-label="移出队伍列表"
                title="移出队伍列表"
                disabled={busy}
                onClick={() => onRemove(b, sources)}
              >
                <UserMinus />
                移出
              </button>
            );
          }}
        />
      ) : (
        <>
          {toolbar}
          <p className="empty">
            {rows.length
              ? "没有匹配的摊位"
              : "本日尚无共享摊位。添加摊位，或从个人品书库加入队伍列表。"}
          </p>
        </>
      )}
    </div>
  );
}
