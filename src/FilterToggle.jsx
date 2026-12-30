import React from "react";
import { ChevronDown, ListFilter } from "lucide-react";
import { tr } from "./i18n.js";
import "./filter-toggle.css";

export function FilterToggle({ open, onChange, values, compact }) {
  const count = values.filter(Boolean).length;
  const label = tr("筛选") + (count ? " · " + count : "");
  return (
    <button
      type="button"
      className="filter-toggle"
      aria-label={label}
      title={label}
      aria-expanded={open}
      onClick={() => onChange(!open)}
    >
      <ListFilter aria-hidden="true" />
      {!compact && tr("筛选")}
      {count > 0 && <span>{count}</span>}
      <ChevronDown aria-hidden="true" />
    </button>
  );
}
