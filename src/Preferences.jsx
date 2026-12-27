import "./team-mobile.css";
import React, { useState, useSyncExternalStore } from "react";
import { events, activeEvent, switchEvent } from "./events";
import { tr, translateFor, languageNames, chooseLanguage } from "./i18n";
import { Languages } from "lucide-react";

const systemDark = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
function watchTheme(notify) {
  systemDark?.addEventListener("change", notify);
  return () => systemDark?.removeEventListener("change", notify);
}
const systemTheme = () => (systemDark?.matches ? "dark" : "light");

function appearance() {
  return {
    theme: localStorage["cmcomp.theme"] || "light",
    density: localStorage["cmcomp.density"] || "standard",
    scale: Number(localStorage["cmcomp.scale"]) || 1,
  };
}

function followSystem() {
  document.documentElement.dataset.theme = systemTheme();
}

// Keep following the OS even after the settings panel closes.
export function applyAppearance({ theme, density, scale } = appearance()) {
  const root = document.documentElement;
  if (theme === "auto") watchTheme(followSystem);
  else systemDark?.removeEventListener("change", followSystem);
  root.dataset.theme = theme === "auto" ? systemTheme() : theme;
  root.dataset.density = density;
  root.style.setProperty("--type-scale", scale);
}

export function Preferences({ inherit, t, local }) {
  const [{ theme, density, scale }, setAppearance] = useState(appearance);
  const [failed, setFailed] = useState(false);
  const automatic = useSyncExternalStore(watchTheme, systemTheme, systemTheme);
  function change(key, v) {
    try {
      localStorage["cmcomp." + key] = v;
      setFailed(false);
    } catch {
      setFailed(true);
      return;
    }
    const next = appearance();
    setAppearance(next);
    applyAppearance(next);
  }
  return (
    <section className="panel preferences">
      <h3>活动与显示</h3>
      <small>切换届次会重新加载页面。显示设置会立即保存到本机。</small>
      {failed && (
        <small role="alert">显示设置未保存，请检查本机存储空间后重试。</small>
      )}
      <div className="pref-options">
        <label>
          活动届次
          <select
            aria-label="活动届次"
            value={activeEvent()}
            onChange={(e) => switchEvent(e.target.value)}
          >
            {Object.values(events).map((e) => (
              <option key={e.id} value={e.id}>
                {e.id} · {e.dates[0]} – {e.dates.at(-1).slice(-2)}
              </option>
            ))}
          </select>
        </label>
        <label>
          外观
          <select
            value={theme}
            onChange={(e) => change("theme", e.target.value)}
          >
            <option value="light">浅色</option>
            <option value="dark">深色</option>
            <option value="auto">
              {tr("跟随系统")} ·{" "}
              {automatic === "dark" ? tr("深色") : tr("浅色")}
            </option>
          </select>
        </label>
        <label>
          布局
          <select
            value={density}
            onChange={(e) => change("density", e.target.value)}
          >
            <option value="standard">标准</option>
            <option value="compact">紧凑</option>
            <option value="field">现场大按钮</option>
          </select>
        </label>
        <label>
          {tr("字号 ")}
          {Math.round(scale * 100)}%
          <input
            type="range"
            min=".9"
            max="1.4"
            step=".05"
            value={scale}
            aria-valuetext={Math.round(scale * 100) + "%"}
            onChange={(e) => change("scale", e.target.value)}
          />
        </label>
      </div>
      {t.event === "C110" && (
        <>
          <small>官方配置图待公布，可先手动安排两天的购买计划。</small>
          {local && (
            <>
              <button type="button" onClick={inherit}>
                从 C109 继承关注和采购备注
              </button>
              {t.following?.length > 0 && (
                <details>
                  <summary>{t.following.length} 个待匹配社团</summary>
                  {t.following.map((b, i) => (
                    <p key={i}>
                      {b.name} · {b.note}
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

export function LanguagePreference({ preference, onLanguage }) {
  const system = chooseLanguage("auto");
  return (
    <section
      className="panel preferences pref-language"
      aria-labelledby="pref-language-label"
    >
      <h3 id="pref-language-label">
        <Languages size={18} />
        {tr("界面语言")}
        {tr("界面语言") === "Language" ? "" : " / Language"}
      </h3>
      <select
        aria-labelledby="pref-language-label"
        value={preference}
        onChange={(e) => onLanguage(e.target.value)}
      >
        <option value="auto" lang={system}>
          {translateFor("跟随系统", system)} · {languageNames[system]}
        </option>
        {Object.entries(languageNames).map(([id, name]) => (
          <option key={id} value={id} lang={id}>
            {name}
          </option>
        ))}
      </select>
    </section>
  );
}
