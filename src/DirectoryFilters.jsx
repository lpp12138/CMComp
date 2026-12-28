import React from "react";
import { tr } from "./i18n.js";
import { directoryOptions, venues } from "./directoryFilters.js";

export default function DirectoryFilters({
  day,
  online,
  feed,
  filter,
  change,
}) {
  const current = online ? feed.filters || {} : filter;
  const { area = "", block = "", genre = "", sort = "" } = current;
  const { blocks, genres } = React.useMemo(() => directoryOptions(day), [day]);
  function choose(patch) {
    if (online)
      feed.searchDirectory(feed.keyword.trim(), day, { ...current, ...patch });
    else change({ ...filter, hall: "", ...patch });
  }
  return (
    <div className="dir-filters">
      <div className="dir-venues" role="group" aria-label={tr("筛选展馆")}>
        {Object.entries({ "": "全部展馆", ...venues }).map(([value, label]) => (
          <button
            type="button"
            key={value}
            aria-pressed={area === value}
            onClick={() => {
              if (area !== value) choose({ area: value });
            }}
          >
            {tr(label)}
          </button>
        ))}
      </div>
      {online && (
        <div className="dir-refine">
          <select
            aria-label={tr("区块")}
            value={block}
            onChange={(e) => choose({ block: e.target.value })}
          >
            <option value="">{tr("全部区块")}</option>
            {blocks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            aria-label={tr("题材")}
            value={genre}
            onChange={(e) => choose({ genre: e.target.value })}
          >
            <option value="">{tr("全部题材")}</option>
            {genres.map(([code, name]) => (
              <option key={code} value={code}>
                {code} · {name}
              </option>
            ))}
          </select>
          <select
            aria-label={tr("社团排序")}
            value={
              sort || (feed.applied && !area && !block && !genre ? "2" : "1")
            }
            onChange={(e) => choose({ sort: e.target.value })}
          >
            {feed.applied && !area && !block && !genre && (
              <option value="2">{tr("相关度")}</option>
            )}
            <option value="1">{tr("按摊位排列")}</option>
            <option value="0">{tr("按最新排列")}</option>
          </select>
        </div>
      )}
    </div>
  );
}
