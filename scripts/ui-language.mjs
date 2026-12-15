// Translate only labels authored by the application. Values entered by users,
// official titles, IDs, form values and internal state stay untouched.
import { parse } from "@babel/parser";
import MagicString from "magic-string";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const han = /[\u3400-\u9fff]/;
const attrs = new Set([
  "title",
  "aria-label",
  "placeholder",
  "label",
  "alt",
  "aria-description",
]);
const collect = new Set();
export function formatUI(code, id) {
  const ast = parse(code, {
    sourceType: "module",
    plugins: ["jsx", "importAttributes"],
  });
  const out = new MagicString(code);
  let changed = false;
  function walk(n, parent, key, ui = false) {
    if (!n?.type) return;
    if (n.type === "JSXText" || n.type === "StringLiteral") {
      const value = n.value.replace(/\s*\n\s*/g, "").trim();
      if (
        ["简体中文", "繁體中文", "日本語"].includes(value) ||
        value.startsWith("你是 ")
      )
        return;
      if (!han.test(value) || value.length > 260) return;
      if (!/^(?:.*[\{\}].*|.*\n.*)$/u.test(value)) collect.add(value);
      if (!id.endsWith(".jsx")) return;
      const text = n.type === "JSXText",
        attr = parent.type === "JSXAttribute";
      if (!text && !(attr && attrs.has(parent.name.name)) && !ui) return;
      const raw = code.slice(n.start, n.end);
      const replacement = text ? JSON.stringify(value) : raw;
      const expr = "__ui(" + replacement + ")";
      out.overwrite(n.start, n.end, text || attr ? "{" + expr + "}" : expr);
      changed = true;
      return;
    }
    for (const [k, v] of Object.entries(n)) {
      let display = false;
      if (n.type === "JSXExpressionContainer")
        display = parent.type !== "JSXAttribute" || attrs.has(parent.name.name);
      if (
        ui &&
        [
          "ConditionalExpression",
          "LogicalExpression",
          "BinaryExpression",
        ].includes(n.type)
      )
        display =
          n.type === "ConditionalExpression"
            ? k !== "test"
            : n.type === "LogicalExpression"
              ? k === "right"
              : n.operator === "+";
      if (
        n.type === "CallExpression" &&
        ["alert", "confirm", "prompt"].includes(n.callee.name) &&
        k === "arguments"
      )
        display = true;
      if (Array.isArray(v)) v.forEach((child) => walk(child, n, k, display));
      else if (v?.type) walk(v, n, k, display);
    }
  }
  walk(ast.program);
  if (changed) {
    out.prepend('import {tr as __ui} from "./i18n.js";\n');
    return { code: out.toString(), map: out.generateMap({ hires: true }) };
  }
}
export const languagePlugin = {
  name: "cmcomp-language",
  enforce: "pre",
  transform(code, id) {
    if (/\/src\/[^/]+\.jsx$/.test(id)) return formatUI(code, id);
  },
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const name of readdirSync("src").filter(
    (n) =>
      /\.jsx?$/.test(n) &&
      !["i18n.js", "planner.js", "sw.js", "sheetsMacro.js"].includes(n),
  )) {
    const path = resolve("src", name);
    formatUI(readFileSync(path, "utf8"), path);
  }
  formatUI(readFileSync("server.mjs", "utf8"), "server.mjs");
  console.log(JSON.stringify([...collect].sort((a, b) => a.length - b.length)));
}
