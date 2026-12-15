import React, { useState } from "react";
import MenuReader from "./MenuReader";
import { progressLabels } from "./progress";
import { boothMatches } from "./layout";
import { tr } from "./i18n";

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
  const [member, who] = useState(""),
    [phase, stage] = useState(""),
    [hall, where] = useState(""),
    [query, set] = useState("");
  const halls = [...new Set(rows.map((b) => b.hall))];
  const filtered = rows.filter(
    (b) =>
      (!phase || (b.progress || "pending") === phase) &&
      (!hall || hall === b.hall) &&
      (!member ||
        entries.get(b.id)?.some((i) => i.requesterId === member) ||
        b.owners?.includes(member) ||
        team.shares?.some(
          (s) => s.memberId === member && s.boothId === b.id,
        )) &&
      (!query ||
        boothMatches(b, query) ||
        entries.get(b.id)?.some((i) => i.name.includes(query))),
  );
  return (
    <div className="team-list panel">
      <div className="team-filters">
        <input
          type="search"
          placeholder="搜索摊位或商品"
          value={query}
          onChange={(e) => set(e.target.value)}
        />
        <select
          aria-label="成员"
          value={member}
          onChange={(e) => who(e.target.value)}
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
          onChange={(e) => where(e.target.value)}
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
          onChange={(e) => stage(e.target.value)}
        >
          <option value="">全部进度</option>
          {Object.entries(progressLabels).map(([id, label]) => (
            <option key={id} value={id}>
              {tr(label)}
            </option>
          ))}
        </select>
      </div>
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
