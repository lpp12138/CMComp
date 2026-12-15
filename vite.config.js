import { languagePlugin } from "./scripts/ui-language.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const native = (mode) => mode === "mobile" || mode === "windows";
export default ({ mode }) => ({
  resolve: {
    alias: native(mode)
      ? {
          "virtual:native-session": fileURLToPath(
            new URL(
              mode === "windows"
                ? "./src/windowsSession.js"
                : "./src/nativeSession.js",
              import.meta.url,
            ),
          ),
          "virtual:mobile-reader": fileURLToPath(
            new URL("./output/mobile-reader.js", import.meta.url),
          ),
        }
      : {},
  },
  plugins: [
    languagePlugin,
    !native(mode) && {
      name: "omit-mobile-reader",
      resolveId(id) {
        if (id === "virtual:native-session") return "\0omit-reader";
      },
      load(id) {
        if (id === "\0omit-reader")
          return "export const runCatalog = undefined";
      },
    },
    !native(mode) && {
      name: "offline-buyer",
      apply: "build",
      generateBundle(_, bundle) {
        const files = [
          "index.html",
          ...Object.keys(bundle).filter((k) => k.startsWith("assets/")),
          ...readdirSync("public"),
        ];
        const shell = [...new Set(files)];
        const worker = readFileSync("src/sw.js", "utf8").replace(
          "__SHELL__",
          JSON.stringify(shell),
        );
        const hash = createHash("sha256")
          .update(worker)
          .update(readFileSync("index.html"));
        for (const file of readdirSync("public"))
          hash.update(readFileSync("public/" + file));
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: worker.replace(
            "__BUILD__",
            JSON.stringify(hash.digest("hex").slice(0, 12)),
          ),
        });
      },
    },
  ],
  server: {
    proxy: {
      "/media": "http://127.0.0.1:4318",
      "/api": "http://127.0.0.1:4318",
    },
  },
});
