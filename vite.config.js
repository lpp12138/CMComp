import { languagePlugin } from "./scripts/ui-language.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
export default {
  plugins: [
    languagePlugin,
    {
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
};
