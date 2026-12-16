import messages from "./messages.json" with { type: "json" };
export const languageNames = {
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  ja: "日本語",
  en: "English",
  ko: "한국어",
};
export function chooseLanguage(pref, system) {
  if (Object.hasOwn(languageNames, pref)) return pref;
  if (/^zh-(TW|HK|MO|Hant)/i.test(system)) return "zh-TW";
  if (/^ja/i.test(system)) return "ja";
  if (/^ko(?:[-_]|$)/i.test(system)) return "ko";
  if (/^en/i.test(system)) return "en";
  return "zh-CN";
}
export let language, locale;
let col;
export function syncLanguage() {
  const stored = globalThis.localStorage?.["cmcomp.lang"];
  const preference = Object.hasOwn(languageNames, stored) ? stored : "auto";
  language = chooseLanguage(preference, globalThis.navigator?.language);
  locale = { ja: "ja-JP", en: "en-US", ko: "ko-KR" }[language] ?? language;
  col = { "zh-TW": 2, ja: 1, en: 0, ko: 3 }[language];
  return { preference, language };
}
syncLanguage();
export function tr(value) {
  if (col == null || typeof value !== "string") return value;
  const key = value.trim();
  const text = messages[key]?.[col];
  return text ? value.replace(key, () => text) : value;
}
export function localDate(date) {
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  }).format(new Date(date + "T12:00:00+09:00"));
}

export function wikiUrl(page = "Home", lang = language) {
  const suffix =
    { "zh-TW": "-zh-Hant", ja: "-ja", en: "-en", ko: "-en" }[lang] ?? "";
  return "https://github.com/lpp12138/CMComp/wiki/" + page + suffix;
}
