import { paperSizes, paperBox, paperStyle } from "./printPaper.js";
import { useMenuImage } from "./menuCache.js";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useReducer,
  useCallback,
} from "react";
import {
  Download,
  Trash2,
  Copy,
  Undo2,
  Redo2,
  Type,
  Printer,
  FilePlus,
  ListChecks,
  Map as MapIcon,
  ZoomIn,
} from "lucide-react";
import { language, tr } from "./i18n.js";
import { c109 } from "./layout.js";
import { layersList } from "./venueData.js";
import { pointName } from "./Overview.jsx";
import { purchaseCsv } from "./purchaseExport.js";
import { PrintPreview } from "./PrintPreview.jsx";
import { PrintMarks } from "./PrintMarks.jsx";
import { PrintRail } from "./PrintRail.jsx";
import { NoteControls, PrintNotes } from "./PrintNotes.jsx";
import { createNote, paintNotes } from "./printNotes.js";
import {
  areasFor,
  fixedArea,
  history,
  newPage,
  nextId,
  pageSource,
  orientPage,
  splitPage,
} from "./printDocument.js";
import { exportPlan, paperCanvas, pageRects, fitPage } from "./printPlan.js";
import { renderMap } from "./mapExport.js";
import { usePrintCuts } from "./usePrintCuts.js";
import "./print-map.css";

import { PrintOutput, requestDownload } from "./PrintOutput.jsx";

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
function useSource(page, ctx) {
  const { kind, day, filter, layers, radius, floor, edge, part, pictures } =
    page;
  return useMemo(
    () => pageSource(page, ctx),
    [
      ctx,
      kind,
      day,
      filter,
      layers,
      radius,
      floor,
      edge,
      part,
      pictures,
      page.area,
      page.base,
      page.splitSource,
      page.splitSource && page.originalRect === page.base,
    ],
  );
}
function LocalImage({ url, day, loaded }) {
  const imageUrl = useMenuImage(url, undefined, false);
  useEffect(() => {
    if (!imageUrl) return;
    const image = new Image();
    image.onload = () =>
      loaded(day, {
        url,
        image,
        ratio: image.naturalWidth / image.naturalHeight,
      });
    image.onerror = () => loaded(day, null);
    image.src = imageUrl;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [url, imageUrl, day, loaded]);
  return null;
}
function StaticPage({
  paper,
  source,
  page,
  index,
  count,
  children,
  clear,
  enlarged,
}) {
  const ref = useRef(null);
  useEffect(() => {
    let stale = false;
    async function paint() {
      await source.list?.preload();
      if (stale) return;
      const canvas = paperCanvas(page, source, index, count);
      ref.current.replaceChildren(canvas);
    }
    paint();
    return () => {
      stale = true;
    };
  }, [source, page.rect, index, count]);
  return (
    <div
      className="print-preview static-page"
      data-enlarged={enlarged || undefined}
    >
      <div className="print-paper" style={paperStyle(paper, page.rect)}>
        <div
          className="print-surface"
          onPointerDown={clear}
          style={{ "--aspect": page.rect.w / page.rect.h }}
        >
          <div ref={ref} />
          {children}
        </div>
      </div>
    </div>
  );
}

// Serialize thumbnail renders so a grid split never allocates all full-size
// canvases at once. Superseded jobs are discarded before rendering.
function ThumbnailJob({ page, index, count, ctx, queue, store }) {
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      queue.current = queue.current
        .then(async () => {
          if (stale) return;
          const source = pageSource(page, ctx);
          if (source.list) await source.list.preload();
          const canvas = source.options
            ? fitPage(
                await renderMap(source.options, page.rect, page.edge, {
                  preview: true,
                  positions: page.positions,
                }),
                page,
              )
            : paperCanvas(page, source, index, count);
          if (!stale) {
            const small = document.createElement("canvas");
            const scale = 300 / Math.max(canvas.width, canvas.height);
            small.width = Math.max(1, Math.round(canvas.width * scale));
            small.height = Math.max(1, Math.round(canvas.height * scale));
            small
              .getContext("2d")
              .drawImage(canvas, 0, 0, small.width, small.height);
            paintNotes(small, page.notes);
            store(page.id, small);
          }
          canvas.width = 0;
        })
        .catch(console.error);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [page, ctx, index, count]);
  return null;
}

export function PrintMap({
  event,
  day,
  team,
  scope,
  days,
  draft,
  onBooth,
  lastView,
  onViewport,
  onConnect,
  connecting,
}) {
  const key = JSON.stringify([event, scope, team]);
  const [local, setLocal] = useState({});
  const [notice, setNotice] = useState("");
  const [job, setJob] = useState(null);
  const [result, setResult] = useState(null);
  function clearFeedback() {
    setNotice("");
    setResult(null);
  }
  const [selected, selectNote] = useState(null);
  const [enlarged, enlarge] = useState(false);
  const [format, setFormat] = useState("pdf");
  const [current, setCurrent] = useState(false);
  const [thumbs, setThumbs] = useState({});
  const queue = useRef(Promise.resolve());
  const controller = useRef(null);
  const controls = useRef(null);
  const busy = !!job;
  const loaded = useCallback((d, value) => {
    if (!value) setNotice(tr("本地底图无法载入"));
    setLocal((prev) => ({ ...prev, [d]: value }));
  }, []);
  const ctx = useMemo(
    () => ({
      event,
      team,
      scope,
      pointName,
      days: Object.fromEntries(
        Object.entries(days).map(([n, data]) => [
          n,
          { ...data, local: local[n]?.url === data.imageUrl ? local[n] : null },
        ]),
      ),
    }),
    [event, team, scope, days, local],
  );
  const views = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(ctx.days).map(([d, data]) => [
          d,
          areasFor({ event, team, scope, lastView, day: +d, ...data }),
        ]),
      ),
    [ctx, lastView],
  );
  const [state, dispatch] = useReducer(history, null, () => ({
    past: [],
    future: [],
    present:
      draft.current?.key === key
        ? draft.current.present
        : { pages: [newPage(day, "map", views[day].view)], active: 0 },
  }));
  const { pages, active, paper = "A4" } = state.present;
  const page = pages[active];
  const { layers, radius, floor, rect, kind, notes } = page;
  const map = kind === "map",
    list = kind === "list",
    detail = c109(event);
  const box = paperBox(paper, rect.w > rect.h);
  const areas = views[page.day];
  const locked = map && fixedArea(page.area);
  const source = useSource(page, ctx);
  const cuts = usePrintCuts({
    options: source.options,
    rect,
    onViewport,
    team,
    disabled: connecting,
  });
  const store = useCallback(
    (id, image) => setThumbs((old) => ({ ...old, [id]: image })),
    [],
  );
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  useEffect(() => {
    draft.current = { key, present: state.present };
  }, [state.present]);
  useEffect(() => {
    selectNote(null);
    controls.current.scrollTop = 0;
    setThumbs((old) => Object.fromEntries(pages.map((p) => [p.id, old[p.id]])));
  }, [page.id, pages.length]);
  function act(type, params = {}) {
    clearFeedback();
    dispatch({ type, ...params });
  }
  function patch(diff, group) {
    act("patch", { diff, group, time: Date.now() });
  }
  const setLayers = (layers) => patch({ layers }),
    setRadius = (radius) => patch({ radius });
  const noteProps = {
    notes,
    selected,
    onSelect: selectNote,
    onChange: (notes) => patch({ notes }, "notes"),
    disabled: busy,
  };
  function addNote() {
    const note = createNote(nextId());
    note.y += 0.1 * (notes.length % 7);
    patch({ notes: [...notes, note] });
    selectNote(note.id);
    requestAnimationFrame(() =>
      controls.current?.querySelector("textarea")?.focus(),
    );
  }
  function choose(area, d = page.day) {
    if (area === "custom") return patch({ area });
    const { rect, floor } = views[d][area];
    const next = {
      day: d,
      splitSource: undefined,
      positions: undefined,
      area,
      orientation: "auto",
      rect,
      base: rect,
      originalRect: rect,
      floor,
      layers: floor === 4 ? { ...layers, companies: true } : layers,
    };
    patch(
      fixedArea(area)
        ? orientPage(next, rect.w > rect.h ? "wide" : "tall", paper)
        : next,
    );
  }
  function add(kind) {
    const p = newPage(page.day, kind, areas.view);
    p.filter = page.filter;
    const count = kind === "list" ? pageSource(p, ctx).count : 1;
    act("insert", {
      pages: Array.from({ length: count || 1 }, (_, part) => ({
        ...p,
        id: nextId(),
        part,
      })),
    });
  }
  function insertPage(type) {
    if (type === "zoom") return duplicate(true);
    if (type !== "same") return add(type);
    const next = { ...page, id: nextId(), name: "", notes: [] };
    if (list && source.part + 1 < source.count) next.part = source.part + 1;
    act("insert", { pages: [next] });
  }
  function duplicate(zoom) {
    act("insert", {
      pages: [
        {
          ...page,
          id: nextId(),
          area: zoom ? "custom" : page.area,
          splitSource: zoom ? undefined : page.splitSource,
          positions: zoom ? undefined : page.positions,
          originalRect: zoom ? undefined : page.originalRect,
          rect: zoom
            ? {
                x: rect.x + rect.w / 4,
                y: rect.y + rect.h / 4,
                w: rect.w / 2,
                h: rect.h / 2,
              }
            : rect,
        },
      ],
    });
  }
  function split(grid) {
    const [cols, rows] = grid.split("x").map(Number);
    act("replace", {
      pages: pageRects({ rect, grid: { cols, rows } }).map((piece) =>
        splitPage(page, piece),
      ),
    });
  }
  function title(p) {
    return (
      p.name ||
      (p.kind === "blank"
        ? tr("空白页")
        : "D" +
          p.day +
          " · " +
          (p.kind === "map"
            ? p.area === "custom"
              ? tr("自定义范围")
              : views[p.day][p.area]?.title
            : tr(p.pictures ? "图文购买表" : "文字购买表") +
              " " +
              (p.part + 1)))
    );
  }
  const chosen = current ? [page] : pages;
  // List pages share immutable filters. Reuse pagination counts while editing
  // another page, without retaining any sheet canvases or loaded pictures.
  const listCount = useMemo(() => {
    const counts = new WeakMap();
    return (p) => {
      const key = p.day + ":" + !!p.pictures;
      if (!counts.has(p.filter)) counts.set(p.filter, new Map());
      const group = counts.get(p.filter);
      if (!group.has(key)) group.set(key, pageSource(p, ctx).count);
      return group.get(key);
    };
  }, [ctx]);
  const problem = useMemo(() => {
    for (const [index, p] of pages.entries()) {
      if (current && p !== page) continue;
      if (p.kind === "map" && !p.floor && !ctx.days[p.day].local)
        return { index, reason: tr("本地底图尚未就绪") };
      if (p.kind === "list") {
        const count = p === page ? source.count : listCount(p);
        if (p.part >= count)
          return {
            index,
            reason: count
              ? tr("列表已缩短，请重新选择分页或删除本页。")
              : tr("当天暂无购买需求"),
          };
      }
    }
    return null;
  }, [pages, current, page, ctx, source, listCount]);
  const pageNumber = (n) => tr("第 {n} 页").replace("{n}", n);
  const range = current
    ? pageNumber(active + 1)
    : tr("共 {n} 页").replace("{n}", pages.length);
  const hint =
    format === "pdf"
      ? tr("适合打印")
      : format === "html"
        ? tr("离线查看，可点击地图标记")
        : chosen.length > 1
          ? tr("每页一张图片，打包为 ZIP")
          : "PNG";
  async function save(type) {
    if (problem || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    clearFeedback();
    setJob({ index: 0 });
    try {
      const sheets = chosen.map((p) => ({
        ...p,
        title: title(p),
        source: pageSource(p, ctx),
      }));
      const context = {
        event,
        paper,
        day: chosen.every((p) => p.day === page.day) ? page.day : null,
        tr,
        language,
      };
      const file = await exportPlan(
        sheets,
        type,
        context,
        (index) => setJob({ index }),
        abort.signal,
      );
      abort.signal.throwIfAborted();
      if (file.blob) {
        const dayLabel = context.day ? "-Day" + context.day : "";
        const suffix = current
          ? "-p" + (active + 1)
          : sheets.length === 1
            ? "-p1"
            : "-" + sheets.length + "pages";
        setResult(
          requestDownload(
            file.blob,
            event + dayLabel + "-print" + suffix + "." + file.ext,
          ),
        );
      }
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
      if (abort.signal.aborted) setNotice(tr("已取消导出"));
      else {
        console.error(err);
        setNotice(tr("生成失败，请尝试较小尺寸或关闭缩略图。"));
      }
    } finally {
      controller.current = null;
      setJob(null);
    }
  }
  const blocked = !!problem;
  const connectCuts = ["login", "unavailable", "updateExtension"].includes(
    cuts.state,
  );
  return (
    <section className="print-map">
      {Object.entries(days).map(([d, data]) => (
        <LocalImage key={d} day={d} url={data.imageUrl} loaded={loaded} />
      ))}
      {pages.map((p, i) => (
        <ThumbnailJob
          key={p.id}
          page={p}
          index={p.kind === "list" ? i : 0}
          count={p.kind === "list" ? pages.length : 1}
          ctx={ctx}
          queue={queue}
          store={store}
        />
      ))}
      <div className="print-toolbar">
        <fieldset disabled={busy}>
          <button title="添加地图页" onClick={() => add("map")}>
            <MapIcon />
            地图页
          </button>
          <button title="添加购买列表" onClick={() => add("list")}>
            <ListChecks />
            购买列表
          </button>
          <button title="添加空白页" onClick={() => add("blank")}>
            <FilePlus />
            空白页
          </button>
          <button title="添加文本框" onClick={addNote}>
            <Type />
            文本框
          </button>
          <button
            title="复制页"
            aria-label="复制页"
            onClick={() => duplicate(false)}
          >
            <Copy />
          </button>
          <button
            title="删除页"
            aria-label="删除页"
            disabled={pages.length === 1}
            onClick={() => act("delete")}
          >
            <Trash2 />
          </button>
          <button
            aria-label="撤销"
            title="撤销"
            disabled={!state.past.length}
            onClick={() => act("undo")}
          >
            <Undo2 />
          </button>
          <button
            aria-label="重做"
            title="重做"
            disabled={!state.future.length}
            onClick={() => act("redo")}
          >
            <Redo2 />
          </button>
        </fieldset>
        <label className="print-paper-choice">
          纸张大小
          <select
            aria-label="纸张大小"
            value={paper}
            disabled={busy}
            onChange={(e) => act("paper", { paper: e.target.value })}
          >
            {Object.keys(paperSizes).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div className="print-save">
          <select
            aria-label="导出页"
            disabled={busy}
            value={current ? "one" : "all"}
            onChange={(e) => {
              clearFeedback();
              setCurrent(e.target.value === "one");
            }}
          >
            <option value="all">全部页面</option>
            <option value="one">当前页</option>
          </select>
          <select
            aria-label="导出格式"
            disabled={busy}
            value={format}
            onChange={(e) => {
              clearFeedback();
              setFormat(e.target.value);
            }}
          >
            <option value="pdf">PDF</option>
            <option value="png">
              {chosen.length === 1 ? "PNG" : "PNG · ZIP"}
            </option>
            <option value="html">交互式 HTML</option>
          </select>
          {busy ? (
            <button
              disabled={job.canceling}
              onClick={() => {
                controller.current?.abort();
                setJob({ ...job, canceling: true });
              }}
            >
              {job.canceling ? tr("正在取消…") : tr("取消")}
            </button>
          ) : (
            <>
              <button
                disabled={blocked}
                aria-label="打印"
                title="打印"
                onClick={() => save("print")}
              >
                <Printer />
              </button>
              <button
                disabled={blocked}
                className="primary"
                onClick={() => save(format)}
              >
                <Download />
                导出
              </button>
            </>
          )}
        </div>
        <div className="print-feedback">
          {busy ? (
            <>
              <span role="status">
                {tr("生成中…")} {job.index} / {chosen.length}
              </span>
              <progress
                aria-label="生成中…"
                value={job.index}
                max={chosen.length}
              />
            </>
          ) : result ? (
            <PrintOutput
              result={result}
              notice={notice}
              key={result.file.lastModified}
              close={clearFeedback}
            />
          ) : problem ? (
            <>
              <span role="alert">
                {pageNumber(problem.index + 1)} · {problem.reason}
              </span>
              {problem.index !== active && (
                <button onClick={() => act("select", { index: problem.index })}>
                  前往检查
                </button>
              )}
            </>
          ) : (
            <span>
              {range} · {hint}
            </span>
          )}
          {notice && (
            <span className="print-status" role="status">
              {notice}
            </span>
          )}
        </div>
      </div>
      <PrintRail
        paper={paper}
        insert={insertPage}
        pages={pages.map((p) => ({
          ...p,
          title: title(p),
          thumb: thumbs[p.id],
        }))}
        active={active}
        select={(index) => act("select", { index })}
        move={(from, to) => act("move", { from, to })}
        disabled={busy}
      />
      <div className="print-work">
        <div className="print-heading">
          <strong>
            {active + 1} / {pages.length}
          </strong>
          <input
            disabled={busy}
            aria-label="页面名称"
            placeholder={title(page)}
            value={page.name}
            onChange={(e) => patch({ name: e.target.value }, "name")}
          />
          <small className="print-dimensions">
            {paper} · {box.width} × {box.height} mm
          </small>
          {list && source.list && (
            <button aria-pressed={enlarged} onClick={() => enlarge(!enlarged)}>
              <ZoomIn />
              {enlarged ? tr("适应窗口") : tr("放大")}
            </button>
          )}
        </div>
        {map ? (
          !floor && !source.options.paper ? (
            <p>本地底图</p>
          ) : (
            <PrintPreview
              paper={paper}
              key={page.id}
              options={source.options}
              rect={rect}
              grid={single}
              locked={locked}
              positions={page.positions}
              onMoveCards={(positions) => patch({ positions })}
              startPage={active + 1}
              disabled={busy}
              onChange={(rect) => patch({ rect, originalRect: rect }, "rect")}
              onReset={() =>
                patch(
                  orientPage(
                    { ...page, originalRect: page.base },
                    page.orientation || "auto",
                    paper,
                  ),
                )
              }
              onBooth={onBooth}
              onBackground={() => selectNote(null)}
            >
              <PrintNotes {...noteProps} />
            </PrintPreview>
          )
        ) : list && !source.list ? (
          <p>
            {problem?.index === active
              ? tr("请检查日期、筛选条件或删除本页。")
              : source.count
                ? tr("列表已缩短，请重新选择分页或删除本页。")
                : tr("当天暂无购买需求")}
          </p>
        ) : (
          <StaticPage
            paper={paper}
            key={page.id}
            enlarged={list && enlarged}
            page={page}
            source={source}
            index={current ? 0 : active}
            count={chosen.length}
            clear={() => selectNote(null)}
          >
            <PrintNotes {...noteProps} />
          </StaticPage>
        )}
        {map && (
          <small>
            {locked
              ? tr("取景已锁定，点击摊位编辑详情。")
              : tr("拖动或缩放地图，点击摊位编辑详情。")}
            {layers.purchases && tr("拖动购买标注调整位置。")}
          </small>
        )}
        {map && cuts.state && !["idle", "done"].includes(cuts.state) && (
          <small role="status">
            {cuts.state === "loading" ? (
              tr("正在加载摊位图…")
            ) : (
              <>
                {tr("部分摊位暂无图片")}
                <button
                  disabled={busy || connecting}
                  onClick={connectCuts ? onConnect : cuts.retry}
                >
                  {tr(connectCuts ? "连接 Circle.ms" : "重试")}
                </button>
              </>
            )}
          </small>
        )}
      </div>
      <fieldset className="print-controls" ref={controls} disabled={busy}>
        <NoteControls {...noteProps} />
        <strong>本页设置</strong>
        <div className="print-settings">
          {kind !== "blank" && (
            <label>
              日期
              <select
                aria-label="日期"
                value={page.day}
                onChange={(e) =>
                  map
                    ? choose(
                        views[e.target.value][page.area] ? page.area : "view",
                        +e.target.value,
                      )
                    : patch({ day: +e.target.value, part: 0 })
                }
              >
                {Object.keys(days).map((d) => (
                  <option key={d} value={d}>
                    Day {d}
                  </option>
                ))}
              </select>
            </label>
          )}
          {list && (
            <>
              <label>
                表格样式
                <select
                  aria-label="表格样式"
                  value={page.pictures ? "image" : "text"}
                  onChange={(e) =>
                    patch({ pictures: e.target.value === "image" })
                  }
                >
                  <option value="text">文字购买表</option>
                  <option value="image">图文购买表</option>
                </select>
              </label>
              {(source.count > 1 || (source.count === 1 && !source.list)) && (
                <label>
                  列表分页
                  <select
                    aria-label="列表分页"
                    value={source.list ? source.part : ""}
                    onChange={(e) => patch({ part: +e.target.value })}
                  >
                    {!source.list && (
                      <option value="" disabled>
                        列表分页
                      </option>
                    )}
                    {Array.from({ length: source.count }, (_, i) => (
                      <option key={i} value={i}>
                        {i + 1} / {source.count}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                disabled={!source.items.length}
                onClick={() => {
                  clearFeedback();
                  setResult(
                    requestDownload(
                      purchaseCsv(source.items, tr),
                      event + "-Day" + page.day + "-purchases.csv",
                    ),
                  );
                }}
              >
                导出筛选列表 CSV
              </button>
            </>
          )}
          {map && (
            <>
              <label>
                导出范围
                <select
                  aria-label="导出范围"
                  value={page.area}
                  onChange={(e) => choose(e.target.value)}
                >
                  {Object.entries(areas).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.title}
                    </option>
                  ))}
                  <option value="custom">自定义范围</option>
                </select>
              </label>
              {layers.purchases && page.positions && (
                <button
                  disabled={busy}
                  onClick={() => patch({ positions: undefined })}
                >
                  重置购买标注
                </button>
              )}
              <label>
                图片长边
                <select
                  aria-label="图片长边"
                  value={page.edge}
                  onChange={(e) => patch({ edge: +e.target.value })}
                >
                  <option value="2048">2048 px</option>
                  <option value="4096">4096 px</option>
                </select>
              </label>
              <label>
                分页
                <select
                  aria-label="分页"
                  value=""
                  onChange={(e) => split(e.target.value)}
                >
                  <option value="" disabled>
                    切分本页
                  </option>
                  {["2x1", "1x2", "2x2", "3x2", "3x3"].map((g) => (
                    <option key={g} value={g}>
                      {g.replace("x", " × ")}
                    </option>
                  ))}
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
            </>
          )}
          {!list && (
            <label>
              页面比例
              <select
                aria-label="页面比例"
                value={page.orientation || "auto"}
                onChange={(e) => patch(orientPage(page, e.target.value, paper))}
              >
                <option value="auto">原始范围</option>
                <option value="wide">
                  {paper} · {tr("横向")}
                </option>
                <option value="tall">
                  {paper} · {tr("纵向")}
                </option>
              </select>
            </label>
          )}
        </div>
        {kind !== "blank" && (
          <PrintMarks
            key={page.id + "-" + page.day}
            booths={days[page.day].booths}
            filter={page.filter}
            onChange={(filter) => patch({ filter, part: 0 })}
          />
        )}
        {map && (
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
      </fieldset>
    </section>
  );
}
