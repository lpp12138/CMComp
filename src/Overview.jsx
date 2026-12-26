import { resolveSpace } from "./layout.js";
import { indexRoutePoints, manualStop, replanPending } from "./mapScene.js";
import React, { useState } from "react";
import {
  MapPin,
  RotateCcw,
  ArrowRightLeft,
  X,
  Route,
  Check,
  ChevronRight,
} from "lucide-react";
import { hallBoxes, layersList, links, presets, desks } from "./venueData.js";
import { tr } from "./i18n.js";
import "./overview.css";

export function LayerPanel({
  children,
  value,
  apply,
  toggle,
  reset,
  close,
  hideAux,
  setRadius,
}) {
  return (
    <section className="atlas-panel" aria-label="图层设置">
      <div className="atlas-header">
        <strong>地图图层</strong>
        <button onClick={close} aria-label="关闭图层">
          <X />
        </button>
      </div>
      {children}
      {setRadius && (
        <div className="map-density">
          <label>
            摊位显示
            <select
              aria-label="摊位显示"
              value={value.radius ?? "all"}
              onChange={(e) =>
                setRadius(
                  e.target.value === "all" ? null : Number(e.target.value),
                )
              }
            >
              <option value="all">全部摊位</option>
              <option value="0">仅标记</option>
              <option value="1">标记及周围 1 桌</option>
              <option value="2">标记及周围 2 桌</option>
            </select>
          </label>
          {value.radius != null && (
            <small>
              保留收藏、自建和有需求的摊位及所选邻桌，其余按岛画框。队伍摊位也会保留。
            </small>
          )}
        </div>
      )}

      <div className="atlas-presets">
        {Object.entries(presets).map(([id, [label]]) => (
          <button
            key={id}
            type="button"
            onClick={() => apply(id)}
            aria-pressed={id === value.preset}
          >
            {id === value.preset && <Check size={14} />}
            {tr(label)}
          </button>
        ))}
      </div>
      <div className="atlas-quick">
        <button onClick={hideAux}>隐藏辅助图层</button>
        <button onClick={reset}>
          <RotateCcw size={14} />
          恢复默认
        </button>
      </div>
      {layersList.map(([name, options]) => (
        <fieldset key={name}>
          <legend>{tr(name)}</legend>
          {Object.entries(options).map(([id, label]) => (
            <label className="check" key={id}>
              <input
                type="checkbox"
                checked={!!value.layers[id]}
                onChange={() => toggle(id)}
              />
              {tr(label)}
            </label>
          ))}
        </fieldset>
      ))}
      <small>
        仅显示已确认资料。单向通行暂无已核实路段。图层显隐不改变路线。
      </small>
    </section>
  );
}
export function pointName(p) {
  if (p.code) return p.names?.join(" / ") ?? p.name;
  const name = tr(p.name);
  if (name === p.name && p.id.startsWith("wc-"))
    return (
      p.floor +
      "F · " +
      tr(hallBoxes[p.group].name) +
      " " +
      tr("卫生间") +
      " " +
      name.split(" ").at(-1)
    );
  if (name === p.name && p.id.startsWith("east") && p.kind === "lift")
    return p.floor + "F · " + tr("东 " + p.id[4]) + " " + tr("电梯");
  return p.floor + "F · " + name;
}
function Destination({ name, point, options, set, day }) {
  const [text, type] = useState(null);
  const q = text?.normalize("NFKC").toLowerCase().trim();
  const filtered = options
    .filter(
      (p) => !q || pointName(p).normalize("NFKC").toLowerCase().includes(q),
    )
    .slice(0, 35);
  const cell = day && q && resolveSpace(q, day);
  if (cell && !filtered.some((p) => p.code === cell.code))
    filtered.unshift(desks.get(cell.code));
  return (
    <div className="atlas-destination">
      <label>
        {tr(name)}
        <input
          type="search"
          value={text ?? (point ? pointName(point) : "")}
          placeholder="搜索摊位或设施"
          onFocus={() => type("")}
          onClick={() => {
            if (text === null) type("");
          }}
          onBlur={() => type(null)}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              filtered.length &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              set(filtered[0]);
              e.currentTarget.blur();
            }
          }}
        />
      </label>
      {text !== null && (
        <div className="atlas-places">
          {filtered.map((p) => (
            <button
              key={p.id}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                set(p);
                type(null);
              }}
            >
              {pointName(p)}
            </button>
          ))}
          {!filtered.length && <small>没有匹配位置</small>}
        </div>
      )}
    </div>
  );
}

export function WalkPanel({
  day,
  points,
  pointsById = indexRoutePoints(points),
  route,
  settings,
  update,
  close,
  jump,
  pending,
  block,
  finish,
  clear,
  detail,
}) {
  const [adding, add] = useState(false);
  const { mode, start, end, via, closed, avoid, barriers } = settings;
  const autoStops = settings.autoStops || [];
  const get = (id) => pointsById.get(id);
  const viaIds = adding && new Set(via);
  const options = adding && points.filter(
    (p) => p !== get(start) && p !== get(end) && !viaIds.has(p.id),
  );
  const toggle = (arr, v) =>
    arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
  const scope = detail ? ["e123", "e7", "w12", "s12", "w34", "s34"] : [];
  const conflicts = avoid.filter((group) =>
    route?.failed?.some((point) => point.group === group),
  );
  return (
    <section className="atlas-panel atlas-walk" aria-label="路线设置">
      <div className="atlas-header">
        <strong>
          <Route size={18} /> 步行路线
        </strong>
        <button onClick={close} aria-label="关闭路线">
          <X />
        </button>
      </div>
      <small>
        按公开场馆资料估算，非实时通行指引。出入口、无障碍通行及管制以现场为准。
      </small>
      <div className="atlas-endpoints">
        <div>
          <Destination
            day={detail ? day : null}
            name="起点"
            point={get(start)}
            set={(p) => update(manualStop(settings, "start", p.id))}
            options={points}
          />
          <Destination
            day={detail ? day : null}
            name="终点"
            point={get(end)}
            set={(p) => update(manualStop(settings, "end", p.id))}
            options={points}
          />
        </div>
        <button
          title="交换起终点"
          onClick={() =>
            update({
              start: end, end: start, via: [...via].reverse(),
              autoStops: autoStops.filter((id) => id !== end),
            })
          }
        >
          <ArrowRightLeft />
        </button>
      </div>
      <div className="atlas-quick">
        <button onClick={() => add(!adding)}>添加必经点</button>
        <button
          disabled={!pending.length && !autoStops.length}
          onClick={() => update(replanPending(settings, pending))}
        >
          {autoStops.length ? tr("重算剩余待购 ·") : tr("加入待购摊位 ·")} {pending.length}
        </button>
      </div>
      {adding && (
        <Destination
          day={detail ? day : null}
          name="途经"
          set={(p) => {
            update(manualStop(settings, "via", p.id));
            add(false);
          }}
          options={options}
        />
      )}
      {via.map((id) => (
        <div className="atlas-via" key={id}>
          <span>{get(id) ? pointName(get(id)) : tr("位置已失效")}</span>
          <button
            onClick={() => update({
              via: toggle(via, id),
              autoStops: autoStops.filter((v) => v !== id),
            })}
            aria-label="移除必经点"
          >
            <X size={15} />
          </button>
        </div>
      ))}
      <label className="atlas-strategy">
        规划方式
        <select value={mode} onChange={(e) => update({ mode: e.target.value })}>
          <option value="short">按估算距离排序</option>
          <option value="manual">按添加顺序</option>
          <option value="priority">优先高优先级摊位</option>
          <option value="halls">减少跨馆</option>
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          name="accessible"
          checked={!!settings.accessible}
          onChange={(e) => update({ accessible: e.target.checked })}
        />
        无障碍 · 避开楼梯和扶梯
      </label>
      <details>
        <summary>
          避开区域与临时封闭 · {closed.length + avoid.length + barriers.length}
        </summary>
        {detail && (
          <>
            <div className="atlas-quick">
              <button onClick={block}>在图上标记封闭点</button>
              <button
                onClick={() => update({ barriers: [], closed: [], avoid: [] })}
              >
                全部清除
              </button>
            </div>
            {barriers.map((v, i) => (
              <div key={i} className="atlas-via">
                <span>
                  {tr(hallBoxes[v.group].name)} · {i + 1}
                </span>
                <button
                  onClick={() =>
                    update({ barriers: barriers.filter((_, n) => n !== i) })
                  }
                >
                  撤销
                </button>
              </div>
            ))}
            <fieldset>
              <legend>避开指定场馆</legend>
              {scope.map((group) => (
                <label className="check" key={group}>
                  <input
                    type="checkbox"
                    checked={avoid.includes(group)}
                    onChange={() => update({ avoid: toggle(avoid, group) })}
                  />
                  {tr(hallBoxes[group].name)}
                </label>
              ))}
            </fieldset>
          </>
        )}
        <p>关闭通道</p>
        {links.map(({ id, a, b }) => (
          <label className="check" key={id}>
            <input
              type="checkbox"
              checked={closed.includes(id)}
              onChange={() => update({ closed: toggle(closed, id) })}
            />
            {pointName(a)} → {pointName(b)}
          </label>
        ))}
      </details>
      {route?.failed ? (
        <p role="alert">
          {pointName(route.failed[0])} → {pointName(route.failed[1])}{" "}
          {conflicts.length ? (
            <>
              {"· "}路线点位于已避开的场馆{" "}
              {conflicts
                .map((group) => tr(hallBoxes[group]?.name ?? group))
                .join(" / ")}
              <button
                onClick={() =>
                  update({
                    avoid: avoid.filter((group) => !conflicts.includes(group)),
                  })
                }
              >
                取消避开冲突场馆
              </button>
            </>
          ) : (
            "·暂无已确认的可行路线"
          )}
        </p>
      ) : (
        route && (
          <>
            <div className="atlas-summary">
              <strong>约 {Math.round(route.metres)} m</strong> ·{" "}
              {route.legs.length} 段
            </div>
            {route.legs.map(({ a, b, edges, metres }, i) => (
              <div className="atlas-leg" key={i}>
                <button onClick={() => jump(b)}>
                  <span>
                    {i + 1}. {pointName(b)}
                  </span>
                  <small>≈ {Math.round(metres)} m</small>
                  <ChevronRight size={16} />
                </button>
                <small>
                  {[a, ...edges.slice(0, -1).map((e) => e.b)].map((p, j) => (
                    <React.Fragment key={j}>
                      {j > 0 && " → "}
                      <button
                        className="atlas-leg-step"
                        onClick={() => jump(p)}
                      >
                        {pointName(p)}
                      </button>
                    </React.Fragment>
                  ))}
                </small>
              </div>
            ))}
            <button className="primary" onClick={finish}>
              <MapPin size={16} />
              在地图查看
            </button>
            {route.order.length > 2 && (
              <small>多点顺序为就近建议，优先保留起点和终点。</small>
            )}
          </>
        )
      )}
      <button onClick={clear}>清除路线</button>
    </section>
  );
}
