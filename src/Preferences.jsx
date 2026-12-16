import "./team-mobile.css";
import { GoogleOAuthSettings } from "./SheetsTeam.jsx";
import { mobile } from "./runtime.js";
import { Install } from "./Install";
import React, { useState } from "react";
import { events, activeEvent, switchEvent } from "./events";
import { tr, languageNames, chooseLanguage } from "./i18n";
import { Languages } from "lucide-react";
export function applyAppearance() {
  const root = document.documentElement;
  const theme = localStorage["cmcomp.theme"] || "light";
  root.dataset.theme =
    theme === "auto"
      ? matchMedia("(prefers-color-scheme:dark)").matches
        ? "dark"
        : "light"
      : theme;
  root.dataset.density = localStorage["cmcomp.density"] || "standard";
  root.style.setProperty(
    "--type-scale",
    Number(localStorage["cmcomp.scale"]) || 1,
  );
}
export function Preferences({ inherit, t, local }) {
  const [scale, set] = useState(+localStorage["cmcomp.scale"] || 1);
  function change(key, v) {
    localStorage["cmcomp." + key] = v;
    applyAppearance();
  }
  return (
    <section className="panel preferences">
      <h3>活动与显示</h3>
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
            defaultValue={localStorage["cmcomp.theme"] || "light"}
            onChange={(e) => change("theme", e.target.value)}
          >
            <option value="light">浅色</option>
            <option value="dark">深色</option>
            <option value="auto">跟随系统</option>
          </select>
        </label>
        <label>
          布局
          <select
            defaultValue={localStorage["cmcomp.density"] || "standard"}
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
            onChange={(e) => {
              set(+e.target.value);
              change("scale", e.target.value);
            }}
          />
        </label>
      </div>
      {!mobile && <Install />}
      {!mobile && <GoogleOAuthSettings />}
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
      <div>
        <button
          type="button"
          aria-pressed={preference === "auto"}
          onClick={() => onLanguage("auto")}
        >
          {tr("跟随系统")} ·{" "}
          {languageNames[chooseLanguage("auto", navigator.language)]}
        </button>
        {Object.entries(languageNames).map(([id, name]) => (
          <button
            key={id}
            type="button"
            lang={id}
            aria-pressed={preference === id}
            onClick={() => onLanguage(id)}
          >
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}
