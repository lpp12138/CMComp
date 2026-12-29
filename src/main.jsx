import { FilterToggle } from "./FilterToggle.jsx";
import { CirclePrecache } from "./CirclePrecache.jsx";
import { markInk } from "./markColor.js";
import { discoveryProfile } from "./chatDiscovery.js";
import { boothKey } from "./tables.js";
import { isTeamRecovery, takeRecoveryLink, teamInvitation, teamRecovery } from "./teamEndpoint.js";
import { usePersonalSync } from "./usePersonalSync.js";
import { CopyRecovery, RecoveryFields } from "./TeamRecovery.jsx";
import { enablePersonalSync } from "./personalSync.js";
import { boothHall, hallForSave } from "./boothHall.js";
import { BoothSearchInput } from "./BoothSearchInput.jsx";
import { bindAndroidBack } from "./androidBack.js";
import { LinkPreview } from "./LinkPreview.jsx";
import { ImagePreview, usePreview, usePreviewCut } from "./ImagePreview.jsx";
import { imageUpgradeBlocked, subscribeImageUpgrade } from "./offline.js";
import { cacheMenuImage, useMenuImage } from "./menuCache.js";
import { hasSeenMenu, loadMenuSeen } from "./menuSeen.js";
import { menuProvider, scanMenusAI } from "./menuSearch.js";
import "./webview.js";
import { supportsWebSearch } from "../agent/webSearch.js";
import { Art } from "./Art.jsx";
import { MapListRows } from "./MapListRows.jsx";
import { MenuGridRows } from "./MenuGridRows.jsx";
import { useFavoriteCuts } from "./useFavoriteCuts.js";
import { useVisibleCuts } from "./useVisibleCuts.js";
import { indexCuts, attachCuts, mapNeighbors } from "./mapCuts";
import { inLibrary } from "./library";
import { activeEvent, events, eventKey, dayNumbers } from "./events.js";
import { tr, prepareLanguage, syncLanguage, localDate, wikiUrl } from "./i18n.js";
import { applyAppearance } from "./Preferences.jsx";
import {
  loadCirclePreferences,
  saveCirclePreferences,
} from "./circlePreferences.js";
import { TeamDirectory } from "./TeamDirectory.jsx";
import { Totals, InlineNote, BoothOrder } from "./Shopping.jsx";
import { mapPurchaseRows, overlayOrders, personalOrder } from "./mapOrders.js";
import { purchaseRows } from "./purchaseExport.js";
import { orderProgress, purchaseAction, purchasedQuantity } from "./shopping.js";
import { useOrderView } from "./useOrderView.js";
import { CircleRefresh } from "./Buyer.jsx";
import { SocialLinks } from "./MenuReader.jsx";
import { DirectoryNeighbors } from "./DirectoryNeighbors.jsx";
import { personalProfiles, resolveBoothProfile, withPersonalLinks } from "./teamSocial.js";
import { SocialLookupSettings, useSocialLookup } from "./SocialLookupSettings.jsx";
import { crossSocial, timedSocialRequest } from "./crossSocial.js";
import { useFavoriteSync } from "./useFavoriteSync.js";
import { useTeamList } from "./useTeamList.js";
import {
  fetchBoothSocial,
  fetchMapCuts,
  upgradeMapCuts,
} from "./circleSync.js";

import { Progress } from "./Progress.jsx";
import { Companies, CompanyMapLink } from "./Companies.jsx";
import { withCompanyArt } from "./companyArt.js";
import { useCompanies } from "./useCompanies.js";
import { displayCompany, companyPurchaseDays, missingCompanies } from "./companies.js";
import { GoogleTeam, takeGasInvite } from "./GasTeam.jsx";
import {
  desktop,
  nativeCatalog,
  mobile,
  inviteBase,
  basePath,
  pages as staticBuild,
  discoverModelTransport,
} from "./runtime.js";
import { probeExtensionStatus } from "./browserTools.js";
import { ChatLauncher } from "./ChatLauncher.jsx";
import "./agent-chat.css";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Map as MapIcon,
  PanelRightClose,
  PanelRightOpen,
  Building2,
  Sparkles,
  List,
  Settings,
  BookOpen,
  ShoppingBag,
  Users,
  Plus,
  Star,
  Search,
  X,
  ChevronRight,
  MapPin,
  Upload,
  ExternalLink,
  RefreshCw,
  Copy,
  Pencil,
  Trash2,
  LocateFixed,
  Layers,
  UserPlus,
  ArrowDownToLine,
  Printer,
  Circle,
  CircleMinus,
  CheckCircle2,
  CircleAlert,
  Info,
} from "lucide-react";
import { mapBoothFields, officialId } from "./boothFields.js";
import { importCatalog, personalApi } from "./personal";
import BatchItems from "./BatchItems";
import { useGallerySelection } from "./GallerySelection.jsx";
import MenuReader from "./MenuReader";
import Venue from "./Venue";
import { useMapLayers } from "./Overview.jsx";
import { MapItems } from "./MapItems.jsx";
import { toggleMarkColor } from "./printMarks.js";
import { WalkFilters } from "./WalkFilters.jsx";
import {
  initialWalkFilter,
  hasWalkFilter,
  filterWalkBooths,
  isPending,
} from "./walkFilters.js";
import { PrintMap } from "./PrintMap.jsx";
import { halls, locate, c109, boothMatcher, resolveSpace } from "./layout";
import {
  api as request,
  teamRoot,
  normalizeServer,
  local,
  configure,
  parseRows,
  yen,
} from "./client";
import "./style.css";
import "./next.css";
import "./field.css";
import { Circles, revealDirectoryFocus } from "./Circles.jsx";
import { useRelease } from "./useRelease.js";
import { AccountSettings, TripSettings } from "./WorkspaceSettings.jsx";
import { ChatMemorySettings } from "./ChatMemory.jsx";
import { BrowsingSettings } from "./BrowsingSettings.jsx";
import { CirclePreferenceSettings } from "./Discovery.jsx";
import { LocalSettings } from "./LocalSettings.jsx";
import { useSettingsReturn } from "./useSettingsReturn.js";
import { canExpand, findWords } from "./queryExpansion.js";
import { boothQuery, localDirectoryRows } from "./discovery.js";
import MenusScan from "./MenusScan.jsx";
import { connectBridge } from "./bridge.js";
import { dispatchInWorkspace } from "./mcpDispatch.js";
import {
  snapshot,
  linked,
  settings,
  saveSettings,
  scanSocial,
  agentRequest,
  applyMenus,
} from "./agent.js";

import {
  useGitSync,
  GitFields,
  GitManage,
  GitPublish,
  githubSession,
} from "./GitTeam";
import { useFeed } from "./WebCatalog.jsx";
import { CirclePanel } from "./Buyer";
import { swatches, readFavorites, shareFields } from "./circle";
import { logDetail, startDetailLog } from "./detailLog.js";

startDetailLog();
const loadingTeam = {
  id: "loading",
  event: activeEvent(),
  name: "",
  me: {},
  members: [],
  booths: [],
  items: [],
  maps: {},
};
const emptyAliases = [];
const emptyDirectoryFilter = Object.freeze({});
const modeKey = eventKey("cmcomp.mode");
const shortcut = new URLSearchParams(location.search).get("open");
function getSession() {
  if (recovery || gasInvite || (shortcut === "menus" && !invite)) return local;
  return localStorage[modeKey] === "personal"
    ? local
    : localStorage[key] || local;
}
const pages = [
  "摊位地图",
  "品书库",
  "购买清单",
  "社团列表",
  "本地设置",
  "企业摊",
  "队伍列表",
  "打印地图",
];
const key = eventKey("cmcomp.token");
let recovery = takeRecoveryLink();
let gasInvite = takeGasInvite();
const invite = new URLSearchParams(location.search).get("join");
function CircleEdit({ b, onEdit }) {
  const [choice, pick] = useState(b.color || 1);
  return (
    <>
      <strong>
        {b.name} · {b.hall} {b.space}
      </strong>
      <input type="hidden" name="color" value={choice} />
      <span>收藏颜色 · {choice}</span>
      <div className="circle-colors">
        {swatches.map(
          (hex, i) =>
            i > 0 && (
              <button
                type="button"
                key={i}
                style={{ "--tone": hex, background: hex, color: markInk(hex) }}
                aria-label={"收藏色 " + i}
                aria-pressed={choice === i}
                onClick={() => {
                  if (i !== choice) onEdit();
                  pick(i);
                }}
              >
                {i}
              </button>
            ),
        )}
      </div>
      <label>
        {linked(b) ? "Circle 备注" : "本地备注"}
        <textarea
          rows="4"
          name="circleNote"
          defaultValue={linked(b) ? b.circleNote : b.note}
        />
      </label>
      <small>
        {linked(b)
          ? "先保存在本机，后台同步到 Circle.ms。采购备注保持不变。"
          : "保存后为此社团添加本地星标，随时可以在列表取消。"}
      </small>
    </>
  );
}
function Field({ label, name, type = "text", value, ...props }) {
  return (
    <label>
      {tr(label)}
      <input name={name} type={type} defaultValue={value} {...props} />
    </label>
  );
}
function JoinFields({ repair, restore }) {
  const [value, change] = useState(invite || "");
  const [server, configure] = useState(
    (invite && new URLSearchParams(location.search).get("server")) ||
    teamRoot() || (staticBuild ? "" : location.origin),
  );
  let target, problem;
  try {
    target = teamInvitation(value).server;
  } catch (error) {
    problem = error.message;
  }
  return (
    <>
      <label>
        {tr("邀请链接或邀请码")}
        <input
          name="code"
          value={value}
          autoComplete="off"
          onChange={(e) => {
            const text = e.target.value;
            if (isTeamRecovery(text)) restore(text);
            else change(text);
          }}
        />
      </label>
      {problem && <small role="alert">{tr(problem)}</small>}
      <Field name="nickname" label="你的昵称" />
      {target ? (
        <small style={{ overflowWrap: "anywhere" }}>{tr("队伍服务器")} · {target}</small>
      ) : (
        <details open={repair}>
          <summary style={{ overflowWrap: "anywhere" }}>
            {tr("进阶设置")} · {tr("队伍服务器")} {server}
          </summary>
          <label>
            {tr("队伍服务器")}
            <input name="server" type="url" value={server}
              onChange={(e) => configure(e.target.value)} />
          </label>
        </details>
      )}
    </>
  );
}

function BoothLocation({ event, day, editing, prefill }) {
  const initialHall = editing?.hall || prefill?.hall ||
    (c109(event) ? "" : events[event]?.halls[0] || "");
  const initialSpace = editing?.space ||
    (prefill ? prefill.code + (prefill.side || "") : "");
  const [{ mapped, conflict }, setHint] = useState(() =>
    boothHall(event, { hall: initialHall, space: initialSpace, day: editing?.day || day }),
  );
  function update(e) {
    const { hall, day, space } = e.target.form.elements;
    setHint(boothHall(event, { hall: hall.value, day: day.value, space: space.value }));
  }
  return (
    <>
      <div className="fields" onChange={update}>
        <label>
          日期
          <select name="day" defaultValue={editing?.day || day}>
            {dayNumbers(event).map((n) => (
              <option key={n} value={n}>
                Day {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          展馆
          <input
            name="hall"
            list="halls"
            required={!mapped}
            placeholder={mapped}
            defaultValue={initialHall}
          />
          <datalist id="halls">
            {(events[event]?.halls || []).map((h) => (
              <option key={h}>{h}</option>
            ))}
          </datalist>
        </label>
        <Field
          name="space"
          label="摊位号"
          required
          value={initialSpace}
          placeholder="カ23a"
        />
      </div>
      {mapped && (
        <small role="status">
          {tr("地图展馆")} · {mapped}
          {conflict && " · " + tr("所选展馆与地图不符，请核对展馆或摊位号。")}
        </small>
      )}
    </>
  );
}
function Link({ url, children }) {
  return (
    url && (
      <a target="_blank" rel="noreferrer" href={url}>
        {children}
        <ExternalLink size={14} />
      </a>
    )
  );
}
function MenuPoster({ b }) {
  const url = b.imageUrl;
  const preview = usePreview();
  const src = useMenuImage(url);
  return (
    <>
      <button
        className="preview-image"
        type="button"
        onClick={() => preview(b, [url], 0, "品书原图")}
      >
        <img
          className="poster"
          src={src}
          alt="打开品书原图"
          referrerPolicy="no-referrer"
        />
      </button>
      {/^https?:/.test(url) && (
        <small>
          {tr(
            !src
              ? "正在缓存品书…"
              : src.startsWith("blob:")
                ? "品书已缓存到本机"
                : "未缓存，使用在线图片",
          )}
        </small>
      )}
    </>
  );
}

function App() {
  const [checkingTransport, setCheckingTransport] = useState(desktop);
  useEffect(() => {
    if (desktop) discoverModelTransport().then(() => setCheckingTransport(false));
  }, []);
  const upgradeBlocked = React.useSyncExternalStore(
    subscribeImageUpgrade,
    imageUpgradeBlocked,
    () => false,
  );
  const upgradeNotice = upgradeBlocked && (
    <div className="toast" role="alert">
      {tr("请关闭其他 CMComp 标签页或窗口，图片缓存将自动继续升级。")}
    </div>
  );
  const [{ preference, language }, updateLanguage] = useState(syncLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = "CMComp · " + tr("摊位地图");
  }, [language]);
  useEffect(() => {
    function refresh(e) {
      if (
        e.type === "languagechange" ||
        e.key === "cmcomp.lang" ||
        e.key === null
      )
        prepareLanguage().then(() => updateLanguage(syncLanguage()));
    }
    window.addEventListener("languagechange", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("languagechange", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const [initialFilters] = useState(() => {
    try {
      return shortcut === "menus" && !invite
        ? JSON.parse(localStorage[eventKey("cmcomp.menus.filters.1")] || "{}")
        : {};
    } catch {
      return {};
    }
  });
  const [team, setTeam] = useState(null),
    [token, session] = useState(getSession),
    [modal, show] = useState(
      recovery ? "恢复个人身份" : gasInvite ? "连接 Google 表格" : invite ? "加入队伍" : "",
    ),
    [page, go] = useState(
      invite
        ? 0
        : shortcut === "print"
          ? 7
          : shortcut === "shopping"
            ? 2
            : shortcut === "menus"
              ? 1
              : 0,
    ),
    [day, date] = useState(1),
    [selected, select] = useState(""),
    [query, search] = useState(initialFilters?.query || ""),
    [git, setGit] = useState(null),
    [viewGit, gitMode] = useState(false),
    [hallFilter, byHall] = useState(initialFilters?.hallFilter || ""),
    [reading, setReading] = useState(
      () => localStorage["cmcomp.reading"] === "on",
    ),
    [walkFilter, setWalkFilter] = useState(initialWalkFilter),
    [menuQuick, setQuick] = useState(initialFilters?.quick || ""),
    [menuColor, setColor] = useState(initialFilters?.color || 0),
    [receipt, setReceipt] = useState(null),
    printView = useRef(null),
    printDraft = useRef(null),
    [hideList, setHideList] = useState(
      () => localStorage["cmcomp.map.hideList"] === "1",
    ),
    [menuStars, filter] = useState(!!initialFilters?.stars),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [placing, place] = useState(false),
    [focus, focusBooth] = useState(null),
    [prefill, setPrefill] = useState(null),
    [edit, setEdit] = useState(null),
    [offline, setOffline] = useState(false),
    [savedRefreshFailed, setSavedRefreshFailed] = useState(false),
    [orderQuery, setOrderQuery] = useState(""),
    [remainingOnly, setRemainingOnly] = useState(false),
    [mine, personal] = useState(false),
    [notice, tell] = useState("");
  const [sessionRevision, refreshSession] = useState(0);
  const version = useRef(0),
    readingTeam = useRef(null),
    dialog = useRef(null);
  useEffect(() => {
    function switched(e) {
      if (
        e.key !== key &&
        e.key !== modeKey &&
        e.key !== eventKey("cmcomp.server")
      )
        return;
      version.current++;
      setTeam(null);
      gitMode(false);
      session(getSession());
      refreshSession(n => n+1);
      change(0);
      open("");
    }
    window.addEventListener("storage", switched);
    return () => window.removeEventListener("storage", switched);
  }, []);
  const isLocal = token === local && !viewGit;
  const gitStatus = useGitSync(
    git,
    setGit,
    token === local ? team : null,
    busy || modal === "发布我的表格" || modal === "GitHub 队伍",
  );
  const [chat, openChat] = useState(false);
  const [AgentChat, setAgentChat] = useState(null);
  useEffect(() => {
    if (!chat || AgentChat) return;
    let active = true;
    import("./AgentChat.jsx").then(
      (module) => {
        if (active) setAgentChat(() => module.AgentChat);
      },
      () => {
        if (!active) return;
        openChat(false);
        notify("助手加载失败，请刷新页面后重试", "error");
      },
    );
    return () => {
      active = false;
    };
  }, [chat, AgentChat]);
  const setMini = React.useCallback(
    (mini) => openChat(mini ? "mini" : true),
    [],
  );
  const [connected, online] = useState(navigator.onLine);
  const [extensionStatus, detected] = useState();
  const extension =
    extensionStatus === undefined ? null : !!extensionStatus?.enabled;
  useEffect(() => {
    let probe;
    function refresh() {
      online(navigator.onLine);
      if (nativeCatalog) return;
      probe?.abort();
      probe = new AbortController();
      const { signal } = probe;
      probeExtensionStatus(signal).then(
        (status) => {
          if (!signal.aborted) detected(status);
        },
        (error) => {
          if (!signal.aborted) detected({ probeError: error.message });
        },
      );
    }
    refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("cmcomp-extension", refresh);
    return () => {
      probe?.abort();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("cmcomp-extension", refresh);
    };
  }, []);
  const catalogAvailable =
    activeEvent() === "C109" &&
    connected &&
    (nativeCatalog || !!(extension && extensionStatus.directoryPages));
  const canBrowse = isLocal && catalogAvailable;
  function gitUpdated(next, message) {
    setGit(next);
    gitMode(true);
    change(6);
    open("");
    notify(message);
  }
  const sheets = git?.kind === "sheets";
  const backend = sheets ? "Google 表格" : "GitHub";
  function manageGit() {
    open(git ? "GitHub 队伍" : "连接 GitHub");
  }
  const sharingList = useTeamList({
    token,
    serverToken: localStorage[key],
    isLocal,
    team,
    git,
    setGit,
    viewGit,
    load,
    busy,
    event: activeEvent(),
  });
  const [sheetTask, setSheetTask] = useState(false);
  const sheetLock = useRef(false);
  const dialogVersion = useRef(0);
  const backdropStart = useRef(null);
  const edited = useRef(false);
  function outside(e) {
    if (e.currentTarget !== e.target) return false;
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  }
  function dismiss() {
    if (busy) return;
    if (form && edited.current && !confirm(tr("放弃尚未保存的修改？"))) return;
    open("");
  }
  const taskDialog = dialogVersion.current;
  const sameDialog = () => taskDialog === dialogVersion.current;
  const sessionRef = useRef(null);
  sessionRef.current = { client: git?.client, token };
  const sheetModal =
    modal === "连接 Google 表格" ||
    (sheets && ["GitHub 队伍", "发布我的表格"].includes(modal));
  const sheetBusy = sheetTask || sharingList.sheetWorking;
  async function runSheet(task) {
    if (sheetLock.current) return;
    sheetLock.current = true;
    setSheetTask(true);
    fail("");
    try {
      if (sharingList.sheets && modal !== "连接 Google 表格")
        await sharingList.sheets.exclusive(task);
      else await task();
    } catch (error) {
      if (sameDialog()) fail(error.message);
      else notify(error.message, "error");
    } finally {
      setSheetTask(false);
      sheetLock.current = false;
    }
  }
  function updatedSheet(next, message) {
    if (sessionRef.current.client !== next.client) return;
    if (sharingList.sheets)
      sharingList.sheets.adopt(next, modal === "GitHub 队伍");
    else setGit(next);
    if (sameDialog()) {
      gitMode(true);
      change(6);
      open("");
    }
    notify(message);
  }
  const linkedTeam = sharingList.target;
  const linkStatus = git?.client.offline
    ? "离线只读"
    : !connected || sharingList.status?.startsWith("离线")
      ? "离线"
      : sharingList.status
        ? "同步异常"
        : sheetBusy
          ? "后台同步中"
          : "已链接";
  const linkTitle =
    linkedTeam &&
    [
      tr(linkStatus),
      git ? tr(backend) : tr("队伍服务器"),
      git?.repo || linkedTeam.name,
    ].join(" · ");
  const badge = linkedTeam && (
    <span className="team-link-badge" data-live={linkStatus === "已链接"}>
      {tr(linkStatus)}
    </span>
  );
  const mode = isLocal ? "personal" : "team";
  useEffect(() => {
    logDetail("page.change", { page, day, mode });
  }, [page, day, mode]);

  async function api(path, method = "GET", data) {
    const started = performance.now();
    const [name, id] = path.split("/");
    const resource = ["team", "items", "booths"].includes(name) ? name : "other";
    const context = { page, day, mode, method, resource, ref: data?.boothId || id };
    try {
      const result = await sharingList.api(path, method, data);
      logDetail(method === "GET" ? "workspace.load" : "workspace.write", {
        ...context, success: true, durationMs: Math.round(performance.now() - started),
        count: result?.items?.length ?? data?.rows?.length,
      });
      if (resource === "items" && method !== "GET")
        logDetail("purchase.save", {
          ...context, purchased: data?.purchased, quantity: data?.quantity,
          count: data?.rows?.length, success: true,
        });
      if (resource === "booths" && data?.progress)
        logDetail("purchase.progress", { ...context, status: data.progress, success: true });
      return result;
    } catch (error) {
      logDetail("workspace.error", {
        ...context, code: error?.status, success: false,
        durationMs: Math.round(performance.now() - started),
      });
      throw error;
    }
  }
  const canBuy = !viewGit || !git?.client.offline;
  const [cutRevision, refreshCuts] = useState(0);
  const viewport = React.useCallback(
    ({ day, codes, signal, force, retry, upgrades }) => {
      if (!connected) return { status: "offline" };
      if (!nativeCatalog && !extension) return { status: "unavailable" };
      const read = upgrades ? upgradeMapCuts : fetchMapCuts;
      return read({
        upgrades,
        day,
        spaces: codes,
        requirePair: true,
        signal,
        force,
        retry,
        onBatch: async () => {
          // A pan can abort the next request while this IDB commit finishes.
          // Refresh the current view so it never keeps a revoked image URL.
          if (currentPersonal.current) await currentPersonal.current();
          else refreshCuts((v) => v + 1);
        },
      });
    },
    [connected, extension],
  );
  const [{ cuts, profileFor, personalState }, keepCuts] = useState({ cuts: new Map() });
  const personalRows = personalState?.booths;
  // Loading new cuts must not cancel and restart a pending profile request.
  const profiles = useRef(null);
  profiles.current = isLocal ? null : profileFor;
  const base = viewGit ? git.team : team || loadingTeam;
  useEffect(() => {
    if (isLocal || !c109(base.event)) {
      // Do not replay a stale personal favorite revision on the next switch.
      keepCuts((prev) => prev.personalState ? { cuts: new Map() } : prev);
      return;
    }
    let gone = false;
    personalApi("team", "GET", {}, "C109")
      .then((state) => {
        if (!gone) keepCuts({
          personalState: state,
          cuts: indexCuts(state.booths),
          profileFor: personalProfiles(state.booths),
        });
      })
      .catch(() => {
        if (!gone) keepCuts({ cuts: new Map() });
      });
    return () => {
      gone = true;
    };
  }, [isLocal, base.id, base.event, cutRevision]);
  const workspace = React.useMemo(
    () =>
      !isLocal && c109(base.event) && cuts.size
        ? {
            ...base,
            booths: base.booths.map((v) => attachCuts(v, cuts)),
          }
        : base,
    [isLocal, base, cuts],
  );
  const currentPersonal = useRef(null);
  currentPersonal.current = isLocal ? load : null;

  // A map favorite always belongs to the local Circle account, even when
  // the selected desk has a separate team ID and shared orders.
  const personalRefresh = useRef(null);
  personalRefresh.current = isLocal ? load : () => refreshCuts((n) => n + 1);
  const privateList = usePersonalSync(personalRefresh);
  const personalMap =
    !isLocal && page === 0 && activeEvent() === "C109" && c109(workspace.event);
  useEffect(() => {
    if (!personalMap) return;
    const resume = () => {
      if (!document.hidden) refreshCuts((n) => n + 1);
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [personalMap]);
  const syncFavorites = canBrowse || (personalMap && catalogAvailable);
  const favorites = useFavoriteSync({
    booths: isLocal ? workspace.booths : personalMap ? personalRows || [] : [],
    event: activeEvent(),
    enabled: syncFavorites,
    local: isLocal || personalMap,
    refresh: personalRefresh,
  });
  const [companyFloor, setCompanyFloor] = useState(false);
  const companyEvent = c109(workspace.event) && activeEvent() === "C109";
  const localCompanies = isLocal && companyEvent;
  const companyFeed = useCompanies(
    companyEvent,
    catalogAvailable,
    (page === 5 || (page === 0 && companyFloor)) && modal !== "Circle.ms",
    isLocal ? workspace.booths : personalRows || [],
    currentPersonal,
  );
  // A cut patch replaces just the affected workspace rows. Reuse the
  // remaining snapshots until one of their external inputs changes.
  const displayRows = React.useMemo(
    () => new WeakMap(),
    [workspace.event, canBrowse, companyEvent, favorites.errors, companyFeed.frame],
  );
  const t = React.useMemo(() => {
    function decorate(b) {
      const row = c109(workspace.event) ? withCompanyArt(b) : b;
      const result = snapshot(companyEvent ? displayCompany(row) : row);
      result.syncError = favorites.errorFor(b);
      result.syncing = canBrowse && !!b.favoritePending && !result.syncError;
      return result;
    }
    return {
      ...workspace,
      booths: workspace.booths.map((b) => {
        if (!displayRows.has(b)) displayRows.set(b, mapBoothFields(b, decorate));
        return displayRows.get(b);
      }),
    };
  }, [workspace, displayRows]);
  const [options, configureAgent] = useState(settings);
  const [prefs, setPrefs] = useState(loadCirclePreferences);
  const [prefsUnsaved, setPrefsUnsaved] = useState(false);
  const [criteria, criteriaChange] = useState({});
  const [bridgeStatus, setStatus] = useState("未开启");
  const settingsReturn = useSettingsReturn(page, go);
  const invoke = useRef();
  const updates = useRelease();
  const [settingsTab, setSettingsTab] = useState("model");
  const [settingsDay, setSettingsDay] = useState(day);
  const mapDay = page === 4 ? settingsDay : day;
  function changePrefs(next) {
    setPrefs(next);
    setPrefsUnsaved(!saveCirclePreferences(next));
  }
  function changeView(key, value, apply) {
    try {
      localStorage[key] = value;
      apply();
    } catch {
      notify("显示设置未保存，请检查本机存储空间后重试。", "error");
    }
  }
  function changeReading(next) {
    changeView("cmcomp.reading", next ? "on" : "off", () => setReading(next));
  }
  function changeHideList(next) {
    changeView("cmcomp.map.hideList", next ? "1" : "0", () => setHideList(next));
  }
  function settingsPage() {
    if (page !== 4) setSettingsDay(day);
    setSettingsTab(
      sessionStorage["cmcomp.googleSetup"] === "1" ? "connections" : "model",
    );
    settingsReturn.rememberPage();
    open("");
    go(4);
    window.scrollTo(0, 0);
  }
  function storeOptions(value) {
    const next = { ...value, enabled: !!(value.enabled && value.bridgeKey) };
    saveSettings(next);
    configureAgent(next);
    notify("已保存本地设置");
  }
  function scan(booths, signal, mode, progress, request = agentRequest) {
    return scanMenusAI(
      booths,
      t.event,
      options,
      signal,
      request,
      scanSocial,
      mode,
      progress,
    );
  }
  const companies = React.useMemo(
    () => (localCompanies ? missingCompanies(t.booths) : []),
    [t, localCompanies],
  );
  const agentWorkspace = React.useMemo(
    () => companies.length ? { ...t, booths: [...t.booths, ...companies] } : t,
    [t, companies],
  );
  const ctx = {
    t: agentWorkspace,
    preferences: prefs,
    showOnMap,
    api: writeWorkspace,
    load,
    isLocal,
    viewGit,
    scan,
    menuWorkers: globalThis.cmcompNativeLinks ? 3 : 1,
    capabilities: {
      catalog: canBrowse,
      webSearch: connected && supportsWebSearch(options),
      scan: connected,
      menuAgent: !!globalThis.cmcompNativeLinks,
      starredCuts: isLocal && options.starredCuts === true,
    },
    modelSettings: () => options,
    profileForChat: canBrowse && c109(t.event) ? (row,signal)=>discoveryProfile(row, agentRequest,signal) : undefined,
    searchOfficial: (query, selectedDay, signal) =>
      feed.searchForChat(query, selectedDay, signal),
    writable: options.writable,
  };
  const currentBridge = useRef();
  currentBridge.current = team ? ctx : null;
  invoke.current = async (name, args, signal) => {
    if (!team) throw Error("当前清单仍在加载");
    if (modal && name === "locate_circle")
      throw Error("请先关闭当前弹窗再定位");
    const result = await dispatchInWorkspace(name, args, () => currentBridge.current, signal);
    if (result?.ok || result?.updated) notify("MCP 已更新当前清单");
    return result;
  };
  useEffect(() => {
    if (!desktop || !options.enabled || !options.bridgeKey) {
      setStatus("未开启");
      return;
    }
    setStatus("正在连接…");
    return connectBridge(
      options.bridgeKey,
      (...args) => invoke.current(...args),
      (_, msg) => setStatus(msg),
    );
  }, [options.enabled, options.bridgeKey]);

  const [typedQuery, setTypedQuery] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [detailOrder, setDetailOrder] = useState(null);
  const directoryDetail = page === 3 && modal === "摊位详情" && !!detailOrder;
  useEffect(() => {
    if (!directoryDetail && detailOrder) setDetailOrder(null);
  }, [directoryDetail, detailOrder]);
  // An explicit local search must stay local even if connectivity returns.
  // Keep Circle.ms available to unrelated features (e.g. favorite sync).
  const [localOnly, setLocalOnly] = useState(false);
  const onlineDirectory = canBrowse && !localOnly;
  const feed = useFeed(
    onlineDirectory && page === 3 && (!modal || directoryDetail) && !!team,
    t.booths,
    showSavedCuts,
    options,
    () => criteriaChange({}),
  );
  // Only the local list applies personal filters and sorting.
  const directoryFilter = onlineDirectory ? emptyDirectoryFilter : criteria;
  // Browser grants end when the tab closes. Keep a saved directory usable
  // before reconnecting, while explicit local filters still search all records.
  const hasCachedOrder =
    isLocal &&
    page === 3 &&
    activeEvent() === "C109" &&
    (feed.rows.length > 0 || feed.hasMoreCached()) &&
    !Object.keys(feed.filters).length;
  const cachedDirectory =
    !canBrowse &&
    !localOnly &&
    hasCachedOrder &&
    (criteria.day || 0) === feed.day &&
    (criteria.query || "").trim() === feed.applied &&
    Object.entries(criteria).every(
      ([key, value]) => !value || key === "day" || key === "query",
    );
  const localDirectory =
    page === 3 && !onlineDirectory && !cachedDirectory &&
    (localOnly || nativeCatalog || extension !== null || !connected);
  const expandLocal =
    localDirectory &&
    connected &&
    !localOnly &&
    typedQuery === criteria.query &&
    canExpand(options, typedQuery);
  const currentExpansion =
    expandLocal &&
    expanded?.query === typedQuery &&
    expanded.options === options
      ? expanded
      : null;
  useEffect(() => {
    if (!expandLocal || currentExpansion) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const result = await findWords(options, typedQuery, ctrl.signal);
      if (!ctrl.signal.aborted)
        setExpanded({ query: typedQuery, options, ...result });
    }, 600);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [expandLocal, typedQuery, options, currentExpansion]);
  const aliases = currentExpansion?.words ?? emptyAliases;
  const expansionStatus = expandLocal
    ? (currentExpansion?.status ?? "正在扩展搜索词…")
    : "";
  const localCircles = React.useMemo(() => {
    if (!localDirectory) return [];
    return localDirectoryRows(t.booths, t.items, criteria, prefs, aliases);
  }, [localDirectory, t.booths, t.items, criteria, prefs, aliases]);
  const circles = onlineDirectory || cachedDirectory ? feed.rows : localCircles;
  function switchDirectory(local) {
    if (local ? localOnly : onlineDirectory || cachedDirectory) return;
    setLocalOnly(local);
    // An explicit all-days filter bypasses restoration of a previous
    // official query that could otherwise hide newly cached circles.
    criteriaChange(local ? { day: 0 } : { day: feed.day, query: feed.applied });
  }
  const [officialEdit, setOfficialEdit] = useState(null);
  function favorite(v) {
    if (busy) return;
    if (isLocal) {
      select(v.id);
      setOfficialEdit(linked(v) ? v : null);
      open(linked(v) ? "修改 Circle 收藏" : "标记本地社团");
    } else star(v);
  }
  function mapFavorite(v) {
    if (isLocal) return favorite(v);
    const localRow = profileFor?.(v);
    if (busy || !localRow) return;
    select(v.id);
    setOfficialEdit(localRow);
    open("修改 Circle 收藏");
  }
  function directoryOpen(v) {
    date(v.day);
    active(v.id);
  }
  function directoryBuy(v) {
    date(v.day);
    addItem(v.id);
  }
  function switchTo(next) {
    setLocalOnly(false);
    criteriaChange({});
    gitMode(false);
    version.current++;
    localStorage[modeKey] = next === local ? "personal" : "team";
    if (next !== token) setTeam(null);
    if (next !== local) setGit(null);
    session(next);
    setOffline(false);
    change(0);
    open("");
  }
  function imported(msg) {
    switchTo(local);
    if (isLocal) void load();
    notify(msg);
  }
  useEffect(() => {
    function receive(e) {
      try {
        setReceipt(readFavorites(e.detail));
        open("Circle.ms");
      } catch (err) {
        open("Circle.ms");
        fail(err.message);
      }
    }
    window.addEventListener("cmcomp:csv", receive);
    return () => window.removeEventListener("cmcomp:csv", receive);
  }, []);
  function showTeam() {
    if (!isLocal) return change(6);
    if (git && sharingList.target) return gitUpdated(git, "已打开队伍列表");
    if (localStorage[key] && sharingList.target) {
      switchTo(localStorage[key]);
      go(6);
      return;
    }
    open("组队服务");
  }
  const companyOrigin = useRef(0);
  function toggleCompanies() {
    if (page === 5) return change(companyOrigin.current);
    companyOrigin.current = page;
    if (page === 3) date((onlineDirectory ? feed.day : criteria.day) || day);
    change(5);
  }
  function navTo(n) {
    if (n === 3 && page === 3) return;
    if (n === 6) return showTeam();
    if (!isLocal && (n === 3 || n === 1)) switchTo(local);
    change(n);
  }
  const canShare = isLocal && linkedTeam && !git?.client.offline;
  function teamButton(v) {
    if (!canShare) return null;
    const joined = sharingList.shared(v);
    const linked = sharingList.sharedBooths.get(v.id);
    return (
      <>
        {linked && (
          <small className="shared-progress">
            {tr("队伍进度")} <Progress b={linked} compact />
          </small>
        )}
        <button
          type="button"
          className="share-toggle"
          disabled={busy}
          aria-pressed={joined}
          onClick={() =>
            run(async () => notify(await sharingList.setShared(v, !joined)))
          }
        >
          <Users size={15} />
          {joined ? "移出队伍列表" : "加入队伍列表"}
        </button>
      </>
    );
  }
  function browse(v) {
    if (!isLocal) switchTo(local);
    if (canBrowse) return searchOfficial(v.name, v.day);
    feed.setKeyword(v.name);
    criteriaChange({ query: v.name, day: v.day });
    open("");
    change(3);
  }
  function searchOfficial(keyword, selectedDay = 0) {
    setLocalOnly(false);
    if (canBrowse) criteriaChange({});
    else criteriaChange({ query: keyword, day: selectedDay });
    open("");
    change(3);
    feed.setKeyword(keyword);
    if (
      canBrowse &&
      !(
        !Object.keys(feed.filters).length &&
        feed.applied === keyword &&
        feed.day === selectedDay &&
        feed.rows.length
      )
    )
      feed.run("search", keyword, selectedDay, 0, undefined, {});
  }
  // Browsing the local catalog never publishes a booth or personal notes.
  // Only an explicit order creates the matching shared entry.
  async function materialize(v) {
    const virtual = v.mapOnly ? extra.includes(v) : companies.includes(v);
    if (isLocal || !virtual) return v;
    const fields = shareFields(v);
    const { name, day, space, hall, circleUrl } = fields;
    const created = await api("booths", "POST", {
      ...(v.mapOnly && !v.corporate ? { name, day, space, hall, circleUrl } : fields),
      marked: false,
    });
    if (v.mapOnly && (!created?.id || boothKey(created) !== boothKey(v) ||
        created.name?.trim() !== name.trim())) {
      if (!viewGit) await load("saved");
      throw Error("同一摊位的资料不一致");
    }
    if (!v.mapOnly) select(created.id);
    return created;
  }
  async function writeWorkspace(path, method = "GET", data) {
    if (!isLocal && method !== "GET") {
      // Assistant and MCP requests can target a different day than the map.
      const virtual = companies.find(
        (v) => v.id === data?.boothId || path === "booths/" + v.id,
      );
      if (virtual) {
        const created = await materialize(virtual);
        if (data?.boothId === virtual.id)
          data = { ...data, boothId: created.id };
        else path = "booths/" + created.id;
      }
    }
    return api(path, method, data);
  }
  const todays = React.useMemo(
    () => t.booths.filter((b) => b.day === day),
    [t, day],
  );
  const { extra, aliasesByBooth } = React.useMemo(
    () => {
      if (isLocal) return { extra: companies.filter((v) => v.day === day) };
      if (!companyEvent || (page !== 0 && page !== 5)) return { extra: [] };
      const personalCompanies = (personalRows || []).filter((b) => b.day === day && b.corporate);
      const localById = new Map(personalCompanies.map((b) => [b.id, b]));
      const exhibitors = missingCompanies(todays, day).map((v) => {
        const local = localById.get(v.id);
        return { ...v, marked: !!local?.marked, color: local?.color || 0, mapOnly: true };
      });
      if (page === 5 || !personalRows) return { extra: exhibitors };
      const aliasesByBooth = new Map();
      const orders = new Set(personalState.items.map((i) => i.boothId));
      const neighbors = mapNeighbors(personalRows, todays.concat(exhibitors), day, orders, aliasesByBooth);
      return { extra: exhibitors.concat(neighbors), aliasesByBooth };
    },
    [companies, day, companyEvent, page, isLocal, personalState, todays],
  );
  const entries = React.useMemo(() => {
    const entries = new Map();
    for (const item of t.items) {
      if (!entries.has(item.boothId)) entries.set(item.boothId, []);
      entries.get(item.boothId).push(item);
    }
    return entries;
  }, [t.items]);
  const mapEntries = React.useMemo(
    () => personalMap
      ? overlayOrders(entries, t, todays.concat(extra), personalState, day)
      : entries,
    [entries, t, todays, extra, personalState, day, personalMap],
  );
  function seenOn(date) {
    return loadMenuSeen("cmcomp.reader." + t.id + ":" + date + "." + date);
  }
  const seen = React.useMemo(() => seenOn(day), [page, day, t.id]);
  const enrichBooth = (booth, orders = entries) => mapBoothFields(booth, (v) => ({
    ...v,
    remaining: (orders.get(v.id) || []).reduce(
      (n, i) => n + i.quantity - purchasedQuantity(i, v),
      0,
    ),
    hasItems: orders.has(v.id),
    quantity: (orders.get(v.id) || []).reduce((n, i) => n + i.quantity, 0),
    team: !v.mapOnly && (!isLocal || sharingList.shared(v)),
    seen: hasSeenMenu(seen, v),
  }));
  const printDays = React.useMemo(
    () =>
      page !== 7
        ? null
        : Object.fromEntries(
            dayNumbers(t.event).map((n) => {
              const viewed = seenOn(n);
              const booths = [...t.booths, ...companies]
                .filter((v) => v.day === n)
                .map((v) => ({ ...enrichBooth(v), seen: hasSeenMenu(viewed, v) }));
              return [
                n,
                { booths, rows: purchaseRows(t, n), imageUrl: t.maps?.[n] },
              ];
            }),
          ),
    [page, t, companies, entries, isLocal, sharingList.sharedBooths],
  );
  const mapLayers = useMapLayers(undefined, !isLocal);
  const todo = page === 0 && !!mapLayers.value.layers.todo;
  const [mapFiltersOpen, setMapFiltersOpen] = useState(true);
  const [menuFiltersOpen, setMenuFiltersOpen] = useState(true);
  const filtersOpen = page === 0 ? mapFiltersOpen : menuFiltersOpen;
  const mapQuick = walkFilter.group === "pending" ? "todo" : walkFilter.group;
  const quick = page === 0 ? mapQuick : menuQuick;
  const stars = page === 0 ? walkFilter.starred : menuStars;
  const color = page === 0 ? walkFilter.colors : menuColor;
  const mapCatalog = React.useMemo(
    () => {
      if (page !== 0) return [];
      return todays.concat(extra).map((booth) => {
        const row = enrichBooth(booth, mapEntries);
        const aliases = aliasesByBooth?.get(row.id);
        if (aliases) row.routeAliases = aliases.map((id) => "b:local-map:" + id);
        if (!personalMap || row.mapOnly) return row;
        const localRow = profileFor?.(row);
        return localRow ? {
          ...row,
          teamMarked: !!row.marked,
          marked: row.marked || localRow.marked,
          color: localRow.color || row.color,
          circleNote: localRow.circleNote || row.circleNote,
        } : row;
      });
    },
    [page, todays, extra, aliasesByBooth, mapEntries, isLocal, sharingList.sharedBooths, seen, personalMap, profileFor],
  );
  const purchases = React.useMemo(
    () => mapPurchaseRows(mapCatalog, mapEntries, isLocal ? null : t.members, tr("个人版")),
    [mapCatalog, mapEntries, isLocal, t.members, language],
  );
  const hallCounts = React.useMemo(() => {
    if (page === 3) return [];
    const counts = new Map();
    for (const { hall } of page === 0 ? mapCatalog : todays)
      counts.set(hall, (counts.get(hall) || 0) + 1);
    return [...counts].sort(([a], [b]) => halls.indexOf(a) - halls.indexOf(b));
  }, [page, mapCatalog, todays]);
  const walkActive = page === 0 && hasWalkFilter(walkFilter);
  const hasListFilters = !!(query || hallFilter ||
    (page === 0 ? walkActive || todo : stars || quick || color));
  const mapCriteria = React.useMemo(
    () => todo || ["requests", "pending", "complete"].includes(walkFilter.group)
      ? { walkFilter, query, hallFilter, todo }
      : null,
    [walkFilter, query, hallFilter, todo],
  );
  const { list, mapRows, listTotal, library } = React.useMemo(() => {
    if (page === 3) return { library: todays };
    const matches = boothMatcher(query);
    if (page === 0) {
      const mapRows = filterWalkBooths(mapCatalog, walkFilter).filter(
        (b) => (!hallFilter || b.hall === hallFilter) && matches(b),
      );
      // The route retains its explicit stops even in the pending-only preset.
      const visible = todo ? mapRows.filter(isPending) : mapRows;
      const includeExtra = !isLocal || !!query || walkActive || !!hallFilter || todo;
      const saved = includeExtra || !extra.length
        ? visible
        : visible.slice(0, todays.length);
      return {
        list: saved,
        mapRows,
        listTotal: includeExtra ? mapCatalog.length : todays.length,
        library: todays,
      };
    }
    const include = (b) =>
      (!hallFilter || b.hall === hallFilter) &&
      (!quick ||
        (quick === "note"
          ? b.note || b.circleNote
          : quick === "menu"
            ? b.imageUrl || b.menuUrl
            : entries
                .get(b.id)
                ?.some(
                  (item) => purchasedQuantity(item, b) < item.quantity,
                ))) &&
      (!color || b.color === color) &&
      (!stars || b.marked) &&
      matches(b);
    const library = page === 1 && isLocal
      ? todays.filter((v) => inLibrary(v, entries.has(v.id)))
      : todays;
    return { list: library.filter(include), listTotal: library.length, library };
  }, [
    mapCatalog,
    walkFilter,
    walkActive,
    todo,
    todays,
    extra,
    page,
    isLocal,
    entries,
    query,
    hallFilter,
    quick,
    color,
    stars,
  ]);
  const sidebarCuts = React.useMemo(() => {
    if (page !== 0 || !personalMap) return mapCatalog;
    // A team row can carry just a public link or a personal placement.
    // Resolve it for the reader without changing the shared record.
    return mapCatalog.map((row) => {
      if (row.webId || row.corporate) return row;
      const webId = officialId(row) || profileFor?.(row)?.webId;
      return webId ? mapBoothFields(row, (b) => ({ ...b, webId })) : row;
    });
  }, [page, personalMap, mapCatalog, profileFor]);
  function publishCuts(saved) {
    if (currentPersonal.current) return showSavedCuts(saved);
    refreshCuts((n) => n + 1);
  }
  // A placement search uses the same native work view as a cut repair.
  // Never let background artwork supersede an explicit lookup.
  const placementSearch = page === 3 && !!feed.placement;
  useVisibleCuts(
    (!modal || modal === "摊位详情") &&
      ((page === 0 && syncFavorites && !hideList) ||
        (page === 1 && canBrowse && !reading) ||
        (page === 3 && onlineDirectory &&
          !(placementSearch && (feed.busy || feed.waiting)))),
    page === 0 ? sidebarCuts : t.booths,
    publishCuts,
    page,
    placementSearch,
    list,
  );
  useFavoriteCuts(
    syncFavorites && (page === 0 || (page === 1 && !reading)),
    isLocal ? workspace : personalState,
    day,
    publishCuts,
    !!modal || busy,
  );
  const batch = useGallerySelection({
    scope:
      page === 1 && canShare
        ? JSON.stringify([
            t.id, t.event, day, linkedTeam.id, linkedTeam.me.id, git?.client.teamId,
          ])
        : null,
    booths: library,
    sharing: sharingList,
    busy,
    submit: (rows, remove, done) =>
      run(async () => {
        notify(await sharingList.shareMany(rows, remove));
        done();
      }),
  });
  const socialLookup = useSocialLookup();
  const canInspect = catalogAvailable && c109(t.event);
  const socialCard = React.useCallback(
    (booth) => isLocal || !c109(t.event)
      ? booth
      : withPersonalLinks(booth, profileFor?.(booth)),
    [isLocal, t.event, profileFor],
  );
  const [updating, setUpdating] = useState(null);
  const [socialFailure, setSocialFailure] = useState(null);
  const [socialRefresh, setSocialRefresh] = useState(0);
  const lastRefresh = useRef(0);
  const [cutFailure, setCutFailure] = useState(null);
  const [cutRetry, retryDetailCut] = useState(0);
  const detailDeskRead = useRef(null);
  useEffect(() => {
    detailDeskRead.current = null;
    setCutFailure(null);
  }, [modal, selected, t.id]);
  const readSocial = React.useCallback(async (booth, signal, force) => {
    const request = timedSocialRequest(agentRequest, socialLookup.seconds);
    const failed = (stage) => {
      if (!signal.aborted) setSocialFailure({ id: booth.id, stage });
    };
    const start = () => {
      setSocialFailure(null);
      setUpdating({ id: booth.id, signal });
    };
    const refresh = () => currentPersonal.current
      ? currentPersonal.current()
      : refreshCuts((n) => n + 1);
    try {
      let target = { booth };
      const repairing = isLocal && !booth.webId;
      if (!isLocal || repairing) {
        start();
        target = await resolveBoothProfile({
          booth, signal, request, refresh, profileFor: profiles.current,
          bindLocal: repairing,
          onDeskRead: () => { detailDeskRead.current = booth.id; },
        });
        if (!target) return failed();
      }
      const changed = await fetchBoothSocial({
        ...target,
        signal,
        force,
        onUnavailable: failed,
        request,
        enrich: crossSocial,
        onDirect: repairing ? undefined : refresh,
        onStart: start,
      });
      if (changed || repairing) await refresh();
    } catch (error) {
      failed(error?.name === "TimeoutError" ? "timeout" : undefined);
    } finally {
      setUpdating((current) => current?.signal === signal ? null : current);
    }
  }, [isLocal, socialLookup.seconds]);
  const socialRead = useRef(null);
  const inspectSocial = React.useCallback(
    async (booth, owner, force = false) => {
      if (owner.aborted) return;
      const key = JSON.stringify([
        isLocal, t.id, booth.id, booth.webId, booth.day, booth.space,
        booth.webId ? null : booth.name, booth.webId ? null : booth.circleUrl,
      ]);
      let read = socialRead.current;
      if (read?.key !== key || read.controller.signal.aborted) {
        read?.controller.abort();
        const controller = new AbortController();
        read = { key, controller, task: readSocial(booth, controller.signal, force) };
        socialRead.current = read;
      }
      // Map preview and sheet are mutually exclusive. When React hands the
      // same booth from one to the other, its cleanup runs before setup.
      read.owner = owner;
      const release = () =>
        queueMicrotask(() => {
          if (read.owner === owner) read.controller.abort();
        });
      owner.addEventListener("abort", release, { once: true });
      try {
        await read.task;
      } finally {
        owner.removeEventListener("abort", release);
        if (socialRead.current === read) socialRead.current = null;
      }
    },
    [readSocial, isLocal, t.id],
  );
  function showOnMap(v, keepFilters = false) {
    if (v.corporate && !locate(v)) return directoryOpen(v);
    tell("");
    date(v.day);
    go(0);
    // A list search locates one booth. Restore its neighbors for walking
    // while keeping deliberate filters such as pending items and colors.
    if (keepFilters) search("");
    else reset();
    select(v.id || "");
    focusBooth({ ...v });
    open("");
    requestAnimationFrame(() =>
      document
        .querySelector(".layout .canvas")
        ?.scrollIntoView({ block: "center" }),
    );
  }
  const b = React.useMemo(
    () => t.booths.find((v) => v.id === selected) ||
      extra.find((v) => v.id === selected),
    [t.booths, extra, selected],
  );
  usePreviewCut(modal === "摊位详情" ? b : null);
  // Keep Art mounted with its existing URL until the replacement has
  // decoded and committed. Depend on identity, never on thumbnail URLs.
  const detailProfile = isLocal ? b : b && profileFor?.(b);
  const detailId = detailProfile?.webId;
  const waitForIdentity = !detailId && socialLookup.auto && socialFailure?.id !== b?.id;
  const refreshDetail = canInspect && modal === "摊位详情" && b && !b.corporate &&
    !(isLocal && page === 3 && localOnly);
  useEffect(() => {
    if (!refreshDetail || detailDeskRead.current === b.id) return;
    const desk = resolveSpace(b.space, b.day);
    if (!desk || desk.corporate) return;
    // With automatic lookup enabled, the profile reader resolves the ID
    // first. Sharing its work avoids racing two native placement searches.
    if (waitForIdentity) return;
    const controller = new AbortController();
    const start = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", start);
      setCutFailure(null);
      const failed = () => {
        if (!controller.signal.aborted) setCutFailure(b.id);
      };
      upgradeMapCuts({
        day: b.day,
        upgrades: [{
          code: desk.code, space: b.space, name: b.name,
          webId: detailId && String(detailId),
        }],
        detail: { booth: b, isLocal },
        signal: controller.signal,
        onBatch: (saved) => {
          if (!controller.signal.aborted) detailDeskRead.current = b.id;
          if (currentPersonal.current) return showSavedCuts(saved);
          refreshCuts((n) => n + 1);
        },
      }).then(ok => { if (!ok) failed(); }, failed);
    };
    if (document.hidden) document.addEventListener("visibilitychange", start);
    else start();
    return () => {
      document.removeEventListener("visibilitychange", start);
      controller.abort();
    };
  }, [refreshDetail, t.id, isLocal, b?.id, b?.space, b?.day, detailId, waitForIdentity, cutRetry]);
  useEffect(() => {
    if (!canInspect || modal !== "摊位详情" || !b || b.corporate) return;
    const ctrl = new AbortController();
    const start = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", start);
      const force = lastRefresh.current !== socialRefresh;
      lastRefresh.current = socialRefresh;
      if (force || socialLookup.auto) inspectSocial(b, ctrl.signal, force);
    };
    if (document.hidden) document.addEventListener("visibilitychange", start);
    else start();
    return () => {
      document.removeEventListener("visibilitychange", start);
      ctrl.abort();
    };
  }, [
    canInspect, isLocal, modal, b?.webId ? null : b?.name, b?.webId ? null : b?.circleUrl,
    b?.id, b?.webId, b?.space, b?.day, b?.corporate, inspectSocial, socialRefresh, socialLookup.auto,
  ]);
  const groups = React.useMemo(
    () =>
      page !== 2
        ? []
        : todays.flatMap((booth) => {
            const rows = (entries.get(booth.id) || []).filter(
              (i) => !mine || i.requesterId === t.me.id,
            );
            return rows.length
              ? [
                  {
                    booth,
                    rows,
                    phase: orderProgress(booth, rows),
                    total: rows.reduce((n, i) => n + i.quantity * i.price, 0),
                  },
                ]
              : [];
          }),
    [page, todays, entries, mine, t.me.id],
  );
  function clearOrdersFilter() {
    setOrderQuery("");
    setRemainingOnly(false);
  }
  useEffect(clearOrdersFilter, [day, t.id, t.me.id]);
  const { term, shownOrders } = useOrderView(
    page,
    groups,
    orderQuery,
    remainingOnly,
  );
  const paid = groups.filter((g) => g.phase === "bought");
  const totalPrice = (rows) => yen(rows.reduce((n, g) => n + g.total, 0));
  function progressControl(booth, phase = orderProgress(booth, entries.get(booth.id))) {
    return (
      <Progress
        key={booth.id}
        b={booth}
        orderPhase={phase}
        busy={busy}
        onChange={
          !sharingList.canProgress
            ? undefined
            : (v, patch) => mutate("booths/" + v.id, "PATCH", patch, modal)
        }
      />
    );
  }
  function boothNote(v) {
    return viewGit ? (
      v.note && <p className="memo">{v.note}</p>
    ) : (
      <InlineNote
        key={"note-" + v.id}
        b={v}
        save={async (note) => {
          await writeWorkspace("booths/" + v.id, "PATCH", { note });
          await load("saved");
        }}
      />
    );
  }
  function fieldActions(v) {
    const rows = mapEntries.get(v.id);
    if (!v.mapOnly && !v.corporate && !rows && !todays.some((row) => row.id === v.id)) return null;
    if (!rows && (isLocal || v.mapOnly) && !canBuy) return null;
    return (
      <div className={rows || (!isLocal && !v.mapOnly) ? "field-order" : "field-empty"}>
        {!isLocal && !v.mapOnly && (
          <>
            {rows?.some((item) => item[personalOrder]) && <small>{tr("队伍进度")}</small>}
            {progressControl(v)}
          </>
        )}
        <MapItems
          booth={v}
          rows={rows}
          purchase={purchase}
          onAdd={canBuy ? addItem : null}
          busy={busy}
        />
        {v.mapOnly ? v.note && <small>{v.note}</small> : (rows || v.note) && boothNote(v)}
      </div>
    );
  }
  function restoreIdentity(text) {
    recovery = text;
    open("恢复个人身份");
  }
  const pendingRecovery = useRef("");
  useEffect(() => {
    function onHashChange() {
      const link = takeRecoveryLink();
      if (link) pendingRecovery.current = link;
      if (pendingRecovery.current && !busy && !modal && !viewGit) {
        restoreIdentity(pendingRecovery.current);
        pendingRecovery.current = "";
      }
    }
    if (pendingRecovery.current) onHashChange();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [modal, busy, viewGit]);
  function open(m) {
    if (modal === "恢复个人身份" && m !== modal) recovery = "";
    if (modal === "连接 Google 表格" && m !== modal) gasInvite = "";
    dialogVersion.current++;
    edited.current = false;
    backdropStart.current = null;
    if (sheets && modal === "发布我的表格" && git.personal && m !== modal) {
      setGit((current) =>
        current?.client === git.client && current.personal
          ? { ...current, personal: null }
          : current,
      );
    }
    if (m !== "添加摊位") setPrefill(null);
    if (m !== "Circle.ms") setReceipt(null);
    fail("");
    show(m);
  }
  function need(m) {
    open(team ? m : "创建队伍");
  }
  function changeHall(hall) {
    focusBooth(null);
    byHall(hall);
  }
  function toggleQuick(key) {
    if (page !== 0) return setQuick(quick === key ? "" : key);
    const group = key === "todo" ? "pending" : key;
    setWalkFilter({ ...walkFilter, group: quick === key ? "all" : group });
  }
  function toggleColor(index) {
    if (page !== 0) return setColor(index === color ? 0 : index);
    setWalkFilter(
      index ? toggleMarkColor(walkFilter, index) : { ...walkFilter, colors: [] },
    );
  }
  function clearListFilters() {
    if (todo) mapLayers.patchLayers({ todo: false });
    clearSearch();
  }
  function clearSearch() {
    setWalkFilter(initialWalkFilter);
    search("");
    filter(false);
    setColor(0);
    byHall("");
    setQuick("");
  }
  function reset() {
    clearSearch();
    select("");
    place(false);
    focusBooth(null);
  }
  function active(id) {
    select(id);
    open("摊位详情");
  }
  const menuSearchField = useRef(null);
  const gridBookmark = useRef(null);
  const BoothRows = page === 1 && list.length > 100 ? MenuGridRows : MapListRows;
  useEffect(() => {
    if (page !== 1 || modal) return;
    function focusSearch(e) {
      if (
        e.key !== "/" ||
        e.defaultPrevented ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target.closest?.("input, textarea, select, [contenteditable], dialog")
      )
        return;
      e.preventDefault();
      menuSearchField.current?.focus();
      menuSearchField.current?.select();
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [page, modal]);
  // Save library filters independently of map controls. Restore before the
  // reader mounts so it can locate its previous scroll anchor.
  const libraryKey = (n) => eventKey("cmcomp.menus.filters." + n);
  useEffect(() => {
    if (page !== 1 || !isLocal) return;
    try {
      localStorage[libraryKey(day)] = JSON.stringify({
        query,
        stars,
        hallFilter,
        quick,
        color,
      });
    } catch {}
  }, [page, isLocal, day, query, stars, hallFilter, quick, color]);
  function restoreLibrary(n) {
    try {
      const saved = JSON.parse(localStorage[libraryKey(n)] || "null");
      if (!saved) return;
      search(saved.query || "");
      filter(!!saved.stars);
      byHall(saved.hallFilter || "");
      setQuick(saved.quick || "");
      setColor(saved.color || 0);
    } catch {}
  }
  function change(n) {
    tell("");
    personal(false);
    go(n);
    reset();
    if (n === 1) restoreLibrary(day);
    window.scrollTo(0, 0);
  }
  const noticeTimer = useRef();
  function notify(msg, kind = "success") {
    tell(msg ? { msg, kind } : "");
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => tell(""), 3200);
  }
  async function showSavedCuts(saved) {
    // A full read already in flight might publish a snapshot without this
    // commit. Supersede it in that case, or when the import added booths.
    if (!currentPersonal.current || activeEvent() !== "C109") return;
    if (!saved?.cutUpdates || readingTeam.current === version.current)
      return currentPersonal.current();
    if (saved.cutUpdates.length) {
      const updates = new Map(saved.cutUpdates.map((row) => [row.id, row]));
      setTeam((prev) =>
        prev?.personal && prev.event === "C109"
          ? {
              ...prev,
              booths: prev.booths.map((row) => updates.get(row.id) ?? row),
            }
          : prev,
      );
    }
    return true;
  }
  async function load(reason) {
    const seq = ++version.current;
    readingTeam.current = seq;
    try {
      const next = await api("team");
      if (version.current === seq) {
        setTeam(next);
        setOffline(false);
        setSavedRefreshFailed(false);
      }
    } catch (e) {
      if (seq !== version.current) return;
      if (e.status === 401) {
        logout();
        open("加入队伍");
        fail("请重新加入队伍");
      } else {
        if (reason === "saved") setSavedRefreshFailed(true);
        setOffline(e.code === "TEAM_HTTPS_REQUIRED" ? "https" : true);
      }
    } finally {
      if (readingTeam.current === seq) readingTeam.current = null;
    }
  }
  function logout() {
    version.current++;
    localStorage.removeItem(key);
    localStorage.removeItem(eventKey("cmcomp.personalSync"));
    session(local);
    localStorage[modeKey] = "personal";
    setTeam(null);
    setOffline(false);
    change(0);
    open("");
  }
  const root = teamRoot();
  useEffect(() => {
    setSavedRefreshFailed(false);
  }, [token, root]);
  const refreshing = useRef(false);
  refreshing.current = busy;
  useEffect(() => {
    if (!token || viewGit) return;
    // A slow read must finish before a poll can supersede its version.
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        await load();
      } finally {
        pending = false;
      }
    }
    function poll() {
      if (!document.hidden && !refreshing.current) void refresh();
    }
    void refresh();
    if (isLocal) document.addEventListener("visibilitychange", poll);
    else window.addEventListener("online", poll);
    const timer = isLocal ? null : setInterval(poll, 8000);
    return () => {
      version.current++;
      if (isLocal) document.removeEventListener("visibilitychange", poll);
      else {
        window.removeEventListener("online", poll);
        clearInterval(timer);
      }
    };
  }, [token, root, viewGit, sessionRevision]);
  const previousModal = useRef("");
  useEffect(() => {
    const node = dialog.current;
    if (!node || previousModal.current === modal) return;
    const previous = previousModal.current;
    if (modal && node.open && busy) return;
    previousModal.current = modal;
    if (!modal) return node.close();
    if (!node.open) return node.showModal();

    // The keyed form was replaced inside the same native dialog.
    let target;
    if (modal === "添加物品" || modal === "编辑物品")
      target = node.querySelector('input[name="name"]');
    if (modal === "摊位详情") {
      if (previous === "添加物品")
        target = node.querySelector("[data-add-item]");
      if (previous === "编辑物品" && edit)
        target = node.querySelector(`[data-edit-item="${CSS.escape(edit.id)}"]`);
    }
    (target || node.querySelector(".dialogtitle h2"))?.focus();
  }, [modal, busy, edit]);
  React.useLayoutEffect(() => {
    if (!mobile) return;
    return bindAndroidBack(window, () => {
      if (placing) place(false);
      else if (page === 4) settingsReturn.back();
      else if (page === 5) toggleCompanies();
      else if (page !== 0) change(0);
      else return false;
      return true;
    });
  });
  async function run(action) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await action();
    } catch (e) {
      fail(e.message);
      if (!modal && page === 0 && document.querySelector(".map-shell.expanded"))
        notify(e.message, "error");
    } finally {
      lock(false);
    }
  }
  function mutate(path, method, data, next = "") {
    if (!team) return need("");
    run(async () => {
      await writeWorkspace(path, method, data);
      if (!viewGit) await load("saved");
      open(next);
    });
  }
  async function star(v) {
    if (!isLocal || !linked(v))
      return mutate("booths/" + v.id, "PATCH", { marked: !v.marked }, modal);
    try {
      await favorites.save(v, { marked: !v.marked });
    } catch (error) {
      fail(error.message);
    }
  }
  const fromList = useRef(false);
  function addItem(id) {
    if (page === 5 && b?.corporate && id === b.id && b.day !== day) {
      // Details can show a saved star from a different purchase day.
      const target = companyDays.get(day);
      if (target) id = target;
      else date(b.day);
    }
    fromList.current = !modal && [0, 1, 6].includes(page);
    select(id);
    setEdit(null);
    need("添加物品");
  }
  function remove(path, msg) {
    if (confirm(msg)) mutate(path, "DELETE");
  }
  function submit(e) {
    e.preventDefault();
    if (!form) return;
    const addAfterSave = e.nativeEvent.submitter?.value === "continue-order";
    const savePrivate = e.nativeEvent.submitter?.value === "personal-order";
    const shareOrder =
      e.nativeEvent.submitter?.value === "share-order" && canShare;
    const fields = new FormData(e.currentTarget);
    const data = Object.fromEntries(fields);
    if (
      (modal === "添加物品" || modal === "编辑物品") &&
      (!data.boothId || b?.day !== day || b.id !== data.boothId)
    )
      return fail("请选择摊位");
    if (fields.getAll("name").some((name) => !name.trim()))
      return fail(modal.includes("物品") ? "请填写物品名" : "请填写必填信息");
    if (modal === "修改 Circle 收藏" && officialEdit) {
      const patch = { marked: true };
      if (!officialEdit.marked || officialEdit.color !== +data.color)
        patch.color = +data.color;
      if (data.circleNote !== (officialEdit.circleNote || ""))
        patch.circleNote = data.circleNote;
      if (
        !officialEdit.marked ||
        patch.color != null ||
        patch.circleNote != null
      )
        return run(async () => {
          await favorites.save(officialEdit, patch);
          open("");
        });
      else if (favorites.errorFor(officialEdit))
        favorites.retry(officialEdit.id);
      open("");
      return;
    }
    run(async () => {
      if (modal === "连接 GitHub") {
        const next = await githubSession({ ...data, event: activeEvent() });
        localStorage["cmcomp.repo"] = next.repo;
        localStorage["cmcomp.branch"] = next.branch;
        setGit(next);
        open("GitHub 队伍");
        return;
      }
      if (
        viewGit &&
        !(modal === "编辑物品" && edit?.[personalOrder]) &&
        (!canBuy || !["添加摊位", "添加物品", "编辑物品"].includes(modal))
      )
        return;
      if (["创建队伍", "加入队伍", "恢复个人身份"].includes(modal)) {
        const restore = modal === "恢复个人身份" ? teamRecovery(data.resume) : null;
        if (modal === "加入队伍") {
          if (!data.code.trim() || !data.nickname.trim())
            throw Error("请输入邀请码和昵称");
          const parsed = teamInvitation(data.code);
          data.code = parsed.code;
          data.server = parsed.server || data.server;
          if (!data.server?.trim()) throw Error("请粘贴邀请链接，或在进阶设置填写服务器网址。");
        }
        const root = normalizeServer(restore?.server || data.server);
        delete data.server;
        const r = restore
          ? { token: restore.token }
          : await request(
              modal === "创建队伍" ? "teams" : "join",
              "POST",
              data,
              "",
              root,
            );
        const joined = await request("team", "GET", undefined, r.token, root);
        if (!sameDialog()) return;
        if (restore && (!joined?.me?.id || !joined.id ||
            !Array.isArray(joined.members) || !joined.members.some(m => m?.id === joined.me.id) ||
            !Array.isArray(joined.booths) || !Array.isArray(joined.items) ||
            !Object.hasOwn(events, joined.event)))
          throw Error("该网址没有可用的队伍服务");
        version.current++;
        const targetEvent = Object.hasOwn(events, joined.event)
          ? joined.event
          : activeEvent();
        if (restore)
          enablePersonalSync(targetEvent, root, r.token, !!data.syncPersonal);
        if (targetEvent !== activeEvent()) {
          localStorage[eventKey("cmcomp.server", targetEvent)] = root;
          localStorage[eventKey("cmcomp.mode", targetEvent)] = "team";
          localStorage[eventKey("cmcomp.token", targetEvent)] = r.token;
          localStorage["cmcomp.event"] = targetEvent;
          location.replace(basePath + "?event=" + targetEvent);
          return;
        }
        setGit(null);
        localStorage["cmcomp.event"] = targetEvent;
        localStorage[eventKey("cmcomp.server")] = root;
        localStorage[modeKey] = "team";
        localStorage[key] = r.token;
        session(r.token);
        setTeam(joined);
        history.replaceState(null, "", basePath + "?event=" + targetEvent);
        change(6);
        date(1);
        open("");
        return;
      }
      if (!team) return;
      if (modal === "标记本地社团") {
        await api("booths/" + b.id, "PATCH", {
          marked: true,
          note: data.circleNote,
          color: +data.color,
        });
        await load("saved");
        notify("已标记 " + b.name);
        open("");
        return;
      }
      if (modal === "添加摊位" || modal === "编辑摊位") {
        const existing = modal === "编辑摊位" ? b : null;
        if (isLocal && linked(existing)) delete data.marked;
        else data.marked = !!data.marked;
        data.day = +data.day;
        const hall = hallForSave(t.event, data, (message) => confirm(message));
        if (hall == null) return;
        data.hall = hall;
        if (
          !existing ||
          existing.hall !== data.hall ||
          existing.space !== data.space ||
          existing.day !== data.day
        )
          Object.assign(data, { x: null, y: null });
        if (modal === "编辑摊位" && !existing) throw Error("该摊位已被移除");
        const result = await writeWorkspace(
          existing ? "booths/" + b.id : "booths",
          existing ? "PATCH" : "POST",
          data,
        );
        if (!viewGit) await load("saved");
        if (data.imageUrl) void cacheMenuImage(data.imageUrl);
        reset();
        date(data.day);
        select(result.id);
        if (!existing && addAfterSave) {
          addItem(result.id);
          fromList.current = true;
          return;
        }
        if (![1, 2, 5, 6, 7].includes(page)) {
          focusBooth(result);
          go(0);
        }
      } else if (modal === "添加物品" || modal === "编辑物品") {
        if (edit) {
          // A teammate may have checked the item while this editor was open.
          // Patch only fields changed from the snapshot used to open it.
          const patch = {
            name: data.name,
            boothId: data.boothId,
            price: +data.price,
            quantity: +data.quantity,
            limit: +data.limit || 0,
            bundle: data.bundle || "",
            purchased: data.purchased ? +data.purchased : null,
          };
          const original = {
            ...edit,
            limit: edit.limit || 0,
            bundle: edit.bundle || "",
            purchased: edit.purchased ?? null,
          };
          for (const key of Object.keys(patch))
            if (patch[key] === original[key]) delete patch[key];
          if (Object.keys(patch).length) {
            if (edit[personalOrder]) {
              delete patch.boothId;
              await writePrivateOrder(edit[personalOrder], "PATCH", patch);
            } else {
              await writeWorkspace("items/" + edit.id, "PATCH", patch);
              if (!viewGit) await load("saved");
            }
          }
          notify("已保存到购买清单");
        } else {
          const q = fields.getAll("quantity"),
            p = fields.getAll("price"),
            limits = fields.getAll("limit"),
            bundles = fields.getAll("bundle");
          const rows = fields.getAll("name").map((name, i) => ({
            name: name.trim(),
            quantity: +q[i],
            price: +p[i],
            limit: +limits[i] || 0,
            bundle: bundles[i]?.trim() || "",
          }));
          if (savePrivate) {
            if (!privateTarget || !personalMap) throw Error("请选择摊位");
            await personalApi("items/batch", "POST", { boothId: privateTarget, rows }, activeEvent());
            logDetail("purchase.save", { page, day, mode: "personal", method: "POST",
              ref: privateTarget, count: rows.length, success: true });
            refreshCuts((n) => n + 1);
            notify("已保存到购买清单");
            open(fromList.current ? "" : "摊位详情");
            return;
          }
          const choice = extra.find((v) => v.id === data.boothId);
          if (choice && !isLocal) data.boothId = (await materialize(choice)).id;
          try {
            await api("items/batch", "POST", { boothId: data.boothId, rows });
          } catch (error) {
            // A new desk can have committed even when its first order failed.
            if (choice?.mapOnly) {
              if (!viewGit) await load("saved");
              select(data.boothId);
            }
            throw error;
          }
          if (!viewGit) await load("saved");
          if (page === 2) clearOrdersFilter();
          if (shareOrder && b && b.id === data.boothId) {
            try {
              notify(await sharingList.setShared(b, true));
              open("");
            } catch (error) {
              // The local batch has committed. Retry only sharing, never the purchase.
              open("摊位详情");
              fail(
                tr("已保存在个人清单，分享失败。点「加入队伍列表」重试。") +
                  " " +
                  tr(error.message),
              );
            }
            return;
          }
          notify(tr("已添加 {n} 种物品").replace("{n}", rows.length));
        }
        select(data.boothId);
        if (page !== 2 && !fromList.current) {
          open("摊位详情");
          return;
        }
      } else if (modal === "导入社团目录") {
        const rows = parseRows(data.raw, true, t.event);
        if (!rows.length) throw Error("目录里没有数据行");
        if (c109(t.event))
          for (const row of rows)
            row.hall = resolveSpace(row.space, row.day)?.hall || row.hall;
        const { added: count, enriched: extra } = await importCatalog(rows);
        feed.setKeyword("");
        criteriaChange({});
        await load("saved");
        notify("新增 " + count + " 个社团，补充 " + extra + " 条资料");
      } else if (modal === "批量导入") {
        const known = new Set((await api("team")).booths.map(identity));
        const rows = [];
        for (const row of parseRows(data.raw, false, t.event)) {
          if (c109(t.event))
            row.hall = resolveSpace(row.space, row.day)?.hall || row.hall;
          if (known.has(identity(row))) continue;
          rows.push(row);
          known.add(identity(row));
        }
        let count = 0;
        if (rows.length) {
          const result = await api("booths/batch", "POST", { rows });
          count = result.added ?? new Set(result.booths.map(b => b.id)).size;
          await load("saved");
        }
        reset();
        notify("已导入 " + count + " 个摊位，重复项已跳过");
      }
      open("");
    });
  }
  function identity(v) {
    return isLocal ? JSON.stringify([v.name, v.day, v.hall, v.space]) : boothKey(v);
  }
  const purchaseHistory = React.useMemo(
    () => new Map(),
    [t.id, t.me.id, token, viewGit, root],
  );
  useEffect(() => {
    if (!purchaseHistory.size) return;
    const items = new Map(t.items.map((i) => [i.id, i]));
    for (const item of personalState?.items || [])
      items.set("personal-order:" + item.id, item);
    for (const [id, previous] of purchaseHistory) {
      const item = items.get(id);
      if (!item || item.quantity !== previous.quantity ||
          (item.purchased ?? null) !== previous.purchased)
        purchaseHistory.delete(id);
    }
  }, [t.items, personalState, purchaseHistory]);
  const purchaseMemberNames = React.useMemo(
    () => new Map(t.members.map((m) => [m.id, m.name])),
    [t.members],
  );
  function removeTeamEntry(booth, sources) {
    if (!sources)
      return remove("empty-booths/" + booth.id, booth.name + " · " + tr("移除此空摊位？"));
    if (!confirm(booth.name + " · " + tr("移出我在此摊位的分享？个人清单和其他队员的需求会保留。"))) return;
    run(async () => notify(await sharingList.shareMany(sources, true)));
  }
  async function writePrivateOrder(order, method, patch) {
    await personalApi("items/" + order.item.id, method, patch, "C109");
    logDetail("purchase.save", { page, day, mode: "personal", method,
      ref: order.item.id, purchased: patch?.purchased, quantity: patch?.quantity, success: true });
    refreshCuts((n) => n + 1);
  }
  function purchase(row, v, teamCard = false) {
    const origin = row[personalOrder];
    const i = origin ? origin.item : row;
    const member = origin ? tr("个人版") : purchaseMemberNames.get(i.requesterId);
    const editable = !!origin || (canBuy && (!viewGit || i.requesterId === t.me.id));
    const direct = teamCard && editable && i.requesterId === t.me.id &&
      (viewGit ? i.sourceItem?.startsWith("team-") ||
        (sheets && /^row-\d+$/.test(i.sourceItem)) : !i.source);
    const source = origin?.booth || v;
    const bought = purchasedQuantity(i, source);
    const complete = bought === i.quantity;
    const action = purchaseAction(i, source, purchaseHistory.get(row.id));
    const hint = !complete
      ? tr("标记此项已买齐")
      : action.restore
        ? tr("恢复买齐前的已购数量")
        : tr("将此项已购数量清零");
    const Mark = complete ? CheckCircle2 : bought ? CircleMinus : Circle;
    const label = [
      member,
      i.name,
      i.bundle,
      tr("已购") + " " + bought + "/" + i.quantity,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <article className="item" key={row.id}>
        {editable && (
          <button
            type="button"
            className="line-check flat"
            aria-pressed={complete ? true : bought ? "mixed" : false}
            aria-label={label + " · " + hint}
            disabled={busy}
            title={hint}
            onClick={() => {
              if (!team) return need("");
              run(async () => {
                const patch = { purchased: action.purchased };
                if (origin) await writePrivateOrder(origin, "PATCH", patch);
                else await writeWorkspace("items/" + i.id, "PATCH", patch);
                logDetail("purchase.toggle", {
                  ref: i.id, day, page, mode: origin ? "personal" : mode,
                  purchased: purchasedQuantity({ ...i, ...patch }, source),
                  quantity: i.quantity, success: true,
                });
                if (action.previous) purchaseHistory.set(row.id, action.previous);
                else purchaseHistory.delete(row.id);
                if (!origin && !viewGit) await load();
              });
            }}
          >
            <Mark />
          </button>
        )}
        <div className="grow">
          <strong>{i.name}</strong>
          <small>
            {!isLocal && member ? member + " · " : ""}
            {yen(i.price)} × {i.quantity}{" "}
            {i.limit > 0 && (
              <span className={i.quantity > i.limit ? "danger" : ""}>
                {" "}
                · 限购 {i.limit}
              </span>
            )}{" "}
            {i.bundle}{" "}
            {(i.purchased != null || bought || !editable) && (
              <>
                {" "}
                · 已购 {bought}/{i.quantity}
              </>
            )}
          </small>
        </div>
        <b>{yen(i.price * i.quantity)}</b>
        {editable && (
          <button
            type="button"
            className="flat"
            title="编辑物品"
            aria-label={tr("编辑物品") + " · " + label}
            data-edit-item={row.id}
            disabled={busy}
            onClick={() => {
              fromList.current = !modal && page === 0;
              setEdit(origin ? { ...i, id: row.id, boothId: v.id, [personalOrder]: origin } : i);
              select(v.id);
              need("编辑物品");
            }}
          >
            <Pencil size={15} />
          </button>
        )}
        {direct && (
          <button
            type="button"
            className="flat team-remove-item"
            title="移出队伍列表"
            aria-label={tr("移出队伍列表") + " · " + i.name}
            disabled={busy}
            onClick={() => remove("items/" + i.id, i.name + " · " + tr("删除这项购买需求？"))}
          >
            <Trash2 />
          </button>
        )}
      </article>
    );
  }
  function empty() {
    const counts = new Map();
    if (!todays.length)
      for (const booth of t.booths)
        counts.set(booth.day, (counts.get(booth.day) || 0) + 1);
    return (
      <div className="empty">
        <MapPin />
        <p>{counts.size ? "这一天还没有摊位" : "没有符合条件的摊位"}</p>
        {dayNumbers(t.event).map((n) =>
          counts.has(n) ? (
            <button
              key={n}
              className="primary"
              onClick={() => {
                date(n);
                reset();
              }}
            >
              Day {n} · {tr("{n} 个摊位").replace("{n}", counts.get(n))}
            </button>
          ) : null,
        )}
        {!hasListFilters && (
          <button onClick={() => (viewGit ? manageGit() : need("添加摊位"))}>
            {viewGit ? "管理表格" : "添加摊位"}
          </button>
        )}
      </div>
    );
  }
  let companyDays = new Map();
  if (b?.corporate && c109(t.event) &&
      (modal === "添加物品" || (page === 5 && modal === "摊位详情"))) {
    const options = !isLocal && (page === 5 || page === 0)
      ? [...t.booths, ...missingCompanies(t.booths)]
      : ctx.t.booths;
    companyDays = companyPurchaseDays(options, b);
  }
  // An existing follow relationship can publish newly added items. Only
  // offer private creation when the underlying local booth is unshared.
  const localIds = aliasesByBooth?.get(b?.id);
  const localId = b?.localBoothId ?? (localIds?.length === 1 ? localIds[0] : null);
  const privateTarget = modal === "添加物品" && personalMap && localId &&
    !t.shares?.some((s) => s.memberId === t.me.id && (s.source === localId || s.boothId === b.id))
    ? localId : null;
  const offerShare =
    modal === "添加物品" && canShare && b && !sharingList.shared(b);
  const editing = modal === "编辑摊位" ? b : null;
  const form = [
    "标记本地社团",
    "修改 Circle 收藏",
    "连接 GitHub",
    "创建队伍",
    "加入队伍",
    "恢复个人身份",
    "添加摊位",
    "编辑摊位",
    "编辑物品",
    "添加物品",
    "批量导入",
    "导入社团目录",
  ].includes(modal);
  if (token && !team && !modal)
    return (
      <div className="empty">
        {offline ? (
          <>
            {offline === "https" ? (
              <>
                <p>远程队伍服务器请使用 HTTPS 地址</p>
                <button onClick={() => open("加入队伍")}>更改队伍服务器</button>
              </>
            ) : (
              <>
                <p>未能连接服务器</p>
                <button onClick={load}>重试</button>
              </>
            )}
            {!isLocal && (
              <button onClick={() => switchTo(local)}>返回个人版</button>
            )}
          </>
        ) : (
          "正在载入…"
        )}
      </div>
    );
  const refreshWarning = savedRefreshFailed && !viewGit && team && (
    <div role="alert">
      {tr("已保存，但列表刷新失败。无需再次提交。")}{" "}
      <button type="button" disabled={busy} onClick={() => run(load)}>
        重新加载
      </button>
    </div>
  );
  const selectedDay =
    page === 5 ? null : page === 3 ? (onlineDirectory ? feed.day : criteria.day || 0) : day;
  return (
    <>
      <header className={page === 3 ? "directory-header" : undefined}>
        <div className="bar">
          <div className="brand">
            <img src={basePath + "logo.svg"} alt="" />
            CMComp
          </div>
          <nav>
            {[
              [MapIcon, 0],
              [List, 3],
              [BookOpen, 1],
              [Users, 6],
              [ShoppingBag, 2],
              [Printer, 7],
            ].map(([Icon, i]) => (
              <button
                key={i}
                className={page === i ? "current" : undefined}
                aria-current={page === i ? "page" : undefined}
                onClick={() => navTo(i)}
              >
                <Icon />
                {tr(pages[i])}
              </button>
            ))}
          </nav>
          <div className="actions">
            <button
              className={page === 4 ? "agent-link current" : "agent-link"}
              aria-current={page === 4 ? "page" : undefined}
              title="本地设置"
              aria-label="本地设置"
              onClick={() => page !== 4 && settingsPage()}
            >
              <Settings size={18} />
              {updates.available && <i className="update-dot" title={tr("发现新版本")} />}
              {bridgeStatus === "MCP 已连接" && <i />}
            </button>
            <button
              className="connect"
              aria-label="Circle.ms"
              title="Circle.ms"
              onClick={() => open("Circle.ms")}
            >
              <span className="orb" />
              Circle.ms
            </button>
            {isLocal ? (
              <button
                className="primary"
                aria-label="我的队伍"
                title={linkTitle || undefined}
                onClick={() => open("组队服务")}
              >
                <Users />
                我的队伍{badge}
              </button>
            ) : (
              <>
                <button
                  className="flat"
                  onClick={() => (viewGit ? manageGit() : open("我的队伍"))}
                >
                  <Users />
                  <span className="team-name">
                    {viewGit ? backend : t.name}
                  </span>
                  <span>· {t.members.length}</span>
                  {badge}
                </button>
                <button className="primary" onClick={() => switchTo(local)}>
                  个人版
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {!chat && page !== 4 && <ChatLauncher onOpen={() => openChat(true)} />}
      {chat && !AgentChat && (
        <ChatLauncher busy onOpen={() => openChat(false)} />
      )}
      {chat && AgentChat && (
        <AgentChat
          mini={chat === "mini"}
          setMini={setMini}
          key={String(t.id) + ":" + String(viewGit) + ":" + String(t.me?.id)}
          options={options}
          ctx={ctx}
          onDetails={directoryOpen}
          onCatalog={searchOfficial}
          canLoadCuts={canBrowse && !modal}
          onSettings={() => {
            openChat(false);
            settingsPage();
          }}
          onClose={() => openChat(false)}
        />
      )}
      <main onFocus={page === 3 ? revealDirectoryFocus : undefined}>
        {privateList.conflict && !git && !modal && (
          <div role="alert" className="favorite-status">
            <button onClick={() => open(isLocal ? "组队服务" : "我的队伍")}>
              {tr("个人清单同步已暂停，查看冲突")}
            </button>
          </div>
        )}
        {favorites.count > 0 && (
          <div
            className={
              page === 3 && canBrowse && !favorites.failed.length
                ? "favorite-status toast directory-sync"
                : "favorite-status"
            }
            role="status"
          >
            {favorites.syncing > 0 && (
              <span>
                {tr("正在同步 {n} 个 Circle.ms 收藏…").replace(
                  "{n}",
                  favorites.syncing,
                )}
              </span>
            )}
            {!syncFavorites && (
              <span>{tr("Circle 收藏已保存在本机，连接后同步")}</span>
            )}
            {syncFavorites && favorites.failed.length > 0 && (
              <>
                <span>
                  {tr("同步失败")} · {favorites.failed[0].name} ·{" "}
                  {tr(favorites.errorFor(favorites.failed[0]))}
                </span>
                <button type="button" onClick={() => favorites.retry()}>
                  重试
                </button>
              </>
            )}
          </div>
        )}
        {!connected && (
          <div className="offline-banner" role="status">
            {isLocal
              ? "离线中 · 个人清单保存在本机"
              : viewGit
                ? "离线中 · 正在查看已载入的队伍表格"
                : "离线中 · 队伍修改将在恢复连接后同步"}
          </div>
        )}
        {!modal && refreshWarning}
        {page === 4 ? (
          <LocalSettings
            precache={activeEvent() === "C109" && c109(t.event) && (
              <CirclePrecache
                available={catalogAvailable}
                connected={connected}
                connect={() => open("Circle.ms")}
                booths={isLocal ? t.booths : personalRows}
                refresh={() => personalRefresh.current?.()}
              />
            )}
            socialSettings={
              <SocialLookupSettings prefs={socialLookup} available={canInspect} event={t.event} />
            }
            extensionStatus={extensionStatus}
            updates={updates}
            checkingTransport={checkingTransport}
            section={settingsTab}
            memorySettings={
              <ChatMemorySettings t={t} local={isLocal} viewGit={viewGit} base={options.base} />
            }
            accountSettings={
              <AccountSettings
                onCircle={() => open("Circle.ms")}
                onTeam={() => isLocal ? open("组队服务") : viewGit ? manageGit() : open("我的队伍")}
                onSheet={isLocal && git ? manageGit : null}
                backend={backend}
                linkTitle={linkTitle}
                privateList={!git && !modal && privateList.available ? privateList : null}
              />
            }
            catalogSettings={
              <>
                <BrowsingSettings
                  reading={reading}
                  setReading={changeReading}
                  hideList={hideList}
                  setHideList={changeHideList}
                />
                <CirclePreferenceSettings
                  preferences={prefs}
                  onPreferences={changePrefs}
                  booths={t.booths}
                  unsaved={prefsUnsaved}
                />
              </>
            }
            tripSettings={
              <TripSettings
                layers={mapLayers}
                t={t}
                local={isLocal}
                day={settingsDay}
                selectDay={setSettingsDay}
                onMap={() => need("地图设置")}
              />
            }
            select={setSettingsTab}
            local={isLocal}
            t={t}
            inherit={() =>
              run(async () => {
                const result = await personalApi("inherit", "POST", {
                  from: "C109",
                });
                await load("saved");
                notify("已继承 " + result.count + " 个关注");
              })
            }

            onChat={() => openChat(true)}
            options={options}
            save={storeOptions}
            status={bridgeStatus}
            onBack={settingsReturn.back}
            onScan={viewGit ? null : () => open("从社交媒体寻找品书")}
            onExplore={canBrowse ? null : () => {
              feed.setKeyword("");
              criteriaChange({ preferred: true });
              go(3);
            }}

            preference={preference}
            onLanguage={(value) => {
              localStorage["cmcomp.lang"] = value;
              prepareLanguage().then(() => updateLanguage(syncLanguage()));
            }}
          />
        ) : (
          <>
            <section className="top">
              <div>
                <div className="eyebrow">
                  <span>{t.event}</span> TOKYO BIG SIGHT
                </div>
                <h1>
                  {tr(pages[page])}
                  <em>{viewGit ? backend : isLocal ? "个人版" : "队伍版"}</em>
                </h1>
              </div>
              <div className="days" hidden={page === 7}>
                {(page === 3
                  ? [0, ...dayNumbers(t.event)]
                  : dayNumbers(t.event)
                ).map((n) => (
                  <button
                    key={n}
                    className={selectedDay === n ? "active" : ""}
                    aria-pressed={selectedDay === n}
                    onClick={() => {
                      const target = page === 5 ? companyOrigin.current : page;
                      if (page === 5) {
                        go(target);
                        window.scrollTo(0, 0);
                      }
                      if (target === 3) {
                        if (onlineDirectory) {
                          feed.searchDirectory(feed.keyword.trim(), n, n ? feed.filters : {});
                          return;
                        }
                        const query =
                          boothQuery(criteria.query)?.query || criteria.query;
                        criteriaChange({ ...criteria, query, day: n, ...(!n && criteria.area && { area: "" }) });
                        return;
                      }
                      if (n === selectedDay) return;
                      date(n);
                      reset();
                      if (target === 1) restoreLibrary(n);
                    }}
                  >
                    {n ? "Day " + n : "全部"}
                    {n !== 0 && events[t.event]?.dates[n - 1] && (
                      <small>{localDate(events[t.event].dates[n - 1])}</small>
                    )}
                  </button>
                ))}
                {c109(t.event) && (
                  <button
                    className={
                      page === 5 ? "active company-tab" : "company-tab"
                    }
                    aria-pressed={page === 5}
                    aria-current={page === 5 ? "page" : undefined}
                    onClick={toggleCompanies}
                  >
                    <Building2 size={16} />
                    企业摊
                  </button>
                )}
              </div>
              <div className="actions">
                {page === 7 ? (
                  <button onClick={() => navTo(0)}>
                    <MapIcon />
                    摊位地图
                  </button>
                ) : page === 5 ? (
                  <>
                    {canBuy && (
                      <button
                        onClick={() => {
                          setPrefill({ hall: "西3·4", code: "" });
                          need("添加摊位");
                        }}
                      >
                        <Plus />
                        添加摊位
                      </button>
                    )}
                  </>
                ) : page === 6 ? (
                  <>
                    {canBuy && (
                      <button
                        className="primary"
                        onClick={() => need("添加摊位")}
                      >
                        <Plus />
                        添加摊位
                      </button>
                    )}
                    <button
                      onClick={() => (viewGit ? manageGit() : open("我的队伍"))}
                    >
                      <Users />
                      管理队伍
                    </button>
                  </>
                ) : viewGit ? (
                  <>
                    {page === 0 && (
                      <button onClick={() => navTo(7)}>
                        <Printer />
                        打印地图
                      </button>
                    )}
                    <button className="primary" onClick={manageGit}>
                      <RefreshCw />
                      管理表格
                    </button>
                  </>
                ) : (
                  <>
                    {isLocal &&
                      page === 0 &&
                      !t.booths.length &&
                      c109(t.event) && (
                        <button onClick={() => open("Circle.ms")}>
                          导入收藏
                        </button>
                      )}
                    {page !== 2 &&
                      !(page === 3 && isLocal) &&
                      (!isLocal || t.booths.length > 0 || page === 1) && (
                        <button
                          title="批量导入"
                          onClick={() => need("批量导入")}
                        >
                          <ArrowDownToLine />
                          导入
                        </button>
                      )}
                    {page === 0 && (
                      <button onClick={() => navTo(7)}>
                        <Printer />
                        打印地图
                      </button>
                    )}
                    {page === 3 && isLocal && (
                      <>
                        <button onClick={() => open("导入社团目录")}>
                          导入目录
                        </button>
                      </>
                    )}
                    {(page === 1 || page === 3) && (
                      <button onClick={() => open("从社交媒体寻找品书")}>
                        <Sparkles />
                        从社交媒体寻找品书
                      </button>
                    )}
                    {page === 1 && isLocal && events[t.event]?.catalog && (
                      <CircleRefresh
                        event={t.event}
                        onUpdated={load}
                        onLogin={() => open("Circle.ms")}
                      />
                    )}
                    <button
                      className="primary"
                      onClick={() =>
                        page === 2 && todays.length
                          ? addItem(todays[0].id)
                          : need("添加摊位")
                      }
                    >
                      <Plus />
                      {page === 2 && todays.length ? "添加物品" : "添加摊位"}
                    </button>
                  </>
                )}
              </div>
            </section>
            {((offline && !refreshWarning) || (error && !modal)) && (
              <p role="alert">{offline && !refreshWarning ? "同步中断，正在重连…" : tr(error)}</p>
            )}
            {sharingList.status && (
              <p className="sync-note" role="status">
                {tr(sharingList.status)}
              </p>
            )}
            {sharingList.conflicts.map(({ id, conflict, data, path, original, method }) => (
              <details key={id} className="sync-note">
                <summary>
                  {tr(conflict)}{" · "}未同步的更改已保留在本机
                </summary>
                <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {method + " " + path + "\n" + JSON.stringify(original ? { original, data } : data, null, 2)}
                </pre>
                <button type="button" onClick={() => run(async () => {
                  if (confirm("已核对这项更改，删除本机记录？"))
                    await sharingList.dismissConflict(id);
                })}>
                  删除这条本机记录
                </button>
              </details>
            ))}
            {page === 7 ? (
              <PrintMap
                key={JSON.stringify([t.event, t.id, isLocal])}
                event={t.event}
                day={day}
                team={!isLocal}
                scope={t.id}
                days={printDays}
                draft={printDraft}
                onBooth={(v) => {
                  date(v.day);
                  active(v.id);
                }}
                onViewport={viewport}
                onConnect={() => open("Circle.ms")}
                connecting={modal === "Circle.ms"}
                lastView={printView.current}
              />
            ) : page === 6 ? (
              <TeamDirectory
                key={JSON.stringify([t.event, t.id, t.me.id, day])}
                team={t}
                day={day}
                rows={todays}
                socialCard={socialCard}
                entries={entries}
                onOpen={directoryOpen}
                onAdd={directoryBuy}
                onLocate={showOnMap}
                readOnly={!canBuy}
                renderProgress={progressControl}
                onRemove={canBuy && !isLocal ? removeTeamEntry : undefined}
                busy={busy}
                cloud={viewGit}
                onPriority={
                  !busy && sharingList.canProgress
                    ? (v, priorityOverride) =>
                        mutate("booths/" + v.id, "PATCH", { priorityOverride })
                    : undefined
                }
                renderItems={(v) => (
                  <div>
                    {entries.get(v.id)?.length > 1 && (
                      <BoothOrder booth={v} rows={entries.get(v.id)} />
                    )}
                    {(entries.get(v.id) || []).map((i) => purchase(i, v, true))}
                  </div>
                )}
              />
            ) : page === 5 ? (
              <Companies
                feed={companyEvent ? companyFeed : null}
                connect={connected ? () => open("Circle.ms") : null}
                onHall={(companyGroup) => {
                  change(0);
                  focusBooth({ companyGroup });
                }}
                readOnly={!canBuy}
                teamButton={teamButton}
                rows={[...t.booths, ...extra]}
                day={day}
                entries={entries}
                open={active}
                map={showOnMap}
                buy={directoryBuy}
                star={viewGit ? null : star}
              />
            ) : page === 3 ? (
              <Circles
                scope={t.id}
                onManual={isLocal ? () => need("添加摊位") : null}
                onConnect={
                  isLocal && c109(t.event) && connected && !canBrowse
                    ? () => open("Circle.ms")
                    : null
                }
                online={onlineDirectory}
                cachedDirectory={cachedDirectory}
                onDirectorySource={canBrowse || hasCachedOrder ? switchDirectory : null}
                feed={feed}
                onFavorite={isLocal ? favorite : null}
                booths={t.booths}
                results={circles}
                items={t.items}
                filter={directoryFilter}
                aliases={onlineDirectory ? feed.aliases : aliases}
                expansionStatus={
                  onlineDirectory ? feed.expansionStatus : expansionStatus
                }
                onQuery={(value) => {
                  setTypedQuery(value);
                  if (isLocal && !localOnly) feed.setKeyword(value || "");
                }}
                change={criteriaChange}
                prefs={prefs}
                prefsUnsaved={prefsUnsaved}
                setPrefs={changePrefs}
                onOpen={(v) => {
                  setDetailOrder({
                    ids: circles.map((row) => row.id),
                    url: (onlineDirectory || cachedDirectory) && feed.url,
                    day: feed.day,
                    query: feed.applied,
                  });
                  directoryOpen(v);
                }}
                onLocate={showOnMap}
                star={star}
                onAdd={directoryBuy}
                Art={Art}
                readOnly={viewGit}
              />
            ) : page !== 2 ? (
              <div
                className={
                  page === 0
                    ? hideList
                      ? "layout map-only"
                      : "layout"
                    : "gallery"
                }
              >
                {page === 0 && (
                  <div className="canvas panel">
                    <div className="maphead">
                      <MapPin />
                      <strong>东京国际展示场</strong>
                      <span className="grow"> · {list.length} 个摊位</span>
                      {viewGit ? (
                        <small>{canBuy ? "共享进度" : "离线只读"}</small>
                      ) : placing ? (
                        <button onClick={() => place(false)}>取消定位</button>
                      ) : (
                        isLocal && (
                          <button onClick={() => need("地图设置")}>
                            <Layers />
                            底图
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        className="toggle-map-list"
                        aria-controls="map-list"
                        aria-expanded={!hideList}
                        aria-label={
                          hideList ? tr("展开摊位列表") : tr("收起摊位列表")
                        }
                        title={
                          hideList ? tr("展开摊位列表") : tr("收起摊位列表")
                        }
                        onClick={() => changeHideList(!hideList)}
                      >
                        {hideList ? <PanelRightOpen /> : <PanelRightClose />}
                      </button>
                    </div>
                    {placing && (
                      <div className="placing">
                        点击地图，设置「{b?.name}」的位置
                      </div>
                    )}
                    <div className="stage">
                      <Venue
                        purchases={purchases}
                        companyFeed={companyEvent ? companyFeed : null}
                        onCompanyFloor={setCompanyFloor}
                        printView={printView}
                        key={t.id}
                        scope={t.id}
                        day={day}
                        onDay={(n) => {
                          if (n === day) return;
                          date(n);
                          reset();
                        }}
                        onFavorite={isLocal || (personalMap && profileFor) ? mapFavorite : null}
                        canFavorite={isLocal ? undefined : profileFor}
                        event={t.event}
                        team={!isLocal}
                        onViewport={viewport}
                        onConnect={() => open("Circle.ms")}
                        connecting={modal === "Circle.ms"}
                        restricted={!!query || walkActive}
                        sharedLayers={mapLayers}
                        filters={!placing && (
                          <WalkFilters
                            booths={mapCatalog}
                            count={todo ? list.length : mapRows.length}
                            filter={walkFilter}
                            onChange={setWalkFilter}
                            onReset={clearListFilters}
                            active={hasListFilters}
                            hallCounts={hallCounts}
                            hallFilter={hallFilter}
                            onHall={changeHall}
                            query={query}
                            onSearch={search}
                            todo={todo}
                            onTodo={(value) => mapLayers.patchLayers({ todo: value })}
                          />
                        )}
                        focus={focus}
                        hallFilter={hallFilter}
                        clearHall={() => byHall("")}
                        onSettings={isLocal ? () => need("地图设置") : null}
                        onAdd={
                          !canBuy
                            ? null
                            : (point) => {
                                setPrefill(point);
                                need("添加摊位");
                              }
                        }
                        booths={mapRows}
                        catalog={mapCatalog}
                        criteria={mapCriteria}
                        clearFilters={hasListFilters ? clearListFilters : null}
                        selectedId={b?.id}
                        onSelect={active}
                        updatingId={updating?.id}
                        socialCard={socialCard}
                        onInspect={canInspect && socialLookup.auto && !modal ? inspectSocial : null}
                        socialTimeoutId={socialFailure?.stage === "timeout" ? socialFailure.id : null}
                        renderFieldActions={fieldActions}
                        placing={placing}
                        onPlace={(x, y) => {
                          if (placing && b) {
                            mutate("booths/" + b.id, "PATCH", { x, y });
                            place(false);
                          }
                        }}
                        imageUrl={t.maps?.[day]}
                      />
                    </div>
                  </div>
                )}
                <aside
                  className="panel"
                  id={page === 0 ? "map-list" : undefined}
                  hidden={page === 0 && hideList}
                >
                  <div className="tools">
                    <div className="search">
                      <Search />
                      <BoothSearchInput
                        key={page + ":" + day}
                        ref={menuSearchField}
                        aria-keyshortcuts={page === 1 ? "/" : undefined}
                        onEnter={() => {
                          if (page === 1 && list.length === 1)
                            active(list[0].id);
                        }}
                        placeholder="搜索社团、摊位号"
                        query={query}
                        search={search}
                      />
                    </div>
                    <button
                      aria-label="仅看星标"
                      aria-pressed={stars}
                      title="仅看星标"
                      onClick={() => page === 0
                        ? setWalkFilter({ ...walkFilter, starred: !stars })
                        : filter(!stars)
                      }
                    >
                      <Star fill={stars ? "#ffb027" : "none"} />
                    </button>
                    {todays.length > 0 && (
                      <FilterToggle
                        compact
                        open={filtersOpen}
                        onChange={page === 0 ? setMapFiltersOpen : setMenuFiltersOpen}
                        values={[
                          hallFilter,
                          quick !== "all" && quick,
                          Array.isArray(color) ? color.length : color,
                        ]}
                      />
                    )}
                  </div>
                  {filtersOpen && todays.length > 0 && (
                    <div className="filterbar">
                      <select
                        aria-label="筛选展馆"
                        value={hallFilter}
                        onChange={(e) => changeHall(e.target.value)}
                      >
                        <option value="">全部展馆</option>
                        {hallCounts.map(([h, count]) => (
                          <option key={h} value={h}>
                            {h} · {count}
                          </option>
                        ))}
                      </select>
                      {Object.entries({
                        note: "有备注",
                        menu: "有品书",
                        todo: "待购",
                      }).map(([k, title]) => (
                        <button
                          key={k}
                          aria-pressed={quick === k}
                          onClick={() => toggleQuick(k)}
                        >
                          {tr(title)}
                        </button>
                      ))}
                    </div>
                  )}
                  {filtersOpen && todays.some((v) => v.color) && (
                    <div className="palette">
                      {swatches.map(
                        (hex, i) =>
                          (!i || todays.some((v) => v.color === i)) && (
                            <button
                              key={i}
                              aria-label={i ? "颜色 " + i : "全部颜色"}
                              aria-pressed={Array.isArray(color)
                                ? i ? color.includes(i) : !color.length
                                : color === i
                              }
                              style={
                                hex
                                  ? { "--tone": hex, background: hex, color: markInk(hex) }
                                  : undefined
                              }
                              onClick={() => toggleColor(i)}
                            >
                              {i || "全"}
                            </button>
                          ),
                      )}
                    </div>
                  )}
                  <div className="sectiontitle list-title">
                    <strong>
                      {page === 0
                        ? "摊位列表"
                        : isLocal
                          ? "我的品书"
                          : "共享品书"}{" "}
                      <span aria-live="polite">
                        {hasListFilters ? `${list.length} / ${listTotal}` : list.length}
                      </span>
                    </strong>
                    {hasListFilters && (
                      <button type="button" onClick={clearListFilters}>
                        清除筛选
                      </button>
                    )}
                    {batch?.start}
                    {page === 1 && (
                      <div className="reader-switch">
                        {["网格", "连续浏览"].map((label, i) => (
                          <button
                            key={tr(label)}
                            aria-pressed={reading === !!i}
                            onClick={() => changeReading(!!i)}
                          >
                            {tr(label)}
                          </button>
                        ))}
                      </div>
                    )}
                    {page === 0 && viewGit && <small>按成员合并</small>}
                  </div>
                  {(!reading || !list.length) && batch?.toolbar?.(list)}
                  {page === 1 && reading && list.length > 0 ? (
                    <MenuReader
                      key={t.id + ":" + day}
                      scope={t.id + ":" + day}
                      booths={list}
                      onOpen={(v) => active(v.id)}
                      onLocate={showOnMap}
                      onAdd={(v) => addItem(v.id)}
                      readOnly={viewGit}
                      renderTeam={batch?.choice || teamButton}
                      renderSelection={batch?.toolbar}
                      onBrowse={browse}
                      onUpdated={isLocal && canBrowse ? load : null}
                    />
                  ) : (
                    <BoothRows
                      bookmark={gridBookmark}
                      scope={JSON.stringify([t.id, day, query, stars, hallFilter, quick, color])}
                      rows={list}
                      map={page === 0}
                      hidden={page === 0 && hideList}
                      selected={selected}
                    >
                      {(v, i) => {
                        const requests = mapEntries.get(v.id) || [];
                        const starred = v.teamMarked ?? v.marked;
                        return (
                          <div
                            className={
                              "entry " + (v.id === selected ? "chosen" : "")
                            }
                            data-settings-id={v.id}
                            data-settings-index={page === 0 ? i : undefined}
                            data-cut-id={v.id}
                            key={v.id}
                          >
                            <button
                              className="flat row"
                              disabled={!!batch?.toggle && busy}
                              onClick={() => batch?.toggle ? batch.toggle(v) : active(v.id)}
                            >
                              <Art b={v} menu={page === 1} details={page === 1} />
                              <div className="grow">
                                <strong>{v.name}</strong>
                                <div className="meta">
                                  <span className={"tag zone" + v.hall[0]}>
                                    {v.hall} {v.space}
                                  </span>
                                  {page === 0 ? (
                                    requests.length ||
                                    v.progressAt ||
                                    v.progress === "other" ? (
                                      <Progress b={v} compact />
                                    ) : (
                                      v.author || v.owner || ""
                                    )
                                  ) : v.menuUrl || v.imageUrl ? (
                                    "查看品书"
                                  ) : (
                                    "待补充品书"
                                  )}
                                </div>
                                {v.note && (
                                  <small className="line-note">{v.note}</small>
                                )}
                              </div>
                              {page === 0 && (
                                <i style={{ background: swatches[v.color] }}>
                                  {v.color || i + 1}
                                </i>
                              )}
                            </button>
                            {page === 1 && (
                              <div className="menu-extras">
                                <SocialLinks b={socialCard(v)} includeMenu />
                                {canBuy && (
                                  <button
                                    type="button"
                                    className="quick-item"
                                    onClick={() => addItem(v.id)}
                                  >
                                    <Plus />
                                    添加物品
                                    {entries.has(v.id) && (
                                      <span>
                                        {entries
                                          .get(v.id)
                                          .reduce(
                                            (sum, row) => sum + row.quantity,
                                            0,
                                          )}
                                      </span>
                                    )}
                                  </button>
                                )}
                                {batch?.choice ? batch.choice(v) : teamButton(v)}
                              </div>
                            )}
                            {page === 0 && c109(t.event) && (
                              <button
                                className="flat aim"
                                title={
                                  locate(v)
                                    ? "在地图定位 " + v.name
                                    : "核对展馆和桌号"
                                }
                                onClick={() =>
                                  locate(v) ? showOnMap(v, true) : active(v.id)
                                }
                              >
                                {locate(v) ? <LocateFixed /> : "待核"}
                              </button>
                            )}
                            {!viewGit && !v.mapOnly && (
                              <button
                                className="flat fav"
                                aria-label={starred ? "取消星标" : "星标摊位"}
                                onClick={() => star(v.teamMarked == null ? v : { ...v, marked: starred })}
                              >
                                <Star
                                  color={starred ? "#f5a623" : "#adb4c6"}
                                  fill={starred ? "#ffbe3a" : "none"}
                                />
                              </button>
                            )}
                          </div>
                        );
                      }}
                    </BoothRows>
                  )}
                  {!list.length &&
                    (isLocal && hasListFilters ? (
                      <div className="empty">
                        <p>{tr("没有符合条件的摊位")}</p>
                        <button onClick={() => need("添加摊位")}>添加摊位</button>
                      </div>
                    ) : isLocal && !t.booths.length ? (
                      <div className="empty start">
                        <BookOpen />
                        <h3>开始本届计划</h3>
                        <p>
                          {c109(t.event)
                            ? "知道摊位号就能记下想买的商品，无需登录。"
                            : "官方配置图待公布，可先手动安排两天的购买计划。"}
                        </p>
                        <button
                          className="primary"
                          onClick={() => need("添加摊位")}
                        >
                          <Plus />
                          添加第一个摊位
                        </button>
                        {c109(t.event) && (
                          <button onClick={toggleCompanies}>浏览企业摊</button>
                        )}
                        {!linkedTeam && (
                          <button onClick={() => open("组队服务")}>
                            创建或加入队伍
                          </button>
                        )}
                        {c109(t.event) && (
                          <button onClick={() => open("Circle.ms")}>
                            连接 Circle.ms
                          </button>
                        )}
                        <button
                          className="flat"
                          onClick={() => open("批量导入")}
                        >
                          粘贴表格
                        </button>
                        <Link url={wikiUrl("Getting-Started")}>新手指南</Link>
                      </div>
                    ) : (
                      empty()
                    ))}
                </aside>
              </div>
            ) : (
              <section className="panel shopping">
                <div className="sectiontitle">
                  <strong>
                    {tr("已购买 {paid} / {total} 摊 · 已花")
                      .replace("{paid}", paid.length)
                      .replace("{total}", groups.length)}{" "}
                    {yen(
                      groups.reduce(
                        (total, g) =>
                          total +
                          g.rows.reduce(
                            (sum, item) =>
                              sum +
                              purchasedQuantity(item, g.booth) * item.price,
                            0,
                          ),
                        0,
                      ),
                    )}
                  </strong>
                  {!isLocal && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={mine}
                        onChange={() => personal(!mine)}
                      />
                      只看我想买的
                    </label>
                  )}
                </div>
                <div className="sumline">
                  <span>
                    {tr("预计")} {totalPrice(groups)}
                  </span>
                  {[
                    ["pending", "未购买"],
                    ["queued", "在排"],
                    ["other", "其他"],
                  ].map(([state, label]) => (
                    <span key={state}>
                      {tr(label)}{" "}
                      {
                        groups.filter(
                          (g) => g.phase === state,
                        ).length
                      }
                    </span>
                  ))}
                </div>
                <Totals
                  key={JSON.stringify([t.event, t.id, t.me.id, day])}
                  t={t}
                  day={day}
                  locate={showOnMap}
                  mine={mine}
                />
                {!!groups.length && (
                  <div className="order-filters">
                    <input
                      type="search"
                      aria-label={tr("搜索摊位或商品")}
                      placeholder={tr("搜索摊位或商品")}
                      value={orderQuery}
                      onChange={(e) => setOrderQuery(e.target.value)}
                    />
                    <button
                      type="button"
                      aria-pressed={remainingOnly}
                      onClick={() => setRemainingOnly(!remainingOnly)}
                    >
                      仅看待购
                    </button>
                    {(term || remainingOnly) && (
                      <small aria-live="polite">
                        {tr("显示 {count} / {total} 摊，金额按全天计算")
                          .replace("{count}", shownOrders.length)
                          .replace("{total}", groups.length)}{" "}
                        <button
                          type="button"
                          className="flat"
                          onClick={clearOrdersFilter}
                        >
                          清除筛选
                        </button>
                      </small>
                    )}
                  </div>
                )}
                {shownOrders.map(
                  ({ booth, phase, rows, units, missing, outstanding }) => (
                    <section
                      className="purchase-group"
                      key={booth.id}
                      data-settings-id={booth.id}
                    >
                      <div className="purchase-heading">
                        <button
                          type="button"
                          className="flat purchase-link"
                          onClick={() => active(booth.id)}
                        >
                          <Art b={booth} />
                          <div>
                            <strong>{booth.name}</strong>
                            <small>
                              {booth.hall} {booth.space} · {tr("合计")}{" "}
                              {yen(
                                rows.reduce(
                                  (total, row) =>
                                    total + row.price * row.quantity,
                                  0,
                                ),
                              )}
                            </small>
                            <small>
                              {tr("已购")} {units - missing}/{units} ·{" "}
                              {missing
                                ? tr("待购 {n} 件 · {amount}")
                                    .replace("{n}", missing)
                                    .replace("{amount}", yen(outstanding))
                                : tr("已买齐")}
                            </small>
                          </div>
                        </button>
                        {c109(t.event) && booth.corporate && !locate(booth) && (
                          <CompanyMapLink b={booth} />
                        )}
                        {locate(booth) && (
                          <button
                            type="button"
                            className="order-locate"
                            title="在地图查看"
                            aria-label={tr("在地图查看") + " " + booth.name}
                            onClick={() => showOnMap(booth)}
                          >
                            <LocateFixed />
                          </button>
                        )}
                        {progressControl(booth, phase)}
                      </div>
                      {teamButton(booth)}
                      {rows.map((i) => purchase(i, booth))}
                      {canBuy && (
                        <button
                          type="button"
                          className="flat append-order"
                          onClick={() => addItem(booth.id)}
                        >
                          <Plus />
                          追加物品
                        </button>
                      )}
                    </section>
                  ),
                )}
                {!groups.length && (
                  <div className="empty">
                    {mine ? "当天暂无与我相关的购买需求" : "当天暂无购买需求"}
                    {mine ? (
                      <button onClick={() => personal(false)}>
                        查看全队需求
                      </button>
                    ) : (
                      isLocal && (
                        <button
                          onClick={() =>
                            todays.length ? change(1) : need("添加摊位")
                          }
                        >
                          {todays.length ? "品书库" : "添加第一个摊位"}
                        </button>
                      )
                    )}
                  </div>
                )}
              </section>
            )}
          </>
        )}
        <footer>
          <span>
            {viewGit
              ? git.repo +
                " · " +
                (sharingList.status
                  ? tr(sharingList.status)
                  : !connected
                    ? tr("离线")
                    : gitStatus || tr("前台每分钟同步")) +
                " · " +
                git.client.login
              : isLocal
                ? (gitStatus || "仅保存在本机") +
                  " · " +
                  tr("{n} 个摊位").replace("{n}", t.booths.length)
                : "● " + (offline ? "离线" : "实时同步") + " · " + t.me.name}
          </span>
          <Link url={wikiUrl()}>新手指南</Link>
          <Link url="https://webcatalog.circle.ms/">Circle.ms 官方目录</Link>
        </footer>
      </main>
      <LinkPreview notify={() => notify("无法在应用内打开链接", "error")} />
      <dialog
        className={modal === "摊位详情" ? "booth-sheet" : ""}
        ref={dialog}
        onPointerDown={(e) => {
          backdropStart.current =
            e.isPrimary && e.button === 0 && outside(e)
              ? { x: e.clientX, y: e.clientY }
              : null;
        }}
        onPointerCancel={() => {
          backdropStart.current = null;
        }}
        onClick={(e) => {
          const start = backdropStart.current;
          backdropStart.current = null;
          if (
            start &&
            outside(e) &&
            Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8
          )
            dismiss();
        }}
        onCancel={(e) => {
          e.preventDefault();
          dismiss();
        }}
      >
        {modal && upgradeNotice}
        <div className="dialogtitle">
          <h2 tabIndex={-1}>
            {modal === "GitHub 队伍" ? tr(backend) + tr(" 队伍") : tr(modal)}
          </h2>
          <button
            className="flat"
            disabled={busy}
            onClick={dismiss}
            aria-label="关闭"
          >
            <X />
          </button>
        </div>
        {modal && refreshWarning}
        <form
          key={modal}
          onSubmit={submit}
          onChangeCapture={() => {
            edited.current = true;
          }}
        >
          {sheetModal && sheetBusy && (
            <small role="status">
              表格正在后台同步，可关闭此窗口继续操作。
            </small>
          )}
          <fieldset disabled={busy || (sheetModal && sheetTask)}>
            {modal === "查找该社团品书" && b && (
              <MenusScan
                provider={menuProvider(options)}
                model={options.model}
                booths={[b]}
                event={t.event}
                scan={scan}
                roster={ctx.t.booths}
                apply={async (rows, menuGuard) => {
                  lock(true);
                  try {
                    return await applyMenus(rows, { ...ctx, menuGuard });
                  } finally {
                    lock(false);
                  }
                }}
                onSettings={settingsPage}
                onClose={() => open("摊位详情")}
              />
            )}
            {modal === "从社交媒体寻找品书" && (
              <MenusScan
                provider={menuProvider(options)}
                model={options.model}
                booths={page === 3 ? circles : page === 4 ? t.booths : list}
                event={t.event}
                scan={scan}
                roster={ctx.t.booths}
                apply={async (rows, menuGuard) => {
                  lock(true);
                  try {
                    return await applyMenus(rows, { ...ctx, menuGuard });
                  } finally {
                    lock(false);
                  }
                }}
                onSettings={settingsPage}
                onClose={() => open("")}
              />
            )}
            {modal === "Circle.ms" && canBrowse && (
              <button
                type="button"
                onClick={() => {
                  setLocalOnly(false);
                  criteriaChange({});
                  open("");
                  change(3);
                }}
              >
                浏览官网社团列表
              </button>
            )}
            {modal === "Circle.ms" && (
              <CirclePanel
                extension={extensionStatus}
                onSearch={searchOfficial}
                t={t}
                run={run}
                initial={receipt}
                done={imported}
              />
            )}
            {linkedTeam &&
              ["组队服务", "我的队伍", "GitHub 队伍"].includes(modal) && (
                <div className="team-link-info" role="status">
                  {badge}
                  <strong>
                    {git ? tr(backend) : tr("队伍服务器")} ·{" "}
                    {git?.repo || linkedTeam.name}
                  </strong>
                </div>
              )}
            {modal === "连接 Google 表格" && (
              <GoogleTeam
                invite={gasInvite}
                onSettings={settingsPage}
                event={activeEvent()}
                run={runSheet}
                done={(next) => {
                  if (
                    sessionRef.current.token !== token ||
                    sessionRef.current.client !== git?.client
                  )
                    return;
                  gasInvite = "";
                  setGit(next);
                  if (sameDialog()) open("GitHub 队伍");
                  else notify("已链接");
                }}
              />
            )}
            {modal === "连接 GitHub" && <GitFields />}
            {modal === "GitHub 队伍" && git && (
              <GitManage
                connection={git}
                run={sheets ? runSheet : run}
                done={sheets ? updatedSheet : gitUpdated}
                disconnect={() => {
                  if (git.gas)
                    sessionStorage.removeItem(eventKey("cmcomp.gas"));
                  setGit(null);
                  switchTo(local);
                }}
                publish={(next) => {
                  if (sheets && !sameDialog()) return;
                  setGit(next);
                  open("发布我的表格");
                }}
                view={() => gitUpdated(git, "已打开合并地图")}
              />
            )}
            {modal === "发布我的表格" && git && (
              <GitPublish
                connection={git}
                run={sheets ? runSheet : run}
                done={sheets ? updatedSheet : gitUpdated}
              />
            )}
            {modal === "组队服务" && (
              <>
                <p>
                  队伍成员都能更新整摊购买进度，清单显示最后修改人和时间。个人版记录需另行分享。
                </p>
                {localStorage[key] && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => switchTo(localStorage[key])}
                  >
                    进入上次的队伍
                  </button>
                )}
                {localStorage[key] && !git && (
                  <CopyRecovery
                    event={activeEvent()}
                    token={localStorage[key]}
                    run={run}
                    privateList={privateList}
                  />
                )}
                <button type="button" onClick={() => open("创建队伍")}>
                  <Plus />
                  创建队伍
                </button>
                <button type="button" onClick={() => open("加入队伍")}>
                  <UserPlus />
                  加入队伍
                </button>
                <button type="button" onClick={() => restoreIdentity("")}>
                  恢复个人身份
                </button>
                <small>
                  {tr("当前服务")}{" · "}
                  {teamRoot() ||
                    (staticBuild
                      ? "尚未配置，可直接使用下方共享表格"
                      : location.origin)}
                </small>
                <button
                  type="button"
                  onClick={() =>
                    sheets ? manageGit() : open("连接 Google 表格")
                  }
                >
                  Google 表格
                </button>
                <small>
                  每人维护一个分页，总表汇总同类商品和每人数量。队伍进度共享，各自维护购买需求。
                </small>
                <button
                  type="button"
                  onClick={() => (sheets ? open("连接 GitHub") : manageGit())}
                >
                  GitHub 加密表格
                </button>
                <small>
                  每人维护一张加密表格，队伍进度共享。可自动发布所选摊位，离线时可解锁上次的快照。
                </small>
              </>
            )}
            {modal === "恢复个人身份" && <RecoveryFields initial={recovery} />}
            {["创建队伍", "加入队伍"].includes(modal) && (
              <>
                {modal === "创建队伍" ? (
                  <>
                    <Field
                      label="队伍服务器"
                      name="server"
                      type="url"
                      value={teamRoot() || (staticBuild ? "" : location.origin)}
                      required
                    />
                    <Field
                      name="name"
                      label="队伍名称"
                      required
                      placeholder="例如 冬日远征队"
                    />
                    <input type="hidden" name="event" value={activeEvent()} />
                    <small>{activeEvent()}</small>
                    <Field name="nickname" label="你的昵称" required />
                  </>
                ) : (
                  <JoinFields repair={offline === "https"} restore={restoreIdentity} />
                )}
                {modal === "加入队伍" && (
                  <button type="button" onClick={() => restoreIdentity("")}>
                    恢复个人身份
                  </button>
                )}
                <button
                  type="button"
                  className="flat"
                  onClick={() =>
                    open(modal === "创建队伍" ? "加入队伍" : "创建队伍")
                  }
                >
                  {modal === "创建队伍"
                    ? "已有邀请码？加入队伍"
                    : "还没有队伍？创建队伍"}
                  <ChevronRight />
                </button>
              </>
            )}
            {modal === "我的队伍" && (
              <>
                <h3>
                  {t.name} · {t.event}
                </h3>
                <small>{teamRoot() || location.origin}</small>
                <button type="button" onClick={() => switchTo(local)}>
                  返回个人版
                </button>
                <div className="code">
                  邀请码　{t.code}
                  <button
                    type="button"
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(
                          inviteBase() +
                            "?join=" +
                            t.code +
                            "&event=" +
                            encodeURIComponent(t.event) +
                            "&server=" +
                            encodeURIComponent(teamRoot() || location.origin),
                        );
                        open("");
                        notify("邀请链接已复制");
                      })
                    }
                  >
                    <Copy />
                    复制邀请链接
                  </button>
                </div>
                <small>
                  本机地址仅限本机使用。远程队友需通过同一台可访问的服务器加入。
                </small>
                <p>队员 · {t.members.map((m) => m.name).join("、")}</p>
                <CopyRecovery event={t.event} token={token} run={run} privateList={privateList} />
                <details>
                  <summary>个人恢复码</summary>
                  <input
                    aria-label="个人恢复码"
                    value={token || ""}
                    type="password"
                    readOnly
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(token);
                        open("");
                        notify("个人恢复码已复制");
                      })
                    }
                  >
                    复制个人恢复码
                  </button>
                </details>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      confirm(
                        "清除本机登录？请先保存个人恢复码。仅用邀请码重新加入会生成新身份。",
                      )
                    )
                      run(async () => {
                        let pending;
                        try {
                          pending = await sharingList.forgetServer?.();
                        } finally {
                          logout();
                        }
                        if (pending)
                          notify("离线 · " + pending + " 项更改待同步", "info");
                      });
                  }}
                >
                  清除本机登录
                </button>
              </>
            )}
            {["添加摊位", "编辑摊位"].includes(modal) && (
              <>
                <Field
                  name="name"
                  label="社团名"
                  value={editing?.name || prefill?.name}
                  required
                />
                <BoothLocation
                  event={t.event}
                  day={day}
                  editing={editing}
                  prefill={prefill}
                />
                <Field
                  name="socialUrl"
                  type="url"
                  label="社交主页"
                  placeholder="https://x.com/…"
                  value={editing?.socialUrl}
                />
                <details className="optional-links" open={!!editing}>
                  <summary>品书和目录链接（选填）</summary>
                  <Field
                    name="circleUrl"
                    type="url"
                    label="Circle.ms 详情链接"
                    value={editing?.circleUrl}
                  />
                  <Field
                    name="menuUrl"
                    type="url"
                    label="品书原帖链接"
                    value={editing?.menuUrl}
                  />
                  {(!isLocal ||
                    !editing?.imageUrl ||
                    /^https?:/.test(editing.imageUrl)) && (
                    <Field
                      name="imageUrl"
                      type="url"
                      label="品书图片链接"
                      placeholder="https://…"
                      value={editing?.imageUrl}
                    />
                  )}
                </details>
                <label>
                  采购备注
                  <textarea name="note" defaultValue={editing?.note} rows="3" />
                </label>
                {isLocal && linked(editing) ? (
                  <small>请在摊位详情中修改 Circle.ms 收藏。</small>
                ) : (
                  <label className="check">
                    <input
                      type="checkbox"
                      name="marked"
                      defaultChecked={editing?.marked ?? true}
                    />
                    星标并纳入品书同步
                  </label>
                )}
                <small>
                  {c109(t.event)
                    ? "按 C109 桌号自动匹配展馆，区分 A 和 a。未匹配的记录只显示在列表里。"
                    : "请填写展馆和摊位号。"}
                </small>
                {editing && (
                  <button
                    className="danger"
                    type="button"
                    onClick={() =>
                      remove(
                        "booths/" + b.id,
                        "删除该摊位和关联的所有购买记录？",
                      )
                    }
                  >
                    <Trash2 />
                    删除摊位
                  </button>
                )}
              </>
            )}
            {["标记本地社团", "修改 Circle 收藏"].includes(modal) && b && (
              <CircleEdit
                b={officialEdit || b}
                onEdit={() => {
                  edited.current = true;
                }}
              />
            )}
            {modal === "摊位详情" && b && (
              <>
                {directoryDetail && (
                  <DirectoryNeighbors
                    order={detailOrder}
                    selected={b.id}
                    booths={t.booths}
                    feed={feed}
                    online={onlineDirectory}
                    cached={cachedDirectory}
                    onOpen={(v, ids) => {
                      if (dialog.current?.querySelector(".inline-note textarea")) return;
                      setDetailOrder({ ...detailOrder, ids });
                      directoryOpen(v);
                    }}
                  />
                )}
                <div className="detail">
                  <Art b={b} standalone />
                  <div className="grow">
                    <h3>{b.name}</h3>
                    {updating?.id === b.id && !updating.signal.aborted && (
                      <small role="status">{tr("正在更新")}</small>
                    )}
                    <small>
                      {!b.corporate && `Day ${b.day} · `}{b.hall} {b.space}
                    </small>
                  </div>
                  {viewGit || b.mapOnly ? (
                    <small>{b.owners?.join(" · ")}</small>
                  ) : (
                    <button type="button" onClick={() => need("编辑摊位")}>
                      <Pencil />
                      编辑
                    </button>
                  )}
                </div>
                {refreshDetail && cutFailure === b.id && (
                  <button type="button" className="flat" onClick={() => retryDetailCut(n => n + 1)}>
                    {tr("社团头图")} · {tr("加载失败")} · {tr("重试")}
                  </button>
                )}
                <SocialLinks b={socialCard(b)} includeMenu includeCircle>
                  {c109(t.event) && !b.corporate && (
                    <button
                      type="button"
                      className="mr-refresh-links"
                      disabled={!canInspect || !resolveSpace(b.space, b.day) || (updating?.id === b.id && !updating.signal.aborted)}
                      onClick={() => setSocialRefresh((n) => n + 1)}
                    >
                      <RefreshCw />
                      {tr("刷新链接")}
                    </button>
                  )}
                </SocialLinks>
                {c109(t.event) && !b.corporate && (!canInspect || !resolveSpace(b.space, b.day)) && (
                  <small role="status">{tr(!canInspect
                    ? "需要联网并连接 Circle.ms 目录。"
                    : "请先核对参展日期和摊位号。")}</small>
                )}
                {canInspect && socialFailure?.id === b.id && (
                  <small role="status">
                    {socialFailure.stage === "timeout"
                      ? tr("社交链接查找超时。可点「刷新链接」重试，或在本地设置 → 服务连接调整超时。")
                      : socialFailure.stage === "cross"
                        ? tr("官网链接已保留，跨平台补全暂不可用")
                        : tr("未能核对官网链接，请重试")}
                  </small>
                )}
                {!b.mapOnly && (
                  <>
                    {mapEntries.get(b.id)?.some((item) => item[personalOrder]) && <small>{tr("队伍进度")}</small>}
                    {progressControl(b)}
                  </>
                )}
                {(!isLocal || mapEntries.get(b.id)?.length > 1) && (
                  <BoothOrder booth={b} rows={mapEntries.get(b.id)} />
                )}
                <div className="sectiontitle">
                  <strong>购买需求</strong>
                  {canBuy && (
                    <button
                      className="flat"
                      type="button"
                      data-add-item=""
                      onClick={() => addItem(b.id)}
                    >
                      <Plus />
                      添加物品
                    </button>
                  )}
                </div>
                {mapEntries.get(b.id)?.map((i) => purchase(i, b))}
                {error && <p role="alert">{tr(error)}</p>}
                {teamButton(b)}
                {b.author && (
                  <small>
                    {tr("作者")} {b.author}
                  </small>
                )}
                {b.genre && (
                  <small>
                    {tr("题材")} {b.genre}
                  </small>
                )}
                {!viewGit && !b.mapOnly && (
                  <div className="links">
                    <button type="button" onClick={() => star(b)}>
                      <Star fill={b.marked ? "#ffbe3a" : "none"} />
                      {isLocal && linked(b)
                        ? b.marked
                          ? "取消 Circle.ms 收藏"
                          : "收藏到 Circle.ms"
                        : b.marked
                          ? "取消星标"
                          : b.corporate
                            ? "星标企业"
                            : "星标社团"}
                    </button>
                    <button
                      type="button"
                      onClick={() => open("查找该社团品书")}
                    >
                      查找品书
                    </button>
                  </div>
                )}
                {b.mapOnly ? b.note && <p className="memo">{b.note}</p> : boothNote(b)}
                {isLocal && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!b.priority}
                      onChange={(e) =>
                        mutate(
                          "booths/" + b.id,
                          "PATCH",
                          { priority: e.target.checked ? 1 : 0 },
                          modal,
                        )
                      }
                    />
                    优先前往
                  </label>
                )}
                {isLocal && (
                  <button
                    type="button"
                    className="edit-circle"
                    onClick={() => favorite(b)}
                  >
                    <span style={{ background: swatches[b.color] }}>
                      {b.color}
                    </span>
                    {linked(b) ? "修改 Circle 备注和颜色" : "标记颜色和备注"}{" "}
                    <Pencil size={14} />
                    {b.circleDirty && (
                      <small>
                        {tr(
                          b.syncing
                            ? "正在同步"
                            : favorites.errorFor(b)
                              ? "同步失败"
                              : "待同步",
                        )}
                      </small>
                    )}
                  </button>
                )}
                {isLocal && canBrowse && b.syncError && (
                  <div
            className={
              page === 3 && canBrowse && !favorites.failed.length
                ? "favorite-status toast directory-sync"
                : "favorite-status"
            }
            role="status"
          >
                    <span>{tr(b.syncError)}</span>
                    <button type="button" onClick={() => favorites.retry(b.id)}>
                      重试
                    </button>
                  </div>
                )}
                {b.circleNote && b.circleNote !== b.note && (
                  <small>Circle 备注　{b.circleNote}</small>
                )}
                {b.description && (
                  <details>
                    <summary>社团介绍</summary>
                    <p>{b.description}</p>
                  </details>
                )}
                <div className="links">
                  {!b.corporate && (
                    <button type="button" onClick={() => browse(b)}>
                      在社团列表查看
                    </button>
                  )}
                </div>
                {b.imageUrl && <MenuPoster b={b} />}
                <div className="links">
                  {isLocal && (
                    <button type="button" onClick={() => need("上传品书")}>
                      <Upload />
                      上传品书
                    </button>
                  )}
                  {c109(t.event) && b.corporate && !locate(b) && (
                    <CompanyMapLink b={b} />
                  )}
                  {c109(t.event) && locate(b) && (
                    <button type="button" onClick={() => showOnMap(b)}>
                      <LocateFixed />
                      在地图查看
                    </button>
                  )}
                  {t.maps?.[day] && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!team) return need("");
                        go(0);
                        search("");
                        filter(false);
                        place(true);
                        open("");
                        window.scrollTo(0, 0);
                      }}
                    >
                      <LocateFixed />
                      底图定位
                    </button>
                  )}
                </div>
              </>
            )}
            {["添加物品", "编辑物品"].includes(modal) && (
              <>
                {edit?.[personalOrder] ? (
                  <>
                    <strong>{tr("个人版")} · {edit[personalOrder].booth.name}</strong>
                    <input type="hidden" name="boothId" value={edit.boothId} />
                  </>
                ) : <label>
                  摊位
                  <select
                    name="boothId"
                    required
                    value={b?.day === day ? b.id : ""}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="" disabled>请选择摊位</option>
                    {(extra.includes(b) ? [b, ...todays] : todays).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.hall} {v.space} · {v.name}
                      </option>
                    ))}
                  </select>
                </label>}
                {companyDays.size > 1 && (
                  <label>
                    购买日期
                    <select
                      aria-label="购买日期"
                      value={day}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        date(n);
                        select(companyDays.get(n));
                      }}
                    >
                      {dayNumbers(t.event)
                        .filter((n) => companyDays.has(n))
                        .map((n) => (
                          <option key={n} value={n}>
                            Day {n} · {localDate(events[t.event].dates[n - 1])}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {!edit ? (
                  <BatchItems booth={b} options={options} />
                ) : (
                  <>
                    {" "}
                    <Field
                      label="物品名称"
                      required
                      name="name"
                      value={edit?.name}
                    />
                    <div className="fields">
                      <Field
                        label="单价（日元）"
                        required
                        type="number"
                        min="0"
                        name="price"
                        value={edit?.price ?? 0}
                      />
                      <Field
                        label="数量"
                        required
                        type="number"
                        min="1"
                        name="quantity"
                        onInput={(e) => {
                          e.currentTarget.form.elements.purchased.max =
                            e.currentTarget.value;
                        }}
                        value={edit?.quantity ?? 1}
                      />
                    </div>
                    <div className="fields">
                      <Field
                        name="limit"
                        label="限购数量"
                        type="number"
                        min="1"
                        value={edit.limit || ""}
                      />
                      <Field
                        name="purchased"
                        max={edit.quantity}
                        label="部分购入数量"
                        type="number"
                        min="0"
                        value={edit.purchased ?? ""}
                        placeholder="跟随整摊进度"
                      />
                    </div>
                    <Field
                      name="bundle"
                      label="套装说明"
                      value={edit.bundle || ""}
                    />
                  </>
                )}
                {edit && (
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      if (!edit[personalOrder]) return remove("items/" + edit.id, "删除这项购买需求？");
                      if (confirm(tr("删除这项购买需求？"))) run(async () => {
                        await writePrivateOrder(edit[personalOrder], "DELETE");
                        open("");
                      });
                    }}
                  >
                    删除物品
                  </button>
                )}
              </>
            )}
            {["地图设置", "上传品书"].includes(modal) && (
              <>
                <p>
                  {modal === "地图设置"
                    ? "替换 Day " + mapDay + " 的本地底图后，请核对各摊位的位置。"
                    : "图片仅保存在当前设备。队友可以通过共享的原帖和图片链接查看品书。"}
                </p>
                <label>
                  选择图片（最大 16 MiB）
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => {
                      const file = e.target.files[0];
                      if (file)
                        mutate(
                          modal === "地图设置"
                            ? "map?day=" + mapDay
                            : "booths/" + b.id + "/image",
                          "POST",
                          file,
                        );
                    }}
                  />
                </label>
                {modal === "地图设置" && t.maps?.[mapDay] && (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm("移除当天底图？"))
                        mutate("map?day=" + mapDay, "DELETE");
                    }}
                  >
                    恢复示意图
                  </button>
                )}
                {modal === "上传品书" && b?.imageUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm("移除品书图片？"))
                        mutate("booths/" + b.id, "PATCH", { imageUrl: "" });
                    }}
                  >
                    移除图片
                  </button>
                )}
              </>
            )}
            {modal === "导入社团目录" && (
              <>
                <p>
                  用 CSV
                  或制表符表格补充本地社团。前四列必填，后续列可留空。新记录默认不加星标，已有收藏只补缺失的资料。
                </p>
                <code>
                  社团名,天数,展馆,摊位号,社交主页,Circle.ms,品书原帖,作者,题材,简介,社团图,右侧社团图
                </code>
                <small>
                  社团图请填写图片链接，也可以在 Circle.ms
                  面板单独导入本地图包。
                </small>
                <label className="picker">
                  选择目录文件
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt"
                    onChange={(e) => {
                      const f = e.target.files[0],
                        field = e.target.form.elements.raw;
                      if (f)
                        run(async () => {
                          field.value = await f.text();
                        });
                    }}
                  />
                </label>
                <textarea
                  aria-label="社团目录"
                  required
                  name="raw"
                  rows="6"
                  placeholder="社团名,1,东1,ア16a"
                />
                {c109(t.event) && (
                  <button type="button" onClick={() => open("Circle.ms")}>
                    从 Circle.ms 导入官方收藏
                  </button>
                )}
              </>
            )}
            {modal === "批量导入" && (
              <>
                <p>
                  按模板粘贴 CSV
                  或表格。后面三列链接可省略，导入的摊位将自动星标。
                </p>
                <code>社团名,天数,展馆,摊位号,社交主页,Circle.ms,品书原帖</code>
                <textarea required name="raw" placeholder="白夜,1,东1,カ-23a" />
              </>
            )}
            {error && modal !== "摊位详情" && <p role="alert">{tr(error)}</p>}
            {modal === "添加物品" && !privateTarget && (b?.mapOnly || personalMap) && (
              <small className="order-team-hint">
                <Users size={15} />{tr("此摊位的购买需求会同步到队伍")}
              </small>
            )}
            {modal === "添加物品" && canShare && b && (
              <small className="order-team-hint">
                <Users size={15} />
                <span>
                  {linkedTeam.name} ·{" "}
                  {sharingList.shared(b)
                    ? "此摊位的购买需求会同步到队伍"
                    : "选择分享会同步你在这个摊位的全部购买需求。"}
                </span>
              </small>
            )}
            {privateTarget && (
              <button type="submit" className="share-order" value="personal-order">
                {tr("保存到个人清单")}
              </button>
            )}
            {form && (
              <button type="submit" className="primary">
                {busy
                  ? "保存中…"
                  : modal === "添加物品"
                    ? personalMap
                      ? tr("保存到队伍清单")
                      : offerShare
                      ? "保存到个人清单"
                      : "全部添加到清单"
                    : modal.includes("队伍") || modal === "恢复个人身份" || modal === "连接 GitHub"
                      ? tr(modal)
                      : "保存"}
              </button>
            )}
            {modal === "添加摊位" && canBuy && (
              <button
                className="continue-order"
                type="submit"
                value="continue-order"
              >
                <Plus />
                保存并添加物品
              </button>
            )}
            {offerShare && (
              <button type="submit" className="share-order" value="share-order">
                <Users />
                保存并分享给队伍
              </button>
            )}
          </fieldset>
        </form>
      </dialog>
      {!modal && upgradeNotice}
      <div role="status" aria-atomic="true">
        {!upgradeBlocked && busy && !modal && (
          <div className="toast">正在保存…</div>
        )}
        {!upgradeBlocked && notice && !busy && (
          <div className="toast">
            {notice.kind === "error" ? (
              <CircleAlert />
            ) : notice.kind === "info" ? (
              <Info />
            ) : (
              <CheckCircle2 />
            )}
            {tr(notice.msg)}
          </div>
        )}
      </div>
    </>
  );
}
if (
  shortcut ||
  (activeEvent() === "C110" && !location.search.includes("event="))
) {
  const url = new URL(location.href);
  url.searchParams.delete("open");
  url.searchParams.set("event", activeEvent());
  history.replaceState(null, "", url);
}
if (mobile) document.documentElement.classList.add("native");
applyAppearance();
Promise.all([configure(), prepareLanguage()]).then(() => {
  globalThis.cmcompCount?.("frontendReady");
  createRoot(document.getElementById("root")).render(
    <ImagePreview>
      <App />
    </ImagePreview>,
  );
});
