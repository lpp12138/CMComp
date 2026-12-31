import { useDeskPreview } from "./useDeskPreview.js";
import { useWalkingRoute } from "./useWalkingRoute.js";
import MapChecklist from "./MapChecklist.jsx";
import CustomPins from "./CustomPins.jsx";
import { useMenuImage } from "./menuCache.js";
import { routeStep } from "./routeStep.js";
import { genreLayer, genreColor } from "./venueGenres.js";
import { boothQuery } from "./discovery.js";
import { SearchHistory, saveSearch } from "./SearchHistory.jsx";
import {
  boothTargets,
  boothAlternatives,
  queryForTarget,
} from "./boothSearch.js";
import { deskHit } from "./deskHit.js";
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
  ListChecks,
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
import { c109, corporatePlans, locate, normalize, groupForHall, resolveSpace } from "./layout";
import { dayNumbers } from "./events";
import { swatches } from "./circle";
import { SocialLinks } from "./MenuReader.jsx";
import { Progress, progressIcons } from "./Progress.jsx";
import { mapProgress, progressLabels } from "./progress.js";
import { language, tr } from "./i18n.js";
import { isPrintMark, showMapProgress } from "./printMarks.js";
import LivePurchases from "./LivePurchases.jsx";
import { logDetail } from "./detailLog.js";
import { indexPurchases, purchaseTablesForArea } from "./purchaseAnchors.js";
import {
  atlasKey,
  readWalkSettings,
  emptyRoute,
  manualStop,
  read,
  world,
  floorBounds,
  mapBooths,
  indexedRoutePoints,
} from "./mapScene.js";
import { islandView } from "./mapIslands.js";
import { draw } from "./draw";
import {
  boothPoint,
  desks,
  eventNodes,
  floors,
  hallBoxes,
  miniPlans,
  contains,
  stops,
  visibleTables,
} from "./venueData.js";

import { LayerPanel, WalkPanel, pointName, useMapLayers } from "./Overview.jsx";
import "./venue.css";
import { isPending } from "./walkFilters.js";
import { nearbyPurchase } from "./nearbyPurchase.js";
import "./nearby-purchase.css";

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
function save(key, value) {
  try {
    localStorage[key] = JSON.stringify(value);
  } catch {}
}
const minZoom = 0.13;
function fit(box, size, floor = box.floor) {
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    k: Math.max(
      minZoom,
      Math.min((size.w - 24) / box.w, (size.h - 114) / box.h),
    ),
    floor,
  };
}
function zoom(view, factor, x = 0, y = 0) {
  const k = Math.min(150, Math.max(minZoom, view.k * factor));
  if (k === view.k) return view;
  return {
    ...view,
    k,
    x: view.x + x * (1 / view.k - 1 / k),
    y: view.y + y * (1 / view.k - 1 / k),
  };
}
function withinTap(start, e) {
  return (
    start?.pointerId === e.pointerId &&
    Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) <
      (start.pointerType === "touch" ? 8 : 5)
  );
}
function gesture(points, rect) {
  const [a, b = a] = points.values();
  return {
    x: (a.clientX + b.clientX - rect.left - rect.right) / 2,
    y: (a.clientY + b.clientY - rect.top - rect.bottom) / 2,
    d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}
function Cut({ src, row, missing, onBroken }) {
  const image = useMenuImage(src, undefined, src === row.imageUrl);
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return <span className="atlas-placeholder">{missing}</span>;
  return (
    <img
      src={image}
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
          layers.progress && row && showMapProgress(row) && mapProgress(row);
        const bought = status === "bought";
        const Icon =
          status && (progressIcons[status] || progressIcons.pending);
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
          layers.markedNumbers && (!row || !isPrintMark(row))
            ? ""
            : (layers.numbers && px >= 44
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
            data-bought={bought || undefined}
            data-selected={selected === side || undefined}
            style={{
              "--slot-color": color ? color + (bought ? "66" : "") : undefined,
            }}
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
            {row && (extra || Icon) && (px >= 42 || bought) && (
              <span className="atlas-slot-tags">
                {Icon && (
                  <Icon
                    size={bought ? Math.min(26, px * 0.45) : 13}
                    data-progress={status}
                    role="img"
                    aria-label={row.name + " · " + tr(progressLabels[status])}
                  />
                )}
                {px >= 42 && extra}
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
  const status = layers.progress && rows.filter(showMapProgress);
  const progress = status?.length > 0;
  const bought = progress && status.every((b) => mapProgress(b) === "bought");
  const badge = bought ? Math.min(28, px * 0.5) : px < 50 ? 14 : 18;
  if (!photos.length && !progress && !info.length && !note && !title)
    return null;
  return (
    <div
      className="atlas-tile"
      data-bought={bought || undefined}
      style={{
        ...style,
        width: w * 0.95,
        height: h * 0.95,
        borderTop:
          layers.colors && swatches[first.color]
            ? "3px solid " + swatches[first.color] + (bought ? "66" : "")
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
          {layers.numbers &&
            (!layers.markedNumbers || rows.some(isPrintMark)) &&
            px >= 48 && <b>{first.space || p.code}</b>}
        </div>
      )}
      {!photos.length && title && <span className="atlas-name">{title}</span>}
      {progress && (
        <span className="cv-progress" style={{ "--badge": badge + "px" }}>
          {status.slice(0, Math.max(1, Math.floor(w / badge))).map((v) => {
            const key = mapProgress(v),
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
      {!!info.length && (!bought || px >= 72) && (
        <span className="atlas-tags">{info.join(" ")}</span>
      )}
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
  companyFeed,
  onCompanyFloor,
  purchases,
  printView,
  expanded,
  expand,
  event,
  day,
  booths,
  selectedId,
  onSelect,
  onInspect,
  socialCard,
  updatingId,
  socialTimeoutId,
  renderFieldActions,
  filters,
  catalog,
  criteria,
  clearFilters,
  sharedLayers,
  onAdd,
  onFavorite,
  canFavorite,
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
  const background = useMenuImage(imageUrl, undefined, false);
  const detail = c109(event),
    key = atlasKey(event, day, team, scope);
  // The venue camera follows the visitor. Routes still use workspace IDs.
  const cameraKey = detail && !imageUrl ? atlasKey(event, day, false) : key;
  const layerState = useMapLayers(sharedLayers);
  const { value: options, patchLayers } = layerState;
  const layers = options.layers;
  const [plan, changePlan] = useState(() => ({
    settings: readWalkSettings(key),
  }));
  const { settings } = plan;
  const [camera, move] = useState(() => read(cameraKey, read(key, null)));
  const lastCamera = useRef();
  if (camera?.floor) lastCamera.current = camera;
  useEffect(
    () => () => {
      if (lastCamera.current) save(cameraKey, lastCamera.current);
    },
    [cameraKey],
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
    searchField = useRef(null),
    pointers = useRef(new Map()),
    tap = useRef(null),
    handledTouch = useRef(false);
  useEffect(() => {
    const node = port.current;
    // A tap handled on pointerup can open a dialog under the finger. Cancel
    // the follow-up click before it can activate a newly exposed action.
    const reset = () => { handledTouch.current = false; };
    const finish = (event) => {
      if (handledTouch.current && event.cancelable) event.preventDefault();
      reset();
    };
    node.addEventListener("touchstart", reset, { passive: true });
    node.addEventListener("touchend", finish, { passive: false });
    return () => {
      node.removeEventListener("touchstart", reset);
      node.removeEventListener("touchend", finish);
    };
  }, []);
  const custom = placing || camera?.floor === 0;
  const [ratio, setRatio] = useState(1);
  const customBox = { x: 0, y: 0, w: 100, h: 100 / ratio, floor: 0 };
  const view =
    custom && camera?.floor !== 0
      ? fit(customBox, size)
      : camera || fit(world, size);
  const { floor, k } = view;
  useEffect(() => {
    onCompanyFloor?.(detail && floor === 4);
    return () => onCompanyFloor?.(false);
  }, [floor, detail, onCompanyFloor]);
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
  const companyPlan = floor === 4 && corporatePlans[centerGroup];
  const hasCompanyDesks = floor === 4 && (companyPlan
    ? companyPlan.tables.length > 0
    : Object.values(corporatePlans).some((plan) => plan.tables.length));
  const selectedGroup = k <= fit(world, size).k * 1.12 ? "all" : centerGroup;
  function applyStep(action) {
    const next = routeStep(plan, action);
    changePlan(next);
    save(key + ".walk", next.settings);
  }
  function update(patch) {
    applyStep({ patch });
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
        if (pending.targets) {
          input(pending.term);
          locateAddress(pending.targets, pending.similar);
        } else find(pending.term, day);
        return;
      }
    }
    if (!focus) return;
    if (!detail) return say("本届配置图尚未公布");
    if (focus.companyGroup) return group(focus.companyGroup);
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
    const id = setTimeout(() => save(cameraKey, camera), 160);
    return () => clearTimeout(id);
  }, [camera, cameraKey]);
  useEffect(() => {
    if (!expanded && !panel) return;
    const esc = (e) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      if (panel) {
        show("");
        port.current.focus({ preventScroll: true });
      } else if (target) pick(null);
      else expand(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [expanded, panel, target]);
  useEffect(() => {
    if (!expanded) return;
    const prior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prior;
    };
  }, [expanded]);
  function mapKeyDown(e) {
    if (
      e.target !== e.currentTarget ||
      e.defaultPrevented ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.nativeEvent.isComposing ||
      panel ||
      pointers.current.size ||
      document.querySelector("dialog[open]")
    )
      return;
    if (e.key === "/" && searchField.current) {
      e.preventDefault();
      searchField.current.focus();
      searchField.current.select();
      return;
    }
    if (["=", "+", "-"].includes(e.key)) {
      e.preventDefault();
      zoomButton(e.key !== "-");
      return;
    }
    const direction = arrowPan[e.key];
    if (!direction) return;
    e.preventDefault();
    const [dx, dy] = direction;
    const step = (e.shiftKey ? 160 : 48) / view.k;
    move({ ...view, x: view.x + dx * step, y: view.y + dy * step });
  }
  useEffect(() => {
    const node = port.current;
    function wheel(e) {
      if (e.target.closest(".live-dock,.live-rows[data-scroll]")) return;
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
  const customBooths = useMemo(
    () => custom && !placing && layers.todo ? booths.filter(isPending) : booths,
    [custom, placing, layers.todo, booths],
  );
  const { marked, destinations, pending } = useMemo(
    () => mapBooths(booths, detail, layers.todo),
    [booths, detail, layers.todo],
  );
  const { points, pointsById } = useMemo(
    () => indexedRoutePoints(destinations, settings, detail, day, target, catalog),
    [destinations, settings, target, detail, day, catalog],
  );
  const route = useWalkingRoute(pointsById, settings, detail, day);
  const nextStop = route && !route.failed && route.order[1];
  const nearby =
    !custom &&
    !settings.end &&
    !panel &&
    !message &&
    !blocking &&
    (layers.next || layers.progress) &&
    nearbyPurchase(pending, marked, target || { ...view, group: centerGroup });
  const nearbyLabel = nearby && tr("附近待购") + " · " + pointName(nearby);
  const canAdvance = layers.next && nextStop && route.order.length > 2;
  function arrive() {
    applyStep({ route });
    pick(null);
  }
  useLayoutEffect(() => {
    if (ready && !placing && printView)
      printView.current = { key, rect, floor };
  });
  const islands = useMemo(
    () =>
      detail && floor === 1 && !custom && options.radius != null
        ? islandView(day, floor, marked, options.radius)
        : null,
    [day, floor, marked, detail, custom, options.radius],
  );
  const tables = useMemo(() => {
    if (!detail || !ready || custom) return [];
    const all = visibleTables(floor, rect, day);
    return islands ? all.filter((t) => islands.codes.has(t.code)) : all;
  }, [camera, size, day, detail, custom, islands, floor === 4 && companyFeed?.frame]);
  const genres = useMemo(
    () => (layers.genre && detail && !custom ? genreLayer(day, tables) : null),
    [layers.genre, detail, custom, day, tables],
  );
  // Purchase cards are interactive DOM controls. Their layout, scrolling
  // and drag state do not trigger a redraw of the underlying canvas.
  const purchaseRows = layers.purchases ? purchases : null;
  const purchaseIndex = useMemo(
    () => purchaseRows?.length ? indexPurchases(purchaseRows, true) : null,
    [purchaseRows],
  );
  const purchaseTables = useMemo(
    () => purchaseTablesForArea(tables, selectedGroup,
      hallFilter && groupForHall(hallFilter) === selectedGroup ? hallFilter : null),
    [tables, selectedGroup, hallFilter],
  );
  useLayoutEffect(() => {
    if (!ready || custom) return;
    const id = requestAnimationFrame(() => {
      draw(canvas.current, {
        livePhotoSize: thumbnailSize,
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
    });
    return () => cancelAnimationFrame(id);
  }, [
    ready,
    custom,
    size,
    camera,
    day,
    detail,
    marked,
    tables,
    layers,
    islands,
    target,
    route,
    settings,
    language,
    window.devicePixelRatio,
  ]);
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
  const membership = useMemo(
    () =>
      restricted || layers.todo
        ? visible
            .split(",")
            .map((code) =>
              marked
                .get(code)
                ?.map((b) => b.id)
                .join("|"),
            )
            .join(",")
        : "",
    [restricted, layers.todo, visible, marked],
  );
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
          needsCut(marked.get(code), restricted || layers.todo) ||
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
  }, [visible, queue, retry, membership, restricted, layers.todo]);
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
  const { matches, hiddenDesk } = useDeskPreview({
    target, marked, catalog, criteria, filtering: !!clearFilters,
  });
  // A tapped desk may appear before its cuts, or with thumbnails disabled.
  // Only inspect the visible desk, never every circle inside the viewport.
  // Panning can change the viewport queue while a desk is being read. It
  // only matters for the fallback that first discovers an empty desk.
  const readMissing =
    !matches.length &&
    !restricted &&
    !layers.todo &&
    !visible.split(",").includes(target?.code)
      ? onViewport
      : null;
  const matchIds = JSON.stringify(
    matches.map((b) => [b.id, b.webId, b.day, b.space]),
  );
  useEffect(() => {
    if (!onInspect || !target?.cell || target.cell.corporate || custom || panel)
      return;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    async function inspectTarget() {
      if (readMissing)
        await readMissing({ day, codes: [target.code], signal });
      // When closing the sheet on a shared desk, reclaim its active read
      // before starting another lookup for the neighbouring half.
      const selected = matches.find((b) => b.id === selectedId);
      if (selected) await onInspect(selected, signal);
      for (const booth of matches) {
        if (signal.aborted) break;
        if (booth === selected) continue;
        await onInspect(booth, signal);
      }
    }
    inspectTarget().catch(() => {});
    return () => ctrl.abort();
  }, [day, target, matchIds, selectedId, onInspect, readMissing, custom, panel]);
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
    if (selectedDay && selectedDay !== day && onDay && !placing) {
      pendingSearch.current = { day: selectedDay, term };
      onDay(selectedDay);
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
  function openPurchase(id) {
    const point = pointsById.get("b:" + id);
    const list = custom ? customBooths : marked.get(point?.code) || [];
    const booth = list.find((b) => b.id === id);
    if (!booth) return;
    logDetail("map.open", {
      ref: id, day, mode: team ? "team" : "personal",
      remaining: booth.remaining, quantity: booth.quantity,
    });
    if (custom) return inspect(booth);
    if (!point) return;
    const slots = !point.cell.corporate && deskSlots(list);
    const side = slots ? (slots[1] === booth ? "b" : "a") : "";
    // The sheet reduces the map viewport. Keep its scale and centre the
    // selected booth in the remaining space, even from a fitted overview.
    navigate({ ...view, x: point.x, y: point.y });
    pick({ ...sidePoint(point, side), purchaseId: id });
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
    const desk = deskHit(tables, marked, layers, x, y);
    if (!desk) {
      pick(null);
      say("");
      return;
    }
    const { p, slots, index, b } = desk;
    const touch = e.pointerType === "touch";
    const width = slots ? p.w / 2 : p.w;
    if (Math.min(width, p.h) * k < (touch ? 24 : 12) && (touch || !favorite)) {
      jump(p);
      return;
    }
    const point = slots ? sidePoint(p, index ? "b" : "a") : p;
    if (b && favorite && onFavorite && (!canFavorite || canFavorite(b))) onFavorite(b);
    else if (touch && b?.hasItems && renderFieldActions) {
      // Keep the checklist in reach and the selected desk above it. The
      // circle name in the preview still opens the full detail dialog.
      navigate({ ...view, x: p.x, y: p.y });
      pick(point);
    } else {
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
    if (withinTap(tap.current, e)) return;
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
    if (!pointers.current.delete(e.pointerId)) return;
    const start = tap.current;
    tap.current = null;
    if (!withinTap(start, e)) return;
    handledTouch.current = e.pointerType === "touch";
    // Activate only on confirmed taps. Depending on the browser, the native
    // click may land on the captured map or on the original marker.
    const marker = start.target.closest(".cv-pin, .atlas-point, .atlas-purchase");
    if (marker) return marker.click();
    // A small drift on release must not change the chosen side of a desk.
    hit(
      start,
      !!onFavorite &&
        e.pointerType === "touch" &&
        e.timeStamp - start.timeStamp > 500,
    );
  }
  function cancelPointer(e) {
    if (pointers.current.delete(e.pointerId)) tap.current = null;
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
    update(manualStop(settings, role, target.id));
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
  const scales = [minZoom, 0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 150];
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
          {team && (
            <button
              type="button"
              className="map-checklist-toggle"
              title={tr("查看购买清单")}
              aria-label={tr("查看购买清单")}
              aria-expanded={panel === "orders"}
              onClick={() => {
                if (panel !== "orders") logDetail("map.checklist", {day, mode:"team", count:purchases.length});
                show(panel === "orders" ? "" : "orders");
              }}
            >
              <ListChecks size={18} />
              <span>{tr("购买清单")}</span>
            </button>
          )}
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
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight = - /"
          onKeyDown={mapKeyDown}
          className={"cm-venue" + (blocking || placing ? " is-placing" : "")}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={cancelPointer}
          onLostPointerCapture={cancelPointer}
          onContextMenu={(e) => {
            // A label may be far from its booth. Never act on the desk
            // underneath it when a mobile browser emits a context menu.
            if (e.target.closest(".live-order")) {
              e.preventDefault();
              return;
            }
            if (onFavorite) {
              e.preventDefault();
              // A touch long press is committed only on pointerup.
              if (e.nativeEvent.pointerType === "touch") return;
              tap.current = null;
              if (placing || blocking) return;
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
                src={background}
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
              <CustomPins
                booths={customBooths}
                placing={placing}
                progress={layers.progress}
                onSelect={onSelect}
                label={tr("此位置的摊位")}
              />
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
                      onClick={(e) => {
                        if (!e.detail) inspect(selected);
                      }}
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
                    onClick={(e) => {
                      if (e.detail) return;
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
          {ready && !blocking && !placing && purchaseIndex && (
            <LivePurchases
              key={key + ".cards." + floor}
              storageKey={key + ".cards." + floor}
              port={port}
              camera={view}
              size={size}
              tables={purchaseTables}
              obstacleTables={tables}
              marked={marked}
              layers={layers}
              byId={purchaseIndex}
              paperBooths={custom ? customBooths : null}
              ratio={ratio}
              open={openPurchase}
              day={day}
              team={team}
            />
          )}
        </div>
        {!custom && (
          <form className="cv-find" onSubmit={search}>
            <input
              ref={searchField}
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
        {custom && !placing && <div className="atlas-menu">{filters}</div>}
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
            {filters}
            <button
              title="地图图层"
              aria-label="地图图层"
              aria-expanded={panel === "layers"}
              onClick={() => show(panel === "layers" ? "" : "layers")}
            >
              <Layers size={17} />
              <span>图层</span>
              {cutState && cutState !== "loading" && <sup>•</sup>}
            </button>
          </div>
        )}
        <button
          className="cv-expand"
          title={expanded ? "退出全屏" : "全屏地图"}
          onClick={() => {
            if (panel === "orders") show("");
            expand(!expanded);
          }}
        >
          {expanded ? <Shrink /> : <Expand />}
        </button>
        {panel === "orders" && (
          <MapChecklist
            catalog={catalog}
            purchases={purchases}
            inspect={inspect}
            close={() => show("")}
          />
        )}
        {panel === "layers" && (
          <LayerPanel
            {...layerState}
            showRadius={detail && floor === 1}
            detail={detail}
            hasRoute={pointsById.has(settings.start) && pointsById.has(settings.end)}
            close={() => show("")}
          >
            {cutState && cutState !== "loading" && (
              <div className="cut-status" role="status">
                {cutState === "updateExtension" ? (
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
                {cutState !== "offline" && (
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
                <button
                  aria-label="关闭"
                  type="button"
                  onClick={() => setCutState("")}
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </LayerPanel>
        )}
        {panel === "route" && route === undefined && (
          <span role="status">{tr("正在计算路线…")}</span>
        )}
        {panel === "route" && (
          <WalkPanel
            day={day}
            points={points}
            pointsById={pointsById}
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
            disabled={k <= minZoom}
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
        {floor === 4 && companyFeed && !panel && !target && !blocking && !message && (
          <div className="atlas-load" role="status">
            {companyFeed.frame.status === "busy" ? (
              <><span className="cut-spinner" />{tr("正在加载摊位图…")}</>
            ) : !layers.companies ? (
              <button onClick={() => patchLayers({ companies: true })}>{tr("企业摊")}</button>
            ) : hasCompanyDesks ? tr("企业摊位置示意图") : (
              <>
                {tr("暂无企业摊坐标")}
                {companyPlan && (
                  <a href={companyPlan.source} target="_blank" rel="noreferrer">
                    {tr("官方企业手册 ↗")}
                  </a>
                )}
                {!companyFeed.enabled || companyFeed.frame.status === "login" ? (
                  <button onClick={onConnect}>{tr("连接 Circle.ms")}</button>
                ) : (
                  <button onClick={companyFeed.read}>{tr("刷新")}</button>
                )}
              </>
            )}
          </div>
        )}
        {cutState === "loading" && !blocking && !message && !panel && (
          <div className="atlas-load" role="status">
            <span className="cut-spinner" />
            正在加载摊位图…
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
              {nearby && (
                <button
                  className="walk-shortcut"
                  title={nearbyLabel}
                  aria-label={nearbyLabel}
                  onClick={() => jump(nearby)}
                >
                  {tr("附近待购")} · {nearby.code}{nearby.side}
                </button>
              )}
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
            {layers.next && (nextStop || plan.previous) && (
              <div className="atlas-next">
                {nextStop && (
                  <button onClick={() => jump(nextStop)}>
                    <Navigation size={14} /> {pointName(nextStop)} · ≈{" "}
                    {Math.round(route.legs[0].metres)} m
                  </button>
                )}
                {canAdvance && (
                  <button onClick={arrive}>
                    {tr("已到站，继续")}
                  </button>
                )}
                {plan.previous && (
                  <button
                    aria-label={tr("撤销到站")}
                    onClick={() => applyStep({ undo: true })}
                  >
                    {tr("撤销")}
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {target && !custom && !panel && (
          <div className="cv-info" key={target.id + (target.side || "")}>
            <b aria-live="polite" title={pointName(target)}>
              <span>
                {pointName(target)}
                {genres?.byDesk.has(target.code) &&
                  " · " + genres.byDesk.get(target.code).join(" / ")}
              </span>
            </b>
            {nearby && (
              <div className="walk-shortcut">
                <button
                  aria-label={nearbyLabel}
                  title={nearbyLabel}
                  onClick={() => jump(nearby)}
                >
                  <Navigation size={15} />
                  <span>
                    <small>{tr("附近待购")}</small>
                    {nearby.code}{nearby.side}
                  </span>
                </button>
              </div>
            )}
            {canAdvance && target.id === nextStop.id && (
              <div className="walk-shortcut">
                <button onClick={arrive}>{tr("已到站，继续")}</button>
              </div>
            )}
            <button
              className="close-desk"
              aria-label="关闭桌号"
              onClick={() => pick(null)}
            >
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
                  {((team && b.team) || b.hasItems || b.progressAt) && (
                    <Progress b={b} compact />
                  )}
                  {b.name} {locate(b)?.side}{" "}
                  {b.progress === "other" && b.progressNote}
                </button>
                {onFavorite && (!canFavorite || canFavorite(b)) && (
                  <button
                    title={tr("编辑收藏色") + " " + b.name}
                    onClick={() => onFavorite(b)}
                  >
                    <Palette />
                    收藏色
                  </button>
                )}
                {updatingId === b.id && <small role="status">{tr("正在更新")}</small>}
                {socialTimeoutId === b.id && <small role="status">{tr("查找超时，请在摊位详情刷新链接。")}</small>}
                <SocialLinks b={socialCard ? socialCard(b) : b} includeMenu includeCircle />
                {renderFieldActions?.(b) ?? (
                  b.note && <small className="line-note">{b.note}</small>
                )}
              </div>
            ))}
            {hiddenDesk && (
              <button type="button" onClick={clearFilters}>
                {tr("已筛选")} · {tr("清除筛选")}
              </button>
            )}
            {onAdd && !hiddenDesk &&
              target.cell &&
              (!target.cell.corporate || !matches.length) && (
                <button
                  className={matches.length ? "flat" : "primary"}
                  onClick={() => onAdd(target.cell)}
                >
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
