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
import { languageNames, wikiPageUrl } from "../src/i18n.js";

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
for (const lang of languages) {
  const folder = folders[lang];
  const dir = join(root, folder);
  if (readdirSync(dir).filter((f) => f.endsWith(".md")).length !== pages.length)
    throw Error("Page count mismatch in " + dir);
  for (const page of pages) {
    const path = join(dir, page + ".md");
    files.set(path, { page, lang, url: wikiPageUrl(page, lang) });
  }
  const links = pages.map((page) => {
    const heading = readFileSync(join(dir, page + ".md"), "utf8")
      .split("\n")[0]
      .replace(/^# /, "");
    return "- [" + heading + "](" + wikiPageUrl(page, lang) + ")";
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
function hasHeading(path, anchor) {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => /^#{1,6} /.test(line))
    .some(
      (line) =>
        line
          .replace(/^#+ /, "")
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
          .replaceAll(" ", "-") === decodeURIComponent(anchor),
    );
}
for (const [path, { page, lang, url }] of files) {
  const dir = dirname(path);
  const source = readFileSync(path, "utf8");
  const nav = languages
    .map((id) =>
      id === lang
        ? "**" + languageNames[id] + "**"
        : "[" + languageNames[id] + "](" + wikiPageUrl(page, id) + ")",
    )
    .join(" · ");
  let body = source
    .replace(/\]\(([^)]+)\)/g, (match, href) => {
      if (href.startsWith("https://")) return match;
      const [file, anchor] = href.split("#");
      const target = file ? resolve(dir, file) : path;
      if (target === resolve(root, "../../README.md")) return "](" + repo + ")";
      const readme = "README." + (folders[lang] || lang) + ".md";
      if (target === resolve(root, "../../" + readme) && existsSync(target))
        return "](" + repo + "/blob/release/" + readme + ")";
      if (target === maintenance && hasHeading(maintenance, anchor))
        return (
          "](" + repo + "/blob/release/docs/maintenance.md#" + anchor + ")"
        );
      const entry = files.get(target);
      if (
        !entry ||
        entry.lang !== lang ||
        (anchor && !hasHeading(target, anchor))
      )
        throw Error(path + " → " + href);
      return file
        ? "](" + entry.url + (anchor ? "#" + anchor : "") + ")"
        : match;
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
  body = body.replace(/^(# .+\n)/, "$1\n" + nav + "\n");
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
