import React, { useMemo, useState } from "react";
import { tr } from "./i18n.js";
import { c109 } from "./layout.js";
import {
  atlasKey,
  indexedRoutePoints,
  mapBooths,
  readWalkSettings,
} from "./mapScene.js";
import {
  LayerPanel,
  useMapLayers,
  WalkPreferences,
  RouteEndpoints,
} from "./Overview.jsx";
import "./map-settings.css";

function DaySettings({ scope, detail, day, onMap, booths, layerState }) {
  const [settings, set] = useState(() => readWalkSettings(scope));
  const [failed, fail] = useState(false);
  const destinations = useMemo(
    () =>
      mapBooths(
        (booths || []).filter((b) => b.day === day),
        detail,
        false,
      ).destinations,
    [booths, day, detail],
  );
  const { points, pointsById } = useMemo(
    () => indexedRoutePoints(destinations, settings, detail, day),
    [destinations, settings, detail, day],
  );
  function update(patch) {
    try {
      // Preserve stops and closures, including edits made in a different tab.
      const next = { ...readWalkSettings(scope), ...patch };
      localStorage.setItem(scope + ".walk", JSON.stringify(next));
      set(next);
      fail(false);
    } catch {
      fail(true);
    }
  }
  return (
    <>
      <section
        className="atlas-panel atlas-walk panel map-settings"
        aria-label="路线设置"
      >
        <h3>
          {tr("步行路线")} · {tr("{day}日目").replace("{day}", day)}
        </h3>
        {onMap && (
          <button type="button" onClick={() => onMap()}>
            本地底图
          </button>
        )}
        {!detail && (
          <small>{tr("本届仅有场馆示意图，可选择设施规划路线。")}</small>
        )}
        <RouteEndpoints
          {...{ settings, update, points, pointsById, detail, day }}
        />
        <small>
          {tr(
            "选择起终点后，在同一天的地图打开「路线」，点「在地图查看」显示路线。",
          )}
        </small>
        <WalkPreferences {...{ settings, update, detail }} />
        {failed && (
          <small role="alert">
            本机设置未能完全保存，请检查浏览器存储权限和剩余空间后重试。
          </small>
        )}
      </section>
      <LayerPanel
        {...layerState}
        showRadius={detail}
        hasRoute={
          pointsById.has(settings.start) && pointsById.has(settings.end)
        }
      />
    </>
  );
}

export function MapSettings({ t, day, local, onMap, layers }) {
  const layerState = useMapLayers(layers);
  const detail = c109(t.event);
  const scope = atlasKey(t.event, day, !local, t.id);
  return (
    <DaySettings
      key={scope}
      {...{ scope, detail, day, layerState }}
      booths={t.booths}
      onMap={local ? onMap : null}
    />
  );
}
