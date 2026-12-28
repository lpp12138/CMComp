import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal, Star, X } from "lucide-react";
import { BoothSearchInput } from "./BoothSearchInput.jsx";
import { MarkColors, MarkList } from "./PrintMarks.jsx";
import { tr } from "./i18n.js";
import { boothMatcher } from "./layout.js";
import { isPrintMark } from "./printMarks.js";
import { isPending, walkCandidates, walkGroups } from "./walkFilters.js";
import "./walk-filters.css";

export function WalkFilters(props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="walk-filter-toggle"
        type="button"
        title={tr("地图筛选")}
        aria-label={tr("地图筛选")}
        aria-description={
          props.active ? tr("已筛选") + " · " + props.count : undefined
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        data-active={props.active || undefined}
        data-count={props.count > 99 ? "99+" : props.count}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal />
        <span>{tr("筛选")}</span>
      </button>
      {open &&
        createPortal(
          <FilterDialog {...props} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function FilterDialog({
  booths,
  count,
  filter,
  active,
  onChange,
  onReset,
  onClose,
  hallCounts,
  hallFilter,
  onHall,
  query,
  onSearch,
  todo,
  onTodo,
}) {
  const dialog = useRef(null);
  const [pickerQuery, searchPicker] = useState("");
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const matches = boothMatcher(query);
  const candidates = walkCandidates(booths, filter).filter(
    (b) =>
      (!hallFilter || b.hall === hallFilter) &&
      matches(b) &&
      (!todo || isPending(b)),
  );
  const excluded = new Set(filter.excluded);
  const { starred } = filter;
  return (
    <dialog
      className="walk-filters"
      ref={dialog}
      aria-label={tr("地图筛选")}
      onClose={(e) => {
        if (!e.currentTarget.open) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current.close();
      }}
    >
      <div className="walk-filters-head">
        <strong>{tr("地图筛选")}</strong>
        <span role="status">
          {count} / {booths.length}
        </span>
        <button
          type="button"
          aria-label={tr("关闭")}
          onClick={() => dialog.current.close()}
        >
          <X />
        </button>
      </div>
      <div className="walk-filters-body print-marks">
        {todo && (
          <button
            type="button"
            className="walk-todo"
            onClick={() => onTodo(false)}
          >
            {tr("图层")} · {tr("仅看待购")} <X />
          </button>
        )}
        <div className="walk-groups" role="group" aria-label={tr("筛选标记")}>
          <button
            type="button"
            aria-pressed={!!starred}
            onClick={() =>
              onChange({
                ...filter,
                starred: !starred,
              })
            }
          >
            <Star fill={starred ? "currentColor" : "none"} />
            {tr("星标")}
          </button>
          {Object.entries(walkGroups).map(([group, label]) => (
            <button
              type="button"
              key={group}
              aria-pressed={
                filter.group === group && !(starred && group === "all")
              }
              onClick={() =>
                onChange({
                  ...filter,
                  starred: group === "all" ? false : starred,
                  group: filter.group === group ? "all" : group,
                })
              }
            >
              {tr(label)}
            </button>
          ))}
        </div>
        <div className="walk-search">
          <BoothSearchInput
            aria-label={tr("搜索社团、摊位号")}
            placeholder={tr("搜索社团、摊位号")}
            query={query}
            search={onSearch}
          />
          <select
            aria-label={tr("筛选展馆")}
            value={hallFilter}
            onChange={(e) => onHall(e.target.value)}
          >
            <option value="">{tr("全部展馆")}</option>
            {hallCounts.map(([hall, n]) => (
              <option value={hall} key={hall}>
                {tr(hall)} · {n}
              </option>
            ))}
          </select>
        </div>
        <MarkColors
          marks={booths.filter(isPrintMark)}
          filter={filter}
          onChange={onChange}
        />
        <MarkList
          booths={candidates}
          filter={filter}
          onChange={onChange}
          excluded={excluded}
          selected={count}
          query={pickerQuery}
          search={searchPicker}
        />
      </div>
      <div className="walk-filters-actions">
        <button
          type="button"
          disabled={!active && !todo && !pickerQuery}
          onClick={() => {
            searchPicker("");
            onReset();
          }}
        >
          {tr("清除筛选")}
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => dialog.current.close()}
        >
          {tr("查看地图")}
        </button>
      </div>
    </dialog>
  );
}
