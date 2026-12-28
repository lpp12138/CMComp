import React from "react";
import { Plus } from "lucide-react";
import { BoothOrder } from "./Shopping.jsx";
import { tr } from "./i18n";
import "./map-items.css";

export function MapItems({ booth, rows, purchase, onAdd, busy }) {
  if (!onAdd) return <BoothOrder booth={booth} rows={rows} />;
  return (
    <div className="map-items">
      <div className="map-items-head">
        <BoothOrder booth={booth} rows={rows} hasChecklist />
        <button
          type="button"
          className="flat"
          data-add-item=""
          aria-label={tr("添加物品") + " · " + booth.name}
          disabled={busy}
          onClick={() => onAdd(booth.id)}
        >
          <Plus size={16} />
          {tr("添加物品")}
        </button>
      </div>
      {rows?.map((item) => purchase(item, booth))}
    </div>
  );
}
