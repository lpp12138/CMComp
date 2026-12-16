import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Plus,
  Trash2,
  ListChecks,
  Map as MapIcon,
} from "lucide-react";
import { language, tr } from "./i18n.js";
import { c109 } from "./layout.js";
import { hallBoxes, stops, eventNodes, layersList } from "./venueData.js";
import {
  atlasKey,
  read,
  initialLayers,
  emptyRoute,
  mapBooths,
  routePoints,
  walkingRoute,
  floorBounds,
} from "./mapScene.js";
import { islandView } from "./mapIslands.js";
import { pointName } from "./Overview.jsx";
import { purchaseCsv, purchasePages } from "./purchaseExport.js";
import { mapPdf } from "./mapPdf.js";
import { PrintPreview } from "./PrintPreview.jsx";
import { PrintMarks } from "./PrintMarks.jsx";
import { filterMarks, initialFilter } from "./printMarks.js";
import { exportPlan } from "./printPlan.js";
import "./print-map.css";

function download(blob, name) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const single = { cols: 1, rows: 1 };
const primary = {
  purchases: "购买内容",
  numbers: "摊位号",
  markedNumbers: "仅标记显示摊位号",
  names: "社团名称",
  thumbnails: "摊位缩略图",
  colors: "收藏色",
  note: "个人备注",
  qty: "需求数量",
};
function LayerChecks({ options, layers, setLayers }) {
  return (
    <div className="print-checks">
      {Object.entries(options).map(([key, label]) => (
        <label key={key}>
          <input
            type="checkbox"
            disabled={key === "markedNumbers" && !layers.numbers}
            checked={!!layers[key]}
            onChange={() => setLayers({ ...layers, [key]: !layers[key] })}
          />
          {tr(label)}
        </label>
      ))}
    </div>
  );
}
function PrintList({ rows }) {
  if (!rows.length) return <p>当天暂无购买需求</p>;
  return (
    <div className="print-list">
      <table>
        <thead>
          <tr>
            {["摊位", "物品名称", "需求人", "单价", "已购", "待购", "小计"].map(
              (v) => (
                <th key={v}>{tr(v)}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                {r.hall} {r.space}
                <small>{r.circle}</small>
              </td>
              <td>
                {r.name}
                <small>
                  {r.bundle} {r.limit && tr("限购") + " " + r.limit}
                </small>
              </td>
              <td>{r.requester}</td>
              <td>¥{r.price}</td>
              <td>
                {r.purchased} / {r.quantity}
              </td>
              <td>{r.remaining}</td>
              <td>¥{r.subtotal}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={6}>{tr("预计")}</th>
            <th>
              ¥{rows.reduce((n, r) => n + r.subtotal, 0).toLocaleString()}
            </th>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function PrintMap({
  event,
  day,
  team,
  scope,
  booths,
  rows,
  imageUrl,
  lastView,
}) {
  const key = atlasKey(event, day, team, scope);
  const detail = c109(event);
  const [saved] = useState(() => read("cmcomp.layers.v2", initialLayers));
  const [walk] = useState(() => read(key + ".walk", emptyRoute));
  const [layers, setLayers] = useState(() => ({
    ...saved.layers,
    markedNumbers: true,
  }));
  const [radius, setRadius] = useState(saved.radius ?? "all");
  const [filter, setFilter] = useState(() =>
    saved.layers.todo ? { ...initialFilter, group: "pending" } : initialFilter,
  );
  const [list, setList] = useState(false);
  const [edge, setEdge] = useState(2048);
  const [format, setFormat] = useState("pdf");
  const [listFormat, setListFormat] = useState("pdf");
  const [job, setJob] = useState("");
  const [notice, setNotice] = useState("");
  const controller = useRef(null);
  const [local, setLocal] = useState(null);
  const [origin] = useState(() =>
    lastView?.key === key && (lastView.floor || imageUrl)
      ? lastView
      : { floor: 1, rect: floorBounds[1] },
  );
  const [sheets, setSheets] = useState(() => [
    { area: "view", ...origin, base: origin.rect, grid: single },
  ]);
  const [active, setActive] = useState(0);
  const sheet = sheets[active];
  const { floor, area, rect, grid } = sheet;
  const total = sheets.reduce((sum, s) => sum + s.grid.rows * s.grid.cols, 0);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!imageUrl) return;
    const image = new Image();
    image.onload = () =>
      setLocal({ image, ratio: image.naturalWidth / image.naturalHeight });
    image.onerror = () => setNotice(tr("本地底图无法载入"));
    image.src = imageUrl;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [imageUrl]);
  const filtered = useMemo(() => filterMarks(booths, filter), [booths, filter]);
  const items = useMemo(() => {
    const ids = new Set(filtered.map((b) => b.id));
    return rows.filter((r) => ids.has(r.boothId));
  }, [filtered, rows]);
  const scene = useMemo(() => {
    const { marked, destinations } = mapBooths(filtered, detail, false);
    const points = routePoints(destinations, walk, detail, day);
    const route = walkingRoute(points, walk, detail, day);
    return {
      day,
      detail,
      marked,
      route,
      blockades: walk.barriers,
      closed: walk.closed,
      rows: items,
      tr,
      pointName,
    };
  }, [filtered, items, walk, day, detail]);
  const islands = useMemo(
    () =>
      detail && radius !== "all"
        ? islandView(day, 1, scene.marked, +radius)
        : null,
    [detail, radius, day, scene.marked],
  );
  const byFloor = useMemo(
    () =>
      [0, 1, 2, 3, 4].map((f) => ({
        ...scene,
        layers,
        edge,
        floor: f,
        islands: f === 1 ? islands : null,
        paper: f === 0 && local ? { ...local, booths: filtered } : null,
        enabled: [
          ...Object.values(stops),
          ...(detail ? eventNodes : []),
        ].filter((p) => p.floor === f && layers[p.kind]),
      })),
    [scene, layers, edge, islands, local, filtered, detail],
  );
  const areas = { view: { ...origin, title: tr("当前视野") } };
  for (const [f, box] of Object.entries(floorBounds))
    areas["floor" + f] = {
      floor: +f,
      rect: box,
      title: tr("当前整层") + " · " + f + "F",
    };
  if (detail)
    for (const p of Object.values(hallBoxes))
      areas[p.group] = {
        floor: p.floor,
        title: tr(p.name),
        rect: { x: p.x - 2, y: p.y - 2, w: p.w + 4, h: p.h + 4 },
      };
  if (local)
    areas.local = {
      floor: 0,
      title: tr("本地底图"),
      rect: { x: 0, y: 0, w: 100, h: 100 / local.ratio },
    };
  function patch(diff) {
    setNotice("");
    setSheets((prev) =>
      prev.map((v, i) => (i === active ? { ...v, ...diff } : v)),
    );
  }
  function choose(area) {
    const { rect, floor } = areas[area];
    patch({ area, rect, base: rect, floor });
    if (floor === 4 && !layers.companies)
      setLayers({ ...layers, companies: true });
  }
  function add() {
    setSheets([...sheets, { ...sheet, grid: single }]);
    setActive(sheets.length);
  }
  function remove() {
    setSheets(sheets.filter((_, i) => i !== active));
    setActive(Math.max(0, active - 1));
  }
  async function save() {
    const abort = new AbortController();
    controller.current = abort;
    setNotice("");
    setJob(tr("生成中…"));
    const context = { event, day, tr, language };
    try {
      let file;
      if (list) {
        const blob =
          listFormat === "csv"
            ? purchaseCsv(items, tr)
            : await mapPdf(await purchasePages(items, context));
        file = { blob, ext: listFormat };
      } else {
        const plan = sheets.map((s) => ({
          ...s,
          title: areas[s.area].title,
          options: byFloor[s.floor],
        }));
        file = await exportPlan(
          plan,
          format,
          context,
          (i, n) => setJob(i + " / " + n),
          abort.signal,
        );
      }
      if (abort.signal.aborted) return;
      download(
        file.blob,
        [event, "Day" + day, list ? "purchases" : "map"].join("-") +
          "." +
          file.ext,
      );
      setNotice(
        [
          file.omitted &&
            file.omitted + " " + tr("处标注空间不足，请查看购买列表。"),
          file.missing && tr("部分图片无法载入，已保留摊位信息。"),
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (err) {
      if (!abort.signal.aborted) {
        console.error(err);
        setNotice(tr("生成失败，请尝试较小尺寸或关闭缩略图。"));
      }
    } finally {
      setJob("");
    }
  }
  const busy = !!job;
  const waitForPaper = sheets.some((s) => s.floor === 0) && !local;
  return (
    <section className="print-map">
      <div className="print-work">
        <div className="print-toolbar">
          <button
            aria-pressed={!list}
            disabled={busy}
            onClick={() => setList(false)}
          >
            <MapIcon size={16} />
            地图预览
          </button>
          <button
            aria-pressed={list}
            disabled={busy}
            onClick={() => setList(true)}
          >
            <ListChecks size={16} />
            购买列表
          </button>
          {!list && (
            <strong>
              {total} {language === "en" && total === 1 ? "page" : tr("页")}
            </strong>
          )}
        </div>
        {list ? (
          <PrintList rows={items} />
        ) : (
          <>
            <div className="print-sheets">
              {sheets.map((s, i) => (
                <button
                  key={i}
                  disabled={busy}
                  aria-pressed={i === active}
                  onClick={() => setActive(i)}
                >
                  {i + 1} · {areas[s.area]?.title}
                </button>
              ))}
              <button disabled={busy} onClick={add}>
                <Plus size={15} />
                添加视图
              </button>
              {sheets.length > 1 && (
                <button disabled={busy} aria-label="移除视图" onClick={remove}>
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            {!floor && !local ? (
              <p>本地底图</p>
            ) : (
              <PrintPreview
                options={byFloor[floor]}
                startPage={
                  1 +
                  sheets
                    .slice(0, active)
                    .reduce((sum, s) => sum + s.grid.cols * s.grid.rows, 0)
                }
                rect={rect}
                grid={grid}
                disabled={busy}
                onChange={(rect) => patch({ rect })}
                onReset={() => patch({ rect: sheet.base })}
              />
            )}
          </>
        )}
        <div className="print-save">
          <select
            aria-label="导出格式"
            disabled={busy}
            value={list ? listFormat : format}
            onChange={(e) => (list ? setListFormat : setFormat)(e.target.value)}
          >
            <option value="pdf">PDF · A4</option>
            {list ? (
              <option value="csv">CSV</option>
            ) : (
              <>
                <option value="png">{total === 1 ? "PNG" : "PNG · ZIP"}</option>
                <option value="html">交互式 HTML</option>
              </>
            )}
          </select>
          {!list && (
            <select
              aria-label="图片长边"
              disabled={busy}
              value={edge}
              onChange={(e) => setEdge(+e.target.value)}
            >
              <option value="2048">2048 px</option>
              <option value="4096">4096 px</option>
            </select>
          )}
          {busy ? (
            <button onClick={() => controller.current?.abort()}>
              {job} · {tr("取消")}
            </button>
          ) : (
            <button
              className="primary"
              disabled={list ? !items.length : waitForPaper}
              onClick={save}
            >
              <Download />
              导出
            </button>
          )}
        </div>
        {notice && <small role="status">{notice}</small>}
      </div>
      <fieldset className="print-controls" disabled={busy}>
        {!list && (
          <div className="print-settings">
            <label>
              导出范围
              <select
                aria-label="导出范围"
                value={area}
                onChange={(e) => choose(e.target.value)}
              >
                {Object.entries(areas).map(([id, v]) => (
                  <option key={id} value={id}>
                    {v.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              分页
              <select
                aria-label="分页"
                value={grid.cols + "x" + grid.rows}
                onChange={(e) => {
                  const [cols, rows] = e.target.value.split("x").map(Number);
                  patch({ grid: { cols, rows } });
                }}
              >
                <option value="1x1">单页</option>
                <option value="2x1">2 × 1</option>
                <option value="1x2">1 × 2</option>
                <option value="2x2">2 × 2</option>
                <option value="3x2">3 × 2</option>
                <option value="3x3">3 × 3</option>
              </select>
            </label>
            {detail && floor === 1 && (
              <label>
                摊位显示
                <select
                  aria-label="摊位显示"
                  value={radius}
                  onChange={(e) => setRadius(e.target.value)}
                >
                  <option value="all">全部摊位</option>
                  <option value="0">仅标记</option>
                  <option value="1">标记及周围 1 桌</option>
                  <option value="2">标记及周围 2 桌</option>
                </select>
              </label>
            )}
            <small>
              拖动和缩放预览调整范围。添加视图可将多个展馆合并导出。
            </small>
          </div>
        )}
        <PrintMarks booths={booths} filter={filter} onChange={setFilter} />
        {!list && (
          <>
            <strong>地图图层</strong>
            <LayerChecks
              options={primary}
              layers={layers}
              setLayers={setLayers}
            />
            <details>
              <summary>更多图层</summary>
              {layersList.map(([group, opts]) => {
                const others = Object.fromEntries(
                  Object.entries(opts).filter(
                    ([id]) =>
                      !(id in primary) && !["mini", "todo"].includes(id),
                  ),
                );
                return Object.keys(others).length ? (
                  <div key={group}>
                    <small>{tr(group)}</small>
                    <LayerChecks
                      options={others}
                      layers={layers}
                      setLayers={setLayers}
                    />
                  </div>
                ) : null;
              })}
            </details>
            {!detail && floor !== 0 && <small>场馆示意 · 本届配置待公布</small>}
          </>
        )}
        <small>筛选应用于所有视图和购买列表。</small>
      </fieldset>
    </section>
  );
}
