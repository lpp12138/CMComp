import { SearchHistory, saveSearch } from "./SearchHistory.jsx";
import { directoryArea, directoryHall } from "./discovery.js";
import { tr, locale } from "./i18n.js";
import React, { useId, useState } from "react";
import {
  Search,
  Star,
  SlidersHorizontal,
  Sparkles,
  BookOpen,
  Check,
} from "lucide-react";
import { swatches } from "./circle.js";
import "./discovery.css";

export default function Discovery({
  booths,
  hideSearch = false,
  filtersOpen = true,
  filter = {},
  onChange,
  preferences = {},
  onPreferences,
}) {
  const [expanded, setExpanded] = useState(false);
  const typed = React.useRef(false);
  function remember() {
    if (typed.current) saveSearch(filter.query, filter.day);
    typed.current = false;
  }
  const settingsId = useId();
  const colors = preferences.colors || [];
  const marks = React.useMemo(
    () => booths.reduce((n, b) => n + (b.marked ? 1 : 0), 0),
    [booths],
  );

  const hasSignal = Boolean(
    preferences.include?.trim() ||
    preferences.exclude?.trim() ||
    colors.length ||
    (preferences.learn && marks && marks < booths.length),
  );
  const edit = (patch) => onChange({ ...filter, ...patch });
  const tune = (patch) => {
    onPreferences({ ...preferences, ...patch });
    if (!filter.preferred) edit({ preferred: true });
  };
  return (
    <section className="discovery" aria-label="查找社团">
      <div className="discovery-tools">
        {!hideSearch && (
          <div className="discovery-search">
            <Search size={18} />
            <input
              type="search"
              aria-label="搜索社团、作者、题材、简介、摊位号或物品"
              placeholder="社团、作者、题材、摊位号或物品"
              value={filter.query || ""}
              onChange={(e) => {
                typed.current = true;
                edit({ query: e.target.value });
              }}
              onBlur={remember}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) remember();
              }}
            />
            <SearchHistory onPick={(query, day) => edit({ query, day })} />
          </div>
        )}
        {filtersOpen && (
          <QuickFilters booths={booths} filter={filter} onChange={onChange} />
        )}
        <div className="discovery-rank">
          <button
            type="button"
            aria-pressed={!!filter.preferred}
            onClick={() => {
              if (!filter.preferred && !hasSignal) setExpanded(true);
              edit({ preferred: !filter.preferred });
            }}
          >
            <Sparkles />
            偏好优先
          </button>
          <button
            title="设置社团偏好"
            aria-label="设置社团偏好"
            type="button"
            aria-expanded={expanded}
            aria-controls={settingsId}
            onClick={() => setExpanded(!expanded)}
          >
            <SlidersHorizontal />
          </button>
        </div>
      </div>
      <div className="discovery-settings" id={settingsId} hidden={!expanded}>
        <div className="discovery-heading">
          <strong>社团偏好</strong>
          <small>
            多个词组用逗号或换行分隔。修改后自动开启偏好优先，关闭可查看全部社团。
          </small>
        </div>
        <PreferenceFields
          preferences={preferences}
          tune={tune}
          marks={marks}
          total={booths.length}
          onClose={() => setExpanded(false)}
        />
      </div>
    </section>
  );
}

export function CirclePreferenceSettings({
  preferences = {},
  onPreferences,
  booths = [],
  unsaved,
}) {
  return (
    <section className="panel agent-box">
      <h3>
        <SlidersHorizontal />
        社团偏好
      </h3>
      <small>{tr("多个词组用逗号或换行分隔。偏好会立即保存，在社团列表开启「偏好优先」后生效。")}</small>
      <PreferenceFields
        preferences={preferences}
        tune={(patch) => onPreferences({ ...preferences, ...patch })}
        marks={booths.filter((b) => b.marked).length}
        total={booths.length}
      />
      {unsaved && (
        <small role="alert">
          {tr("社团偏好尚未保存，本次修改仅在当前页面生效。")}
        </small>
      )}
    </section>
  );
}

function PreferenceFields({ preferences, tune, marks, total, onClose }) {
  const colors = preferences.colors || [];
  return (
    <>
      <div className="discovery-text">
        <label>
          优先显示
          <textarea
            rows={2}
            placeholder="例如 原画集、写真集、アクリル"
            value={preferences.include || ""}
            onChange={(e) => tune({ include: e.target.value })}
          />
        </label>
        <label>
          暂时隐藏
          <textarea
            rows={2}
            placeholder="不想看到的词组"
            value={preferences.exclude || ""}
            onChange={(e) => tune({ exclude: e.target.value })}
          />
        </label>
      </div>
      <div
        className="discovery-colors"
        role="group"
        aria-label="优先显示的收藏颜色"
      >
        <span>偏好颜色</span>
        {swatches.map(
          (hex, n) =>
            n > 0 && (
              <button
                type="button"
                key={n}
                aria-label={"色号 " + n}
                aria-pressed={colors.includes(n)}
                style={{ "--swatch": hex }}
                onClick={() =>
                  tune({
                    colors: colors.includes(n)
                      ? colors.filter((c) => c !== n)
                      : [...colors, n],
                  })
                }
              >
                {colors.includes(n) && <Check />}
                {n}
              </button>
            ),
        )}
      </div>
      <div className="discovery-bottom">
        <label className="check">
          <input
            type="checkbox"
            checked={!!preferences.learn}
            onChange={(e) => tune({ learn: e.target.checked })}
          />
          参考星标社团、作者、题材和颜色
        </label>
        {onClose && (
          <button className="flat" type="button" onClick={onClose}>
            收起设置
          </button>
        )}
      </div>
      {preferences.learn && (!marks || marks === total) && (
        <small>
          当前社团的星标状态都一样。区分星标后，排序会参考你的选择。
        </small>
      )}
    </>
  );
}

export function QuickFilters({ booths, filter, onChange }) {
  const edit = (patch) => onChange({ ...filter, ...patch });
  const optionOrder = React.useMemo(
    () => new Intl.Collator(locale, { numeric: true }),
    [locale],
  );
  const choices = (values, active) =>
    [...new Set([...values, active].filter(Boolean))].sort(optionOrder.compare);
  const { options, hallOptions, genreCounts } = React.useMemo(() => {
    const options = new Set();
    const hallOptions = new Set();
    const genreCounts = new Map();
    for (const booth of booths) {
      if (booth.color) options.add(booth.color);
      const hall = directoryHall(booth);
      if (filter.area && directoryArea(booth) !== filter.area) continue;
      hallOptions.add(hall);
      if (filter.day && booth.day !== filter.day) continue;
      if (filter.hall && hall !== filter.hall) continue;
      const genre = booth.genre;
      if (genre) genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
    }
    return { options, hallOptions, genreCounts };
  }, [booths, filter.area, filter.day, filter.hall]);
  const halls = choices(hallOptions, filter.hall);
  const genres = choices(genreCounts.keys(), filter.genre);
  return (
    <div className="discovery-filters">
      <button
        type="button"
        aria-pressed={!!filter.marked}
        onClick={() => edit({ marked: !filter.marked })}
      >
        <Star fill={filter.marked ? "currentColor" : "none"} />
        星标
      </button>
      <button
        type="button"
        aria-pressed={!!filter.hasMenu}
        onClick={() => edit({ hasMenu: !filter.hasMenu })}
      >
        <BookOpen />
        有品书
      </button>
      <select
        aria-label="筛选展馆"
        value={filter.hall || ""}
        onChange={(e) => edit({ hall: e.target.value })}
      >
        <option value="">全部展馆</option>
        {halls.map((h) => (
          <option key={h} value={h}>
            {tr(h)}
          </option>
        ))}
      </select>
      {genres.length > 0 && (
        <select
          aria-label="题材"
          value={filter.genre || ""}
          onChange={(e) => edit({ genre: e.target.value })}
        >
          <option value="">全部题材</option>
          {genres.map((g) => (
            <option key={g} value={g}>
              {g} ({genreCounts.get(g) || 0})
            </option>
          ))}
        </select>
      )}
      {(options.size > 0 || filter.color > 0) && (
        <select
          aria-label="收藏颜色"
          value={filter.color || 0}
          onChange={(e) => edit({ color: Number(e.target.value) })}
        >
          <option value={0}>全部颜色</option>
          {swatches.map(
            (hex, n) =>
              n > 0 &&
              (options.has(n) || filter.color === n) && (
                <option key={n} value={n} style={{ color: hex }}>
                  ● 色号 {n}
                </option>
              ),
          )}
        </select>
      )}
    </div>
  );
}
