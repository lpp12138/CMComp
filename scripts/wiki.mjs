// Run node scripts/wiki.mjs to check links, or pass a checked-out Wiki directory to export.
// This command only writes files. Review the Wiki diff before committing.
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { languageNames, wikiUrl } from "../src/i18n.js";

const root = fileURLToPath(new URL("../docs/wiki/", import.meta.url));
const out = process.argv[2];
const repo = "https://github.com/lpp12138/CMComp";
const folders = {
  "zh-CN": "",
  "zh-TW": "zh-Hant",
  en: "en",
  ja: "ja",
  ko: "ko",
};
const languages = Object.keys(folders);
const pages = [
  "Home",
  "Getting-Started",
  "Catalog",
  "Team",
  "Apps-Script",
  "Shopping",
  "Offline",
  "Assistant",
  "MCP",
  "Troubleshooting",
];
const files = new Map();
const sidebar = [];
const notices = {
  ko: "다른 주제는 영어 가이드에서 확인하세요.",
  "zh-CN":
    "指南以公开网页版和 release-11 为准。标为「新版预览」的操作还未发布。",
  "zh-TW":
    "指南以公開網頁版和 release-11 為準。標示「新版預覽」的操作尚未發布。",
  ja: "公開ウェブ版と release-11 を対象にしています。プレビューと記載した機能は未公開です。",
  en: "This guide covers the public web app and release-11. Features marked as previews are not yet released.",
};
for (const lang of languages) {
  const folder = folders[lang];
  const dir = join(root, folder);
  const topics = pages.filter(
    (page) => lang !== "ko" || wikiUrl(page, lang) !== wikiUrl(page, "en"),
  );
  if (
    readdirSync(dir).filter((f) => f.endsWith(".md")).length !== topics.length
  )
    throw Error("Page count mismatch in " + dir);
  for (const page of topics) {
    const path = join(dir, page + ".md");
    files.set(path, { page, lang, url: wikiUrl(page, lang) });
  }
  const links = topics.map((page) => {
    const heading = readFileSync(join(dir, page + ".md"), "utf8")
      .split("\n")[0]
      .replace(/^# /, "");
    return "- [" + heading + "](" + wikiUrl(page, lang) + ")";
  });
  sidebar.push(
    "<details>\n<summary>" +
      languageNames[lang] +
      "</summary>\n\n" +
      links.join("\n") +
      "\n\n</details>",
  );
}
function write(name, content) {
  if (out) writeFileSync(join(out, name + ".md"), content);
}
const maintenance = resolve(root, "../maintenance.md");
const anchors = readFileSync(maintenance, "utf8")
  .split("\n")
  .filter((l) => l.startsWith("#"))
  .map((l) => l.replace(/^#+ /, "").toLowerCase().replaceAll(" ", "-"));
for (const [path, { page, lang, url }] of files) {
  const dir = dirname(path);
  const source = readFileSync(path, "utf8");
  const nav = languages
    .filter((id) => files.has(join(root, folders[id], page + ".md")))
    .map((id) =>
      id === lang
        ? "**" + languageNames[id] + "**"
        : "[" + languageNames[id] + "](" + wikiUrl(page, id) + ")",
    )
    .join(" · ");
  let body = source
    .replace(/\]\(([^)]+)\)/g, (match, href) => {
      if (href.startsWith("https://")) return match;
      const [file, anchor] = href.split("#");
      const target = resolve(dir, file);
      if (target === resolve(root, "../../README.md")) return "](" + repo + ")";
      if (target === maintenance && anchors.includes(anchor))
        return (
          "](" + repo + "/blob/release/docs/maintenance.md#" + anchor + ")"
        );
      const entry = files.get(target);
      if (!entry || entry.lang !== lang || anchor)
        throw Error(path + " → " + href);
      return "](" + entry.url + ")";
    })
    .replace(/src="([^"]+)"/g, (_, src) => {
      const image = join(dir, src);
      const name = relative(root, image).replaceAll("\\", "/");
      if (!src.startsWith("images/") || !existsSync(image)) throw Error(image);
      if (out) {
        mkdirSync(dirname(join(out, name)), { recursive: true });
        copyFileSync(image, join(out, name));
      }
      return (
        'src="https://raw.githubusercontent.com/wiki/lpp12138/CMComp/' +
        name +
        '"'
      );
    });
  const top = page === "Home" ? nav + "\n\n" + notices[lang] : nav;
  body = body.replace(/^(# .+\n)/, "$1\n" + top + "\n");
  write(url.split("/").pop(), body);
}
write(
  "_Sidebar",
  "**[CMComp Web](https://lpp12138.github.io/CMComp/)** · [App](" +
    repo +
    "/releases/latest)\n\n" +
    sidebar.join("\n\n") +
    "\n",
);
console.log(files.size + " Wiki pages checked");
