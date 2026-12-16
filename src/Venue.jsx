import { genreLayer, genreColor } from "./venueGenres.js";
import { boothQuery } from "./discovery.js";
import { SearchHistory, saveSearch } from "./SearchHistory.jsx";
import {
  boothTargets,
  boothAlternatives,
  queryForTarget,
} from "./boothSearch.js";
import { deskSlots, sidePoint } from "./deskSlots.js";
import { createCutQueue } from "./circleSync.js";
import { needsCut, needsLargerCut } from "./mapCuts";
import React, {
  useEffect,
  useState,
  useMemo,
  useRef,
  useLayoutEffect,
} from "react";
import {
  Layers,
  Maximize,
  Minus,
  Plus,
  Search,
  X,
  Expand,
  Shrink,
  Route,
  Palette,
  MoveLeft,
  Navigation,
  ArrowUpDown,
  ArrowUpRight,
  Footprints,
  Accessibility,
  Utensils,
  Coffee,
  BriefcaseMedical,
  LockKeyhole,
  DoorOpen,
  Users,
  MapPin,
} from "lucide-react";
import { c109, locate, normalize, groupForHall, resolveSpace } from "./layout";
import { dayNumbers } from "./events";
import { swatches } from "./circle";
import { SocialLinks } from "./MenuReader.jsx";
import { Progress, progressIcons } from "./Progress.jsx";
import { progressLabels } from "./progress.js";
import { tr } from "./i18n.js";
import { paintPurchases } from "./purchaseLabels.js";
import { purchaseAnchors } from "./purchaseAnchors.js";
import { MapExport } from "./MapExport.jsx";
import { islandView } from "./mapIslands.js";
import { draw } from "./draw";
import {
  boothPoint,
  desks,
  eventNodes,
  floors,
  ground,
  hallBoxes,
  miniPlans,
  contains,
  preset,
  stops,
  visibleTables,
} from "./venueData.js";
import { itinerary } from "./venueWalk.js";
import { LayerPanel, WalkPanel, pointName } from "./Overview.jsx";
import "./venue.css";

const initialLayers = { preset: "browse", layers: preset("browse") };
const emptyRoute = {
  start: "main",
  end: "",
  via: [],
  mode: "short",
  closed: [],
  avoid: [],
  barriers: [],
};
const icons = {
  wc: Users,
  accessible: Accessibility,
  lift: ArrowUpDown,
  escalator: ArrowUpRight,
  stairs: Footprints,
  gate: DoorOpen,
  locker: LockKeyhole,
  food: Utensils,
  rest: Coffee,
  firstAid: BriefcaseMedical,
  queue: Users,
  aisle: MapPin,
  corridor: MoveLeft,
};
const world = {
  x: ground[0],
  y: ground[1],
  w: ground[2],
  h: ground[3],
  floor: 1,
};
const floorBounds = {
  1: world,
  2: { x: 142, y: 0, w: 699, h: 510 },
  3: { x: 710, y: 0, w: 142, h: 190 },
  4: { x: 592, y: 0, w: 250, h: 356 },
};
function read(key, backup) {
  try {
    return JSON.parse(localStorage[key]) || backup;
  } catch {
    return backup;
  }
}
function save(key, value) {
  try {
    localStorage[key] = JSON.stringify(value);
  } catch {}
}
function fit(box, size, floor = box.floor) {
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    k: Math.max(0.13, Math.min((size.w - 24) / box.w, (size.h - 114) / box.h)),
    floor,
  };
}
function zoom(view, factor, x = 0, y = 0) {
  const k = Math.min(150, Math.max(0.15, view.k * factor));
  return {
    ...view,
    k,
    x: view.x + x * (1 / view.k - 1 / k),
    y: view.y + y * (1 / view.k - 1 / k),
  };
}
function gesture(points, rect) {
  const [a, b = a] = points.values();
  return {
    x: (a.clientX + b.clientX - rect.left - rect.right) / 2,
    y: (a.clientY + b.clientY - rect.top - rect.bottom) / 2,
    d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}
const inBox = (b, x, y) =>
  Math.abs(b.x - x) <= b.w / 2 && Math.abs(b.y - y) <= b.h / 2;
function Cut({ src, row, missing, onBroken }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return <span className="atlas-placeholder">{missing}</span>;
  return (
    <img
      src={src}
      alt={row.name}
      data-space={row.space}
      data-web-id={row.webId}
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
        onBroken?.(src);
      }}
    />
  );
}

// Use the same CSS-pixel threshold for cached art, downloads and HD upgrades.
const thumbnailSize = 64;
const arrowPan = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function SplitDesk({ p, slots, layers, style, k, selected, onBroken }) {
  const px = Math.min(p.w, p.h) * k;
  return (
    <div
      className="atlas-tile atlas-halves"
      style={{
        ...style,
        width: p.w * k * 0.97,
        height: p.h * k * 0.97,
        "--desk-font": px * 0.145 + "px",
      }}
    >
      {slots.map((row, i) => {
        const side = i ? "b" : "a";
        const src =
          layers.thumbnails &&
          px >= thumbnailSize &&
          (row?.thumbnailUrl || row?.imageUrl);
        const color = layers.colors && swatches[row?.color];
        const status =
          layers.progress &&
          row &&
          (!row.catalog ||
            row.marked ||
            row.hasItems ||
            row.progressAt ||
            row.team);
        const Icon =
          status && (progressIcons[row.progress] || progressIcons.pending);
        const extra =
          row &&
          [
            layers.star && row.marked && "★",
            layers.seen && row.seen && "✓",
            layers.qty && row.quantity > 0 && "×" + row.quantity,
            layers.team && row.team && "●",
          ]
            .filter(Boolean)
            .join(" ");
        const note =
          row &&
          [
            layers.editor && (row.progressBy || row.owner),
            layers.note && row.note,
          ]
            .filter(Boolean)
            .join(" · ");
        const label =
          (layers.numbers && px >= 44
            ? px >= 86
              ? p.code
              : p.code.slice(-2)
            : "") + (layers.ab ? side : "");
        return (
          <div
            className="atlas-photo atlas-slot"
            key={side}
            data-side={side}
            data-empty={!row || undefined}
            data-selected={selected === side || undefined}
            style={{ "--slot-color": color || undefined }}
          >
            <div>
              {src ? (
                <Cut
                  key={src}
                  src={src}
                  row={row}
                  missing={side}
                  onBroken={row.thumbnailUrl ? onBroken : undefined}
                />
              ) : row && layers.names && px >= 58 ? (
                <span className="atlas-placeholder">{row.name}</span>
              ) : null}
            </div>
            {row && (extra || Icon) && px >= 42 && (
              <span className="atlas-slot-tags">
                {Icon && (
                  <Icon size={13} data-progress={row.progress || "pending"} />
                )}
                {extra}
              </span>
            )}
            {note && px >= 94 && <small>{note}</small>}
            {(label || (layers.names && px >= 94 && row && src)) && (
              <b>
                {label}
                {layers.names && px >= 94 && row && src && (
                  <small>{row.name}</small>
                )}
              </b>
            )}
          </div>
        );
      })}
    </div>
  );
}
function BoothTile({ p, rows, layers, style, k, selected, onBroken }) {
  const slots = !p.cell.corporate && deskSlots(rows);
  if (
    slots &&
    !layers.ab &&
    !layers.thumbnails &&
    !layers.names &&
    !layers.progress &&
    !layers.star &&
    !layers.qty &&
    !layers.team &&
    !layers.seen &&
    !layers.editor &&
    !layers.note
  )
    return null;
  if (slots)
    return (
      <SplitDesk {...{ p, slots, layers, style, k, selected, onBroken }} />
    );
  const [first] = rows;
  const w = p.w * k,
    h = p.h * k,
    px = Math.min(w, h);
  const corporate = p.cell.corporate;
  const showPhoto =
    (corporate ? layers.companyMenus : layers.thumbnails) &&
    px >= thumbnailSize;
  const photos =
    showPhoto && rows.some((v) => v.thumbnailUrl || v.imageUrl)
      ? rows.slice(0, 2)
      : [];
  if (photos.length === 1 && photos[0].secondThumbnailUrl)
    photos.push({
      ...first,
      id: first.id + "-b",
      thumbnailUrl: photos[0].secondThumbnailUrl,
    });
  const count = rows.reduce((sum, v) => sum + (v.quantity || 0), 0);
  const title =
    (corporate ? layers.companyNames : layers.names) &&
    px >= 78 &&
    rows.map((v) => v.name).join(" / ");
  const info = [
    layers.star && rows.some((b) => b.marked) && "★",
    layers.seen && rows.some((b) => b.seen) && "✓",
    layers.qty && count > 0 && "×" + count,
    layers.ab && (first.secondThumbnailUrl || /ab$/i.test(first.space)) && "AB",
    layers.team && first.team && "●",
  ].filter(Boolean);
  const note = [
    px > 60 && layers.editor && (first.progressBy || first.owner),
    layers.note && first.note,
  ]
    .filter(Boolean)
    .join(" · ");
  const status =
    layers.progress &&
    rows.filter(
      (b) =>
        !b.catalog ||
        b.marked ||
        b.hasItems ||
        b.progressAt ||
        b.owner ||
        (b.progress && b.progress !== "pending"),
    );
  const progress = status?.length > 0;
  if (!photos.length && !progress && !info.length && !note && !title)
    return null;
  return (
    <div
      className="atlas-tile"
      style={{
        ...style,
        width: w * 0.95,
        height: h * 0.95,
        borderTop:
          layers.colors && swatches[first.color]
            ? "3px solid " + swatches[first.color]
            : undefined,
      }}
    >
      {photos.length > 0 && (
        <div className="atlas-photo">
          <div>
            {photos.map((v) => (
              <Cut
                key={v.id + ":" + v.thumbnailUrl + ":" + v.imageUrl}
                src={
                  corporate
                    ? v.imageUrl || v.thumbnailUrl
                    : v.thumbnailUrl || v.imageUrl
                }
                row={v}
                missing={v.space}
                onBroken={v.thumbnailUrl && !corporate ? onBroken : undefined}
              />
            ))}
          </div>
          {title && <b>{title}</b>}
          {layers.numbers && px >= 48 && <b>{first.space || p.code}</b>}
        </div>
      )}
      {!photos.length && title && <span className="atlas-name">{title}</span>}
      {progress && (
        <span
          className="cv-progress"
          style={{ "--badge": (px < 50 ? 14 : 18) + "px" }}
        >
          {status.slice(0, Math.max(1, Math.floor(w / 18))).map((v) => {
            const key = v.progress || "pending",
              Icon = progressIcons[key] || progressIcons.pending;
            return (
              <span
                className={"p-" + key}
                data-progress={key}
                role="img"
                aria-label={[
                  v.progressBy || v.owner,
                  v.name,
                  tr(progressLabels[key]),
                  v.progressNote,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                key={v.id}
              >
                <Icon />
              </span>
            );
          })}
        </span>
      )}
      {!!info.length && <span className="atlas-tags">{info.join(" ")}</span>}
      {note && px >= 50 && <span className="atlas-note">{note}</span>}
    </div>
  );
}
function Mini({ camera, rect, move }) {
  const { floor } = camera;
  return (
    <button
      className="cv-mini"
      type="button"
      title="点按迷你地图跳转"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        move({
          ...camera,
          x: ((e.clientX - r.left) / r.width) * world.w,
          y: ((e.clientY - r.top) / r.height) * world.h,
        });
      }}
    >
      <svg viewBox="0 0 870 560" aria-hidden="true" style={{ width: 130 }}>
        {miniPlans
          .filter((p) => p.floor === floor)
          .map((p, i) => (
            <path
              key={p.key + "-" + i}
              d={p.d}
              fill={p.color}
              stroke="#758b9c"
              strokeWidth={1.8}
            />
          ))}
        <rect
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          fill="#5652df22"
          stroke="#5652df"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </button>
  );
}
function Atlas({
  purchases,
  exportOpen,
  closeExport,
  expanded,
  expand,
  event,
  day,
  booths,
  selectedId,
  onSelect,
  onInspect,
  renderFieldActions,
  onAdd,
  onFavorite,
  onViewport,
  connecting,
  onConnect,
  restricted,
  onDay,
  pendingSearch,
  focus,
  hallFilter,
  clearHall,
  placing,
  onPlace,
  imageUrl,
  scope,
  team,
}) {
  const detail = c109(event),
    key =
      "cmcomp.atlas.v3." +
      event +
      "." +
      day +
      (team ? ".team." + (scope || "") : ".personal");
  const [options, configure] = useState(() =>
    read("cmcomp.layers.v2", initialLayers),
  );
  const layers = options.layers;
  const [settings, changePlan] = useState(() =>
    read(key + ".walk", emptyRoute),
  );
  const [camera, move] = useState(() => read(key, null));
  const lastCamera = useRef();
  if (camera?.floor) lastCamera.current = camera;
  useEffect(
    () => () => {
      if (lastCamera.current) save(key, lastCamera.current);
    },
    [key],
  );
  const [history, remember] = useState(null);
  const [panel, show] = useState("");
  const [target, pick] = useState(null);
  const [term, input] = useState("");
  const [message, say] = useState("");
  const [cutState, setCutState] = useState("");
  const [retry, retryCuts] = useState(0);
  const retryOnce = useRef(false);
  const brokenCuts = useRef(new Set());
  const broken = (b) =>
    brokenCuts.current.has(b.thumbnailUrl) ||
    brokenCuts.current.has(b.secondThumbnailUrl);
  function brokenCut(url) {
    if (brokenCuts.current.size >= 500) brokenCuts.current.clear();
    brokenCuts.current.add(url);
    setCutState("partial");
  }
  const [blocking, block] = useState(false);
  const [size, resize] = useState({ w: 0, h: 0 });
  const canvas = useRef(null),
    port = useRef(null),
    pointers = useRef(new Map()),
    tap = useRef(null);
  const custom = placing || camera?.floor === 0;
  const [ratio, setRatio] = useState(1);
  const customBox = { x: 0, y: 0, w: 100, h: 100 / ratio, floor: 0 };
  const view =
    custom && camera?.floor !== 0
      ? fit(customBox, size)
      : camera || fit(world, size);
  const { floor, k } = view;
  const rect = {
    x: view.x - size.w / (2 * k),
    y: view.y - size.h / (2 * k),
    w: size.w / k,
    h: size.h / k,
  };
  const toPixel = (pt) => ({
    left: (pt.x - view.x) * k + size.w / 2,
    top: (pt.y - view.y) * k + size.h / 2,
  });
  const centerGroup = Object.values(hallBoxes).find(
    (p) => p.floor === floor && contains(p, view.x, view.y),
  )?.group;
  const selectedGroup = k <= fit(world, size).k * 1.12 ? "all" : centerGroup;
  function saveLayers(value) {
    configure(value);
    save("cmcomp.layers.v2", value);
  }
  function apply(id) {
    saveLayers({
      ...options,
      preset: id,
      layers: id === "custom" ? options.custom || options.layers : preset(id),
    });
  }
  function patchLayers(patch) {
    const next = { ...layers, ...patch };
    saveLayers({ ...options, layers: next, preset: "custom", custom: next });
  }
  function update(patch) {
    const value = { ...settings, ...patch };
    changePlan(value);
    save(key + ".walk", value);
  }
  function navigate(next) {
    if (ready && next !== view) remember(view);
    move(next);
    say("");
    show("");
    pick(null);
  }
  function home(level = 1) {
    if (hallFilter) clearHall?.();
    navigate(fit(floorBounds[level], size, level));
  }
  function group(id) {
    if (hallFilter && groupForHall(hallFilter) !== id) clearHall?.();
    if (id === "all") home();
    else if (id === "custom") navigate(fit(customBox, size));
    else {
      if (hallBoxes[id].floor === 4 && !layers.companies && detail)
        patchLayers({ companies: true });
      navigate(fit(hallBoxes[id], size));
    }
  }
  function jump(p) {
    if (!p) return;
    if (hallFilter && groupForHall(hallFilter) !== p.group) clearHall?.();
    if (p.cell?.corporate && !layers.companies)
      patchLayers({ companies: true });
    navigate({
      x: p.x,
      y: p.y,
      floor: p.floor,
      k: p.cell ? Math.min(110, Math.max(4, 100 / Math.min(p.w, p.h))) : 5,
    });
    pick(p);
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: r }]) =>
      resize({ w: r.width, h: r.height }),
    );
    observer.observe(port.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!expanded && (panel || target) && window.innerWidth <= 820) {
      port.current.closest(".cv-frame").scrollIntoView({ block: "center" });
    }
  }, [panel, target, expanded]);
  const ready = size.w > 0 && size.h > 0;
  useEffect(() => {
    if (!ready) return;
    if (hallFilter && detail) {
      const id = groupForHall(hallFilter);
      if (id) group(id);
    }
  }, [hallFilter, ready]);
  useEffect(() => {
    if (!ready) return;
    const pending = pendingSearch.current;
    if (pending) {
      pendingSearch.current = null;
      if (pending.day === day) {
        input(pending.term);
        locateAddress(pending.targets, pending.similar);
        return;
      }
    }
    if (!focus) return;
    if (!detail) return say("本届配置图尚未公布");
    if (focus.placement) {
      const query = queryForTarget(focus.placement);
      input(query);
      locateAddress(
        [focus.placement],
        boothAlternatives(boothQuery(query), day),
      );
      return;
    }
    const p = boothPoint(focus);
    if (p) jump({ ...p, side: locate(focus)?.side });
    else say("该摊位在当天的配置图上没有匹配位置");
  }, [focus, ready]);
  useEffect(() => {
    if (!camera || !camera.floor) return;
    const id = setTimeout(() => save(key, camera), 160);
    return () => clearTimeout(id);
  }, [camera, key]);
  useEffect(() => {
    if (!expanded) return;
    const esc = (e) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (panel) show("");
      else if (target) pick(null);
      else expand(false);
    };
    window.addEventListener("keydown", esc);
    const prior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = prior;
    };
  }, [expanded, panel, target]);
  useEffect(() => {
    const node = port.current;
    function pan(e) {
      const direction = arrowPan[e.key];
      if (
        !direction ||
        e.defaultPrevented ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.isComposing ||
        panel ||
        pointers.current.size ||
        document.querySelector("dialog[open]")
      )
        return;
      if (
        e.target !== document.body &&
        (!node.closest(".canvas")?.contains(e.target) ||
          e.target.closest(
            "input, textarea, select, [contenteditable], [role=slider], [role=combobox]",
          ))
      )
        return;
      e.preventDefault();
      const [dx, dy] = direction;
      move((old) => {
        const v =
          custom && old?.floor !== 0
            ? fit(customBox, size)
            : old || fit(world, size);
        const step = (e.shiftKey ? 160 : 48) / v.k;
        return { ...v, x: v.x + dx * step, y: v.y + dy * step };
      });
    }
    window.addEventListener("keydown", pan);
    return () => window.removeEventListener("keydown", pan);
  }, [size, custom, ratio, panel]);
  useEffect(() => {
    const node = port.current;
    function wheel(e) {
      e.preventDefault();
      const r = node.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode ? 18 : 1) * 0.002);
      move((v) =>
        zoom(
          custom && v?.floor !== 0
            ? fit(customBox, size)
            : v || fit(world, size),
          factor,
          e.clientX - r.left - r.width / 2,
          e.clientY - r.top - r.height / 2,
        ),
      );
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [size, custom, ratio]);
  const { marked, destinations, pending } = useMemo(() => {
    const marked = new Map(),
      destinations = [],
      pending = [];
    if (detail)
      for (const b of booths) {
        const p = boothPoint(b);
        if (!p) continue;
        destinations.push(p);
        if (b.hasItems && b.progress !== "bought") pending.push(p);
        if (layers.todo && (!b.hasItems || b.progress === "bought")) continue;
        if (!marked.has(p.code)) marked.set(p.code, []);
        marked.get(p.code).push(b);
      }
    for (const values of marked.values())
      if (values.length > 1)
        values.sort(
          (a, b) =>
            Number(locate(a)?.side === "b") - Number(locate(b)?.side === "b"),
        );
    return { marked, destinations, pending };
  }, [booths, detail, layers.todo]);
  const points = useMemo(() => {
    const list = [
      ...destinations,
      ...Object.values(stops),
      ...(detail ? eventNodes.filter((p) => p.group) : []),
    ];
    if (detail) {
      for (const id of [
        settings.start,
        settings.end,
        ...settings.via,
        target?.id,
      ]) {
        if (!id?.startsWith("t:") || list.some((v) => v.id === id)) continue;
        const c = resolveSpace(id.slice(2), day);
        if (c) list.push(desks.get(c.code));
      }
    }
    return list;
  }, [destinations, settings, target, detail, day]);
  const routeKey = JSON.stringify(
    [settings.start, settings.end, ...settings.via].map((id) => {
      const p = points.find((v) => v.id === id);
      return p ? [p.id, p.x, p.y, p.name, p.priority] : null;
    }),
  );
  const route = useMemo(() => {
    const find = (id) => points.find((p) => p.id === id);
    return itinerary({
      ...settings,
      start: find(settings.start),
      end: find(settings.end),
      via: settings.via.map(find),
      detail,
      day,
    });
  }, [settings, routeKey, day]);
  const islands = useMemo(
    () =>
      detail && !custom && options.radius != null
        ? islandView(day, floor, marked, options.radius)
        : null,
    [day, floor, marked, detail, custom, options.radius],
  );
  const tables = useMemo(() => {
    if (!detail || !ready || custom) return [];
    const all = visibleTables(floor, rect, day);
    return islands ? all.filter((t) => islands.codes.has(t.code)) : all;
  }, [camera, size, day, detail, custom, islands]);
  const genres = useMemo(
    () => (layers.genre && detail && !custom ? genreLayer(day, tables) : null),
    [layers.genre, detail, custom, day, tables],
  );
  useLayoutEffect(() => {
    if (!ready || custom) return;
    let timer;
    const id = requestAnimationFrame(() => {
      draw(canvas.current, {
        size,
        camera: view,
        day,
        detail,
        marked,
        tables,
        layers,
        boxes: islands?.boxes,
        focus: target,
        route,
        blockades: settings.barriers,
        closed: settings.closed,
        tr,
      });
      if (layers.purchases && purchases.length)
        timer = setTimeout(() => {
          const pixelRatio = canvas.current.width / size.w;
          const anchors = purchaseAnchors({
            camera: { ...view, k: view.k * pixelRatio },
            size: { w: canvas.current.width, h: canvas.current.height },
            tables,
            marked,
            layers,
            rows: purchases,
          });
          if (anchors.length)
            paintPurchases(canvas.current, anchors, { pixelRatio });
        }, 120);
    });
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(timer);
    };
  });
  const queue = useMemo(
    () => createCutQueue((args) => onViewport({ day, ...args }), setCutState),
    [day, onViewport, team, scope, restricted, hallFilter, layers.todo],
  );
  useEffect(() => {
    const wake = () => {
      if (document.hidden) queue.stop();
      else retryCuts((n) => n + 1);
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      queue.stop();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [queue]);
  // Sub-pixel pans and zoom changes often leave the visible desks unchanged.
  // Only a changed set should restart the debounce or schedule more reads.
  const visible = useMemo(
    () =>
      onViewport && layers.thumbnails && !custom && !connecting
        ? tables
            .filter(
              (t) =>
                !t.cell.corporate &&
                Math.min(t.w, t.h) * k >= thumbnailSize &&
                (!hallFilter || t.cell.hall === hallFilter),
            )
            .map((t) => t.code)
            .sort()
            .join(",")
        : "",
    [tables, k, hallFilter, layers.thumbnails, custom, connecting, onViewport],
  );
  const membership =
    team || restricted || layers.todo
      ? visible
          .split(",")
          .map((code) =>
            marked
              .get(code)
              ?.map((b) => b.id)
              .join("|"),
          )
          .join(",")
      : "";
  useEffect(() => {
    if (!visible) {
      queue.update([]);
      return;
    }
    const distance = (t) => Math.hypot(t.x - view.x, t.y - view.y);
    const codes = visible
      .split(",")
      .filter(
        (code) =>
          needsCut(marked.get(code), team || restricted || layers.todo) ||
          marked.get(code)?.some(broken),
      )
      .sort((a, b) => distance(desks.get(a)) - distance(desks.get(b)));
    const force =
      retryOnce.current || codes.some((code) => marked.get(code)?.some(broken));
    if (!codes.length) {
      queue.update([]);
      return;
    }
    const timer = setTimeout(
      () => {
        if (document.hidden) return;
        const manual = retryOnce.current;
        retryOnce.current = false;
        queue.update(codes, force, manual);
      },
      force ? 0 : 70,
    );
    return () => clearTimeout(timer);
    // Saving a batch changes marked. It must not restart an in-flight read.
  }, [visible, queue, retry, membership, team, restricted, layers.todo]);
  // Inspect the actual displayed size, including old IndexedDB cuts saved
  // before we tracked previews. Zoom can change without changing desk IDs.
  useEffect(() => {
    const node = port.current;
    if (!node || !visible || (cutState && cutState !== "partial")) return;
    const ctrl = new AbortController();
    const attempted = new Set();
    let timer,
      running = false;
    const scan = async () => {
      if (running || document.hidden || ctrl.signal.aborted) return;
      const targets = new Map();
      for (const img of node.querySelectorAll(".atlas-photo img[data-space]")) {
        if (!needsLargerCut(img, window.devicePixelRatio)) continue;
        const { space, webId } = img.dataset;
        const code = resolveSpace(space, day)?.code;
        if (!code || !visibleSet.has(code)) continue;
        if (!attempted.has(webId || space))
          targets.set(webId || space, { space, webId, name: img.alt, code });
      }
      if (!targets.size) return;
      for (const key of targets.keys()) attempted.add(key);
      const distance = ({ code }) =>
        Math.hypot(desks.get(code).x - view.x, desks.get(code).y - view.y);
      running = true;
      try {
        await onViewport({
          day,
          upgrades: [...targets.values()].sort(
            (a, b) => distance(a) - distance(b),
          ),
          signal: ctrl.signal,
        });
      } catch {
        // A failed optional upgrade leaves the complete preview on screen.
      } finally {
        running = false;
      }
    };
    const visibleSet = new Set(visible.split(","));
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(scan, 220);
    };
    schedule();
    node.addEventListener("load", schedule, true);
    return () => {
      clearTimeout(timer);
      node.removeEventListener("load", schedule, true);
      ctrl.abort();
    };
  }, [visible, k, day, cutState, onViewport, retry]);
  const atTarget = target?.code ? marked.get(target.code) || [] : [];
  const halves = target?.side && deskSlots(atTarget);
  const matches = halves
    ? [halves[target.side === "b" ? 1 : 0]].filter(Boolean)
    : atTarget;
  // A tapped desk may appear before its cuts, or with thumbnails disabled.
  // Only inspect the visible desk, never every circle inside the viewport.
  const queued = visible.split(",").includes(target?.code);
  const matchIds = matches.map((b) => b.webId || b.id).join(",");
  useEffect(() => {
    if (!onInspect || !target?.cell || target.cell.corporate || custom || panel)
      return;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    async function inspectTarget() {
      if (
        !matches.length &&
        !queued &&
        !restricted &&
        !layers.todo &&
        onViewport
      ) {
        await onViewport({ day, codes: [target.code], signal });
      }
      for (const booth of matches) {
        if (signal.aborted) break;
        await onInspect(booth, signal);
      }
    }
    inspectTarget().catch(() => {});
    return () => ctrl.abort();
  }, [
    day,
    target,
    matchIds,
    onInspect,
    onViewport,
    custom,
    panel,
    restricted,
    layers.todo,
    queued,
  ]);
  function locateAddress(targets, similar, index = 0) {
    const { code, side } = targets[index];
    const point = sidePoint(desks.get(code), side);
    jump({ ...point, alternatives: targets, similar });
  }
  function search(e) {
    e.preventDefault();
    e.currentTarget.querySelector("input").blur();
    saveSearch(term, day);
    find(term, day);
  }
  function find(term, selectedDay) {
    const q = normalize(term).toLowerCase();
    if (!q) return;
    input(term);
    say("");
    const address = detail && boothQuery(term, event);
    if (address) {
      const date = address.day || selectedDay || day;
      const targets = boothTargets(address, date);
      const similar = boothAlternatives(address, date);
      if (!targets.length) {
        pick(null);
        say(
          address.day === -1
            ? "日期与本届日程不符"
            : "该摊位在当天的配置图上没有匹配位置",
        );
        return;
      }
      if (date !== day && onDay && !placing) {
        pendingSearch.current = { day: date, term, targets, similar };
        onDay(date);
      } else if (date === day) locateAddress(targets, similar);
      else say("该摊位在当天的配置图上没有匹配位置");
      return;
    }
    const cell = detail && resolveSpace(term, day);
    const p =
      (cell && sidePoint(desks.get(cell.code), cell.side)) ||
      points.find((p) => normalize(pointName(p)).toLowerCase().includes(q)) ||
      (detail &&
        Array.from(desks.values()).find(
          (p) =>
            p.cell.corporate && normalize(p.name).toLowerCase().includes(q),
        ));
    if (p) jump(p);
    else say(detail ? "未找到摊位或设施" : "本届配置图尚未公布");
  }
  function choose(t) {
    const query = queryForTarget(t);
    saveSearch(query, t.day);
    find(query, t.day);
  }
  function suggestions(list, other = false) {
    return list?.length > 0 ? (
      <div className="cv-choices cv-similar">
        <span>{tr(other ? "其他日期的摊位" : "相似区块")}</span>
        {list.map((t) => (
          <button key={t.day + t.code} type="button" onClick={() => choose(t)}>
            {other && "Day " + t.day + " · "}
            {tr(t.hall)} {t.code}
            {t.side}
          </button>
        ))}
      </div>
    ) : null;
  }
  const missing =
    message === "该摊位在当天的配置图上没有匹配位置" && boothQuery(term, event);
  function inspect(booth) {
    onSelect(booth.id);
  }
  function hit(e, favorite = false) {
    const r = port.current.getBoundingClientRect();
    const x = view.x + (e.clientX - r.left - r.width / 2) / k,
      y = view.y + (e.clientY - r.top - r.height / 2) / k;
    if (custom) {
      if (placing && x >= 0 && x <= 100 && y >= 0 && y * ratio <= 100)
        onPlace(+x.toFixed(3), +(y * ratio).toFixed(3));
      return;
    }
    const area = Object.values(hallBoxes).find(
      (p) => p.floor === floor && contains(p, x, y),
    );
    if (blocking) {
      if (!area) return say("请在摊位图的通道上点按");
      update({
        barriers: [...settings.barriers, { x, y, floor, group: area.group }],
      });
      block(false);
      say("");
      show("route");
      return;
    }
    if (area && k <= 2 && selectedGroup !== area.group) {
      group(area.group);
      return;
    }
    if (area && k <= 2 && detail) {
      navigate({ x, y, floor, k: 14 });
      return;
    }
    const p = tables.find(
      (t) => (!t.cell.corporate || layers.companies) && inBox(t, x, y),
    );
    if (!p) {
      pick(null);
      say("");
      return;
    }
    const list = marked.get(p.code) || [];
    const small = Math.min(p.w, p.h) * k < 12;
    if (small && !favorite) {
      jump(p);
      return;
    }
    const slots = !p.cell.corporate && deskSlots(list);
    const index = x > p.x ? 1 : 0;
    const b = slots ? slots[index] : list.length === 1 ? list[0] : null;
    const point = slots ? sidePoint(p, index ? "b" : "a") : p;
    if (b && favorite && onFavorite) onFavorite(b);
    else {
      pick(point);
      if (b) inspect(b);
    }
  }
  function pointerDown(e) {
    if (e.button !== 0) return;
    if (panel) {
      show("");
      return;
    }
    e.currentTarget.focus({ preventScroll: true });
    pointers.current.set(e.pointerId, e);
    tap.current = pointers.current.size === 1 ? e : null;
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerMove(e) {
    const ps = pointers.current;
    if (!ps.has(e.pointerId)) return;
    if (
      tap.current &&
      Math.hypot(
        e.clientX - tap.current.clientX,
        e.clientY - tap.current.clientY,
      ) < 5
    )
      return;
    tap.current = null;
    const r = e.currentTarget.getBoundingClientRect();
    const a = gesture(ps, r);
    ps.set(e.pointerId, e);
    const b = gesture(ps, r);
    move((old) => {
      const v = (custom && old?.floor !== 0 ? view : old) || view,
        updated = a.d ? zoom(v, b.d / a.d, a.x, a.y) : v;
      return {
        ...updated,
        x: updated.x - (b.x - a.x) / updated.k,
        y: updated.y - (b.y - a.y) / updated.k,
      };
    });
  }
  function pointerUp(e) {
    if (pointers.current.delete(e.pointerId) && tap.current)
      hit(
        e,
        !!onFavorite &&
          e.pointerType === "touch" &&
          e.timeStamp - tap.current.timeStamp > 500,
      );
    tap.current = null;
  }
  const enabled = [
    ...Object.values(stops),
    ...(detail ? eventNodes : []),
  ].filter((p) => p.floor === floor && layers[p.kind]);
  const occupied = [];
  function visiblePoint(p) {
    const { left, top } = toPixel(p);
    if (left < 0 || top < 0 || left > size.w || top > size.h) return false;
    if (
      occupied.some(
        (v) => Math.abs(v.left - left) < 24 && Math.abs(v.top - top) < 24,
      )
    )
      return false;
    occupied.push({ left, top });
    return true;
  }
  function beginRoute(role) {
    if (role === "via")
      update({ via: [...new Set([...settings.via, target.id])] });
    else
      update({
        [role]: target.id,
        via: settings.via.filter((id) => id !== target.id),
      });
    pick(null);
    show("route");
  }
  function finish() {
    patchLayers({
      route: true,
      next: true,
      stops: true,
      distances: true,
      closed: true,
    });
    const start = route.order[0];
    navigate({ x: start.x, y: start.y, k: 3, floor: start.floor });
  }
  const step =
    [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((s) => s * k >= 38) || 200;
  const scales = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 150];
  function zoomButton(inward) {
    const next = inward
      ? scales.find((x) => x > k + 0.001)
      : scales.findLast((x) => x < k - 0.001);
    if (next) move(zoom(view, next / k));
  }
  return (
    <div className={"map-shell atlas" + (expanded ? " expanded" : "")}>
      {expanded && onDay && !placing && (
        <div className="cv-days">
          {dayNumbers(event).map((n) => (
            <button key={n} aria-pressed={day === n} onClick={() => onDay(n)}>
              Day {n}
            </button>
          ))}
        </div>
      )}
      {!placing && (
        <div className="cv-groups">
          <button onClick={() => home()} aria-pressed={selectedGroup === "all"}>
            会场全图
          </button>
          {Object.values(hallBoxes).map(({ group: id, name, floor: f }) => (
            <button
              key={id}
              className={f === 4 ? "cv-company" : ""}
              aria-pressed={selectedGroup === id}
              onClick={() => group(id)}
            >
              {f === 4 && detail && <>{tr("企业")} · </>}
              {tr(name)}
            </button>
          ))}
          {imageUrl && (
            <button aria-pressed={custom} onClick={() => group("custom")}>
              本地底图
            </button>
          )}
        </div>
      )}
      <div className="cv-frame">
        <div
          ref={port}
          tabIndex={0}
          role="region"
          aria-label="方向键移动地图，按住 Shift 加速"
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
          className={"cm-venue" + (blocking || placing ? " is-placing" : "")}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onLostPointerCapture={(e) => pointers.current.delete(e.pointerId)}
          onContextMenu={(e) => {
            if (onFavorite) {
              e.preventDefault();
              tap.current = null;
              hit(e, true);
            }
          }}
        >
          {custom ? (
            <div
              className="cv-paper"
              style={{
                ...toPixel({ x: 50, y: 50 / ratio }),
                width: 100 * k,
                height: (100 * k) / ratio,
              }}
            >
              <img
                src={imageUrl}
                onLoad={({ currentTarget: img }) => {
                  const ratio = img.naturalWidth / img.naturalHeight;
                  setRatio(ratio);
                  if (size.w && size.h)
                    move(fit({ ...customBox, h: 100 / ratio }, size));
                  else move(null);
                }}
                alt="本地底图"
                draggable={false}
              />
              {booths
                .filter((b) => b.x != null && b.y != null)
                .map((b) => (
                  <button
                    key={b.id}
                    className="cv-pin"
                    style={{ left: b.x + "%", top: b.y + "%" }}
                    disabled={placing}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => inspect(b)}
                    aria-label={b.name}
                  >
                    <span>{b.space}</span>
                    <strong>{b.name}</strong>
                  </button>
                ))}
            </div>
          ) : (
            <>
              <canvas ref={canvas} aria-label="多楼层场馆地图" />
              {tables.map((p) => {
                const list = marked.get(p.code);
                if (!list?.length || (p.cell.corporate && !layers.companies))
                  return null;
                if (Math.min(p.w, p.h) * k >= 24)
                  return (
                    <BoothTile
                      key={p.code}
                      p={p}
                      rows={list}
                      selected={target?.code === p.code ? target.side : null}
                      onBroken={brokenCut}
                      layers={layers}
                      style={toPixel(p)}
                      k={k}
                    />
                  );
                const selected =
                  !target && list.find((b) => b.id === selectedId);
                if (selected)
                  return (
                    <button
                      key={p.code}
                      className="cv-pin"
                      style={toPixel(p)}
                      aria-pressed="true"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => inspect(selected)}
                    >
                      <span>
                        <MapPin size={15} />
                      </span>
                      <strong>{selected.name}</strong>
                    </button>
                  );
                return null;
              })}
              {enabled.filter(visiblePoint).map((p) => {
                const Icon = icons[p.kind] || MapPin;
                return (
                  <button
                    key={p.id}
                    className={"atlas-point kind-" + p.kind}
                    style={toPixel(p)}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      pick(p);
                      show("");
                    }}
                    title={pointName(p)}
                    aria-label={pointName(p)}
                  >
                    <Icon size={15} />
                  </button>
                );
              })}
            </>
          )}
        </div>
        {!custom && (
          <form className="cv-find" onSubmit={search}>
            <input
              aria-label="查找桌号"
              placeholder={detail ? "摊号、社团、设施" : "查找设施"}
              value={term}
              onChange={(e) => {
                input(e.target.value);
                say("");
              }}
            />
            <SearchHistory onPick={find} />
            <button title="查找桌号">
              <Search />
            </button>
          </form>
        )}
        {!custom && (
          <div className="atlas-floors">
            {floors.map((f) => (
              <button
                key={f}
                aria-pressed={floor === f}
                onClick={() => home(f)}
              >
                {f}F
              </button>
            ))}
            {history && (
              <button title="返回上次位置" onClick={() => navigate(history)}>
                <MoveLeft size={17} />
              </button>
            )}
          </div>
        )}
        {!custom && (
          <div className="atlas-menu">
            <button
              title="步行路线"
              aria-label="步行路线"
              aria-expanded={panel === "route"}
              onClick={() => show(panel === "route" ? "" : "route")}
            >
              <Route size={17} />
              <span>路线</span>
            </button>
            <button
              title="地图图层"
              aria-label="地图图层"
              aria-expanded={panel === "layers"}
              onClick={() => show(panel === "layers" ? "" : "layers")}
            >
              <Layers size={17} />
              <span>图层</span>
            </button>
          </div>
        )}
        <button
          className="cv-expand"
          title={expanded ? "退出全屏" : "全屏地图"}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Shrink /> : <Expand />}
        </button>
        {exportOpen && (
          <MapExport
            close={closeExport}
            rows={purchases}
            {...{
              event,
              day,
              rect,
              floor,
              detail,
              layers,
              marked,
              route,
              enabled,
              islands,
            }}
            bounds={custom ? customBox : floorBounds[floor]}
            paper={
              custom
                ? {
                    image: port.current?.querySelector(".cv-paper img"),
                    booths,
                    ratio,
                  }
                : null
            }
            blockades={settings.barriers}
            closed={settings.closed}
          />
        )}
        {panel === "layers" && (
          <LayerPanel
            value={options}
            setRadius={
              detail && floor === 1
                ? (radius) => saveLayers({ ...options, radius })
                : null
            }
            apply={apply}
            hideAux={() =>
              patchLayers({
                mini: false,
                scale: false,
                directions: false,
                legend: false,
              })
            }
            toggle={(id) => patchLayers({ [id]: !layers[id] })}
            reset={() => saveLayers(initialLayers)}
            close={() => show("")}
          />
        )}
        {panel === "route" && (
          <WalkPanel
            day={day}
            points={points}
            pending={pending}
            settings={settings}
            update={update}
            route={route}
            close={() => show("")}
            jump={jump}
            detail={detail}
            clear={() => update(emptyRoute)}
            finish={finish}
            block={() => {
              patchLayers({ closed: true });
              show("");
              block(true);
            }}
          />
        )}
        <div className="cv-controls">
          <button
            title="放大"
            onClick={() => zoomButton(true)}
            disabled={k >= 150}
          >
            <Plus />
          </button>
          <button
            title="缩小"
            onClick={() => zoomButton(false)}
            disabled={k <= 0.25}
          >
            <Minus />
          </button>
          <button
            title="适应窗口"
            onClick={() => (custom ? group("custom") : home(floor))}
          >
            <Maximize />
          </button>
        </div>
        {cutState && !blocking && !message && !panel && (
          <div className="atlas-load" role="status">
            {cutState === "loading" ? (
              <>
                <span className="cut-spinner" />
                正在加载摊位图…
              </>
            ) : cutState === "updateExtension" ? (
              <button type="button" onClick={onConnect}>
                请更新扩展
              </button>
            ) : cutState === "paused" ? (
              "后台读图已暂停"
            ) : cutState === "offline" ? (
              "离线中"
            ) : ["idle", "login", "unavailable"].includes(cutState) ? (
              <button type="button" onClick={onConnect}>
                连接 Circle.ms
              </button>
            ) : (
              <span title={cutState === "partial" ? "" : tr(cutState)}>
                {cutState === "partial" ? "部分摊位暂无图片" : "摊位图加载失败"}
              </span>
            )}
            {!["loading", "offline"].includes(cutState) && (
              <button
                type="button"
                onClick={() => {
                  retryOnce.current = true;
                  retryCuts((n) => n + 1);
                }}
              >
                重试
              </button>
            )}
            {cutState !== "loading" && (
              <button
                aria-label="关闭"
                type="button"
                onClick={() => setCutState("")}
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}
        {blocking && (
          <button
            className="cv-message"
            onClick={() => {
              block(false);
              say("");
            }}
          >
            点按场馆内的封闭通道 · 取消
            <X />
          </button>
        )}
        {message && !blocking && (
          <div className="cv-message" role="status">
            <button className="flat" onClick={() => say("")}>
              {tr(message)} <X size={14} />
            </button>
            {missing && !placing && (
              <>
                {suggestions(
                  boothTargets(missing, 0).filter(
                    (t) => t.day !== (missing.day || day),
                  ),
                  true,
                )}
                {suggestions(boothAlternatives(missing, missing.day || day))}
              </>
            )}
          </div>
        )}
        {!custom && !panel && !target && (
          <>
            {layers.mini && k > 1.4 && (
              <Mini camera={view} rect={rect} move={move} />
            )}
            <div className="atlas-captions">
              {!!genres?.legend.length && (
                <div
                  className="atlas-genre-key"
                  aria-label={tr("题材区域")}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  {genres.legend.map((name) => (
                    <span key={name}>
                      <i style={{ background: genreColor(name) }} />
                      {name}
                    </span>
                  ))}
                </div>
              )}
              {!detail && <span>场馆示意 · 本届配置待公布</span>}
              {layers.scale && (
                <span className="atlas-scale" style={{ width: k * step }}>
                  ≈ {step} m
                </span>
              )}
              {layers.directions && (
                <span>{floor <= 2 ? "← 东馆　西馆 →" : "↑ 南馆　↓ 西馆"}</span>
              )}
              {layers.legend && (
                <span className="atlas-legend">
                  ○ 未购买　◷ 在排　✓ 已购买　··· 连接廊
                </span>
              )}
              <a
                href={
                  detail
                    ? floor === 4
                      ? "https://www.comiket.co.jp/info-a/C109/C109kigyou/C109_Kigyou_Booth_Pamphlet.pdf"
                      : "https://www.comiket.co.jp/info-c/C109/C109AppealEnclosure.pdf"
                    : "https://www.bigsight.jp/visitor/floormap/"
                }
                target="_blank"
                rel="noreferrer"
              >
                场馆资料 ↗
              </a>
            </div>
            {layers.next && route && !route.failed && (
              <div className="atlas-next">
                <button onClick={() => jump(route.order[1])}>
                  <Navigation size={14} /> {pointName(route.order[1])} · ≈{" "}
                  {Math.round(route.legs[0].metres)} m
                </button>
                {route.order.length > 2 && (
                  <button
                    onClick={() =>
                      update({
                        start: route.order[1].id,
                        via: route.order.slice(2, -1).map((p) => p.id),
                      })
                    }
                  >
                    下一站
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {target && !custom && !panel && (
          <div className="cv-info">
            <b>
              {pointName(target)}
              {genres?.byDesk.has(target.code) &&
                " · " + genres.byDesk.get(target.code).join(" / ")}
            </b>
            <button aria-label="关闭桌号" onClick={() => pick(null)}>
              <X />
            </button>
            {target.alternatives?.length > 1 && (
              <div
                className="cv-choices"
                role="group"
                aria-label={tr("匹配的摊位")}
              >
                {target.alternatives.map(({ code, hall, side }, i) => (
                  <button
                    type="button"
                    key={code}
                    aria-pressed={target.code === code}
                    onClick={() =>
                      locateAddress(target.alternatives, target.similar, i)
                    }
                  >
                    {tr(hall)} {code}
                    {side}
                  </button>
                ))}
              </div>
            )}
            {suggestions(target.similar)}
            {matches.map((b) => (
              <div
                className="cv-circle"
                key={b.id}
                role="group"
                aria-label={b.name}
              >
                <button onClick={() => inspect(b)}>
                  {(team || b.hasItems || b.progressAt) && (
                    <Progress b={b} compact />
                  )}
                  {b.name} {locate(b)?.side}{" "}
                  {b.progress === "other" && b.progressNote}
                </button>
                {onFavorite && (
                  <button
                    title={tr("编辑收藏色") + " " + b.name}
                    onClick={() => onFavorite(b)}
                  >
                    <Palette />
                    收藏色
                  </button>
                )}
                <SocialLinks b={b} includeMenu includeCircle />
                {renderFieldActions?.(b)}
              </div>
            ))}
            {matches.length === 1 && matches[0].note && (
              <small className="line-note">{matches[0].note}</small>
            )}
            {onAdd &&
              target.cell &&
              (!target.cell.corporate || !matches.length) && (
                <button className="primary" onClick={() => onAdd(target.cell)}>
                  <Plus />
                  添加摊位
                </button>
              )}
            {(target.code || stops[target.id] || target.group) && (
              <div className="atlas-quick">
                <button onClick={() => beginRoute("start")}>设为起点</button>
                <button onClick={() => beginRoute("via")}>途经</button>
                <button onClick={() => beginRoute("end")}>到这里</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
export default function Venue(props) {
  // Atlas remounts per day to restore the appropriate camera and route.
  const pendingSearch = useRef(null);
  const [expanded, expand] = useState(false);
  return (
    <Atlas
      key={[
        props.event,
        props.day,
        props.scope,
        props.team,
        !!props.placing,
      ].join("-")}
      {...props}
      pendingSearch={pendingSearch}
      expanded={expanded}
      expand={expand}
    />
  );
}
