import { loaders, messages } from "./translationData.js";
export const languageNames = {
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  ja: "日本語",
  en: "English",
  ko: "한국어",
};
function browserLanguages() {
  const browser = globalThis.navigator;
  return browser?.languages?.length ? browser.languages : browser?.language;
}
export function chooseLanguage(pref, system = browserLanguages()) {
  if (Object.hasOwn(languageNames, pref)) return pref;
  for (const tag of Array.isArray(system) ? system : [system]) {
    if (typeof tag !== "string") continue;
    const [base, variant] = tag.toLowerCase().split(/[-_]/);
    if (base === "zh")
      return ["tw", "hk", "mo", "hant"].includes(variant) ? "zh-TW" : "zh-CN";
    if (Object.hasOwn(languageNames, base)) return base;
  }
  return "zh-CN";
}
export let language, locale;
const columns = { "zh-TW": 2, ja: 1, en: 0, ko: 3 };
let col;
const loaded = [];
function preferenceFromStorage() {
  const stored = globalThis.localStorage?.["cmcomp.lang"];
  return Object.hasOwn(languageNames, stored) ? stored : "auto";
}
export async function prepareLanguage() {
  const next = columns[chooseLanguage(preferenceFromStorage())];
  if (!loaders[next] || loaded[next]) return;
  try {
    loaded[next] = (await loaders[next]()).default;
  } catch (error) {
    console.warn("Translation load failed", error);
  }
  // A new preference may have arrived while the chunk was loading.
  if (next !== columns[chooseLanguage(preferenceFromStorage())])
    await prepareLanguage();
}
export function syncLanguage() {
  const preference = preferenceFromStorage();
  language = chooseLanguage(preference);
  if (loaders[columns[language]] && !loaded[columns[language]]) language = "zh-CN";
  locale = { ja: "ja-JP", en: "en-US", ko: "ko-KR" }[language] ?? language;
  col = columns[language];
  return { preference, language };
}
syncLanguage();
export function tr(value) {
  return translate(value, col);
}
export function translateFor(value, lang) {
  return translate(value, columns[lang]);
}
function translate(value, col) {
  if (col == null || typeof value !== "string") return value;
  const key = value.trim();
  const text = loaded[col]?.[key] ?? messages[key]?.[col];
  return text ? value.replace(key, () => text) : value;
}
export function localDate(date) {
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  }).format(new Date(date + "T12:00:00+09:00"));
}

// The exporter needs canonical URLs even for languages awaiting publication.
export function wikiPageUrl(page, lang) {
  const suffix =
    { "zh-TW": "-zh-Hant", ja: "-ja", en: "-en", ko: "-ko" }[lang] ?? "";
  return "https://github.com/lpp12138/CMComp/wiki/" + page + suffix;
}

export function wikiUrl(page = "Home", lang = language) {
  // Remove the Korean fallback once the -ko pages are live on GitHub Wiki.
  return wikiPageUrl(page, lang === "ko" ? "en" : lang);
}
