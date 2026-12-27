import { tr } from "./i18n.js";
import { teamEndpoint } from "./teamEndpoint.js";
import { eventKey, activeEvent, dayNumbers } from "./events.js";
import { pages } from "./runtime.js";
import Papa from "papaparse";
import { personalApi } from "./personal.js";
export const local = "personal";
let defaultRoot, runtimeTemplate;
export function googleTemplateUrl() {
  for (const value of [
    runtimeTemplate,
    import.meta.env?.VITE_GOOGLE_TEMPLATE_URL,
  ]) {
    if (typeof value !== "string") continue;
    const url = URL.parse(value.trim());
    if (url?.origin !== "https://docs.google.com") continue;
    const id = url.pathname.match(
      /^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/(?:edit|view|copy|preview))?\/?$/,
    )?.[1];
    if (!id) continue;
    const copy = new URL("/spreadsheets/d/" + id + "/copy", url.origin);
    const resource = url.searchParams.get("resourcekey");
    if (resource) copy.searchParams.set("resourcekey", resource);
    return copy.href;
  }
  return "";
}
export function googleClientId() {
  return localStorage["cmcomp.client"]?.trim() || "";
}
export async function configure() {
  if (pages) return;
  try {
    const config = await (
      await fetch("/api/config", { signal: AbortSignal.timeout(2500) })
    ).json();
    defaultRoot = config.teamServer;
    runtimeTemplate = config.googleTemplateUrl;
  } catch {
    defaultRoot = "";
  }
}
export function teamRoot() {
  return localStorage[eventKey("cmcomp.server")] ?? defaultRoot ?? "";
}
export function normalizeServer(url) {
  return teamEndpoint(url.trim());
}
export async function api(
  path,
  method = "GET",
  data,
  token = localStorage[eventKey("cmcomp.token")],
  root = teamRoot(),
  confirmed,
) {
  if (token === local) return personalApi(path, method, data);
  const privateList = path === "personal" || path.startsWith("personal?");
  const res = await fetch(teamEndpoint(root) + "/api/" + path, {
    signal: AbortSignal.timeout(45000),
    method,
    headers: {
      ...(privateList && { Accept: "application/json; history=1" }),
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(confirmed ? { "X-CMComp-Ack": confirmed } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  }).catch(() => {
    throw Object.assign(Error("无法连接队伍服务器，请检查网址和网络"), {
      retryable: true,
    });
  });
  const value = await res.json().catch(() => {
    throw Object.assign(Error("该网址没有可用的队伍服务"), {
      status: res.status,
      retryable: res.ok || res.status === 429 || res.status >= 500,
      incomplete: true,
    });
  });
  if (!res.ok)
    throw Object.assign(new Error(value?.error || "操作失败"), {
      status: res.status,
      reason: value?.reason,
      retryable: res.status === 429 || res.status >= 500,
    });
  if (privateList) {
    const instance = res.headers?.get("X-CMComp-Instance");
    if (instance && value) value.instance = instance;
  }
  return value;
}
export const yen = (n) =>
  Number.isSafeInteger(n) ? "¥" + n.toLocaleString("ja-JP") : tr("金额超限");
export function parseRows(text, catalog = false, event = activeEvent()) {
  const days = dayNumbers(event).map(String);
  const { data, errors } = Papa.parse(text.trim(), {
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", "\t"],
  });
  if (errors.length || !data.length)
    throw Error("请按模板使用逗号或制表符分隔各列");
  if (data[0][0] === "Header" && data[0][1] === "ComicMarketCD-ROMCatalog")
    throw Error("这是官方收藏文件，请从 Circle.ms 面板导入。");
  if (
    /^(name|circle name|社团名|社團名|サークル名|서클명)$/i.test(data[0][0].trim()) &&
    /^(day|天数|天數|参加日|日目|日付|참가일)$/i.test(data[0][1]?.trim())
  )
    data.shift();
  return data.map(
    (
      [
        name,
        day,
        hall,
        space,
        socialUrl = "",
        circleUrl = "",
        menuUrl = "",
        author = "",
        genre = "",
        description = "",
        thumbnailUrl = "",
        secondThumbnailUrl = "",
      ],
      i,
    ) => {
      if (
        !name?.trim() ||
        !days.includes(day?.trim()) ||
        !hall?.trim() ||
        !space?.trim()
      )
        throw Error("第 " + (i + 1) + " 条数据缺少名称、天数、展馆或摊位号");
      return {
        name: name.trim(),
        day: +day,
        hall: hall.replace("東", "东").trim(),
        space: space.trim(),
        socialUrl: socialUrl.trim(),
        circleUrl: circleUrl.trim(),
        menuUrl: menuUrl.trim(),
        marked: !catalog,
        ...(catalog
          ? {
              author,
              genre,
              description,
              thumbnailUrl,
              secondThumbnailUrl,
              catalog: true,
            }
          : {}),
      };
    },
  );
}
