import React, { useState } from "react";
import { tr } from "./i18n.js";
import { c109 } from "./layout.js";
import { atlasKey, readWalkSettings } from "./mapScene.js";
import { LayerPanel, useMapLayers, WalkPreferences } from "./Overview.jsx";
import "./map-settings.css";

function RouteSettings({ scope, detail, day, onMap }) {
  const [settings, set] = useState(() => readWalkSettings(scope));
  const [failed, fail] = useState(false);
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
      <WalkPreferences {...{ settings, update, detail }} />
      {failed && (
        <small role="alert">
          本机设置未能完全保存，请检查浏览器存储权限和剩余空间后重试。
        </small>
      )}
    </section>
  );
}

export function MapSettings({ t, day, local, onMap }) {
  const layerState = useMapLayers();
  const detail = c109(t.event);
  const scope = atlasKey(t.event, day, !local, t.id);
  return (
    <>
      <RouteSettings
        key={scope}
        {...{ scope, detail, day }}
        onMap={local ? onMap : null}
      />
      <LayerPanel {...layerState} showRadius={detail} />
    </>
  );
}
