import React, { useState } from "react";
import { swatches } from "./circle.js";
import { normalize } from "./layout.js";
import { tr } from "./i18n.js";
import {
  initialFilter,
  isPrintMark,
  matchesMark,
  selectMarks,
} from "./printMarks.js";
import "./print-marks.css";

const groups = {
  all: "全部标记",
  starred: "星标",
  requests: "有购买需求",
  pending: "待购",
  team: "队伍摊位",
};
const chunk = 40;

function MarkList({
  booths,
  filter,
  onChange,
  excluded,
  selected,
  query,
  search,
}) {
  const [limit, setLimit] = useState(chunk);
  const q = normalize(query).toLowerCase();
  const matches = q
    ? booths.filter((b) =>
        normalize([b.hall, b.space, b.name].join(" "))
          .toLowerCase()
          .includes(q),
      )
    : booths;
  const checked = q
    ? matches.filter((b) => !excluded.has(b.id)).length
    : selected;
  function selectOnlyMatches() {
    const cleared = selectMarks(filter, booths, false);
    onChange(selectMarks(cleared, matches, true));
  }
  return (
    <details className="pm-individual">
      <summary>
        逐个选择{" "}
        <span aria-live="polite">
          {checked} / {matches.length}
        </span>
      </summary>
      <input
        type="search"
        placeholder="搜索摊位号或社团"
        aria-label="搜索摊位号或社团"
        value={query}
        onChange={(e) => {
          search(e.target.value);
          setLimit(chunk);
        }}
      />
      {q && <small>搜索只缩小列表范围，不会改变已选标记。</small>}
      {matches.length ? (
        <>
          <div className="pm-selection">
            {q && matches.length < booths.length && (
              <button
                type="button"
                disabled={checked === matches.length && checked === selected}
                onClick={selectOnlyMatches}
              >
                仅选匹配项
              </button>
            )}
            <button
              type="button"
              disabled={checked === matches.length}
              onClick={() => onChange(selectMarks(filter, matches, true))}
            >
              全选匹配项
            </button>
            <button
              type="button"
              disabled={!checked}
              onClick={() => onChange(selectMarks(filter, matches, false))}
            >
              取消匹配项
            </button>
          </div>
          <div className="pm-scroll" key={q}>
            {matches.slice(0, limit).map((b) => (
              <label key={b.id}>
                <input
                  type="checkbox"
                  checked={!excluded.has(b.id)}
                  onChange={(e) =>
                    onChange(selectMarks(filter, [b], e.target.checked))
                  }
                />
                <span>
                  <strong>{[b.hall, b.space].filter(Boolean).join(" ")}</strong>
                  {(b.hall || b.space) && b.name ? " · " : ""}
                  {b.name}
                </span>
              </label>
            ))}
            {limit < matches.length && (
              <button type="button" onClick={() => setLimit(limit + chunk)}>
                更多
              </button>
            )}
          </div>
        </>
      ) : (
        <small>没有匹配的摊位</small>
      )}
    </details>
  );
}

export function PrintMarks({ booths, filter, onChange }) {
  const [query, search] = useState("");
  const marks = booths.filter(isPrintMark);
  const candidates = marks.filter((b) => matchesMark(b, filter));
  const excluded = new Set(filter.excluded);
  const selected = candidates.filter((b) => !excluded.has(b.id)).length;
  const colors = [
    ...new Set([...marks.map((b) => b.color || 0), ...filter.colors]),
  ].sort((a, b) => a - b);
  function toggleColor(color) {
    onChange({
      ...filter,
      colors: filter.colors.includes(color)
        ? filter.colors.filter((c) => c !== color)
        : [...filter.colors, color],
    });
  }
  return (
    <details className="print-marks" open>
      <summary>
        筛选标记{" "}
        <span>
          {selected} / {marks.length}
        </span>
      </summary>
      <div className="pm-selection">
        <select
          aria-label="筛选标记"
          value={filter.group}
          onChange={(e) => onChange({ ...filter, group: e.target.value })}
        >
          {Object.entries(groups).map(([key, label]) => (
            <option key={key} value={key}>
              {tr(label)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={
            !query &&
            filter.group === "all" &&
            !filter.colors.length &&
            !excluded.size
          }
          onClick={() => {
            search("");
            onChange(initialFilter);
          }}
        >
          重置筛选
        </button>
      </div>
      {colors.length > 0 && (
        <div role="group" className="pm-colors" aria-label="收藏色">
          {colors.map((i) => (
            <button
              key={i}
              type="button"
              aria-label={i ? tr("收藏色") + " " + i : tr("无收藏色")}
              aria-pressed={filter.colors.includes(i)}
              onClick={() => toggleColor(i)}
            >
              <i style={{ backgroundColor: swatches[i] }} />
              {i || tr("无收藏色")}
            </button>
          ))}
        </div>
      )}
      <MarkList
        query={query}
        search={search}
        booths={candidates}
        filter={filter}
        onChange={onChange}
        excluded={excluded}
        selected={selected}
      />
    </details>
  );
}
