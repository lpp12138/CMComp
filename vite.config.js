import { languagePlugin } from "./scripts/ui-language.mjs";
import { translationChunks } from "./scripts/translation-chunks.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const native = (mode) => mode === "mobile" || mode === "windows";
export default ({ mode }) => ({
  build: {
    copyPublicDir: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: true,
          // Claim static data and React first so shared dependencies stay
          // outside the application chunk. Keep native sessions lazy.
          groups: [
            { name: "venue-data", priority: 2, test: /\/src\/[^/]+\.json$/ },
            {
              name: "react",
              priority: 1,
              test: /\/node_modules\/(react|react-dom|scheduler|lucide-react)\//,
            },
            {
              name: "core",
              // Keep map controls and cache readers with their UI. Leave chat-only
              // modules to the dynamic assistant and OCR entries.
              test: /^(?!.*\/node_modules\/).*\/(src|agent)\/(?!liveCardLayout|detailLog|useOrderView|useVisibleCuts|useDeskPreview|nearbyPurchase|useWalkingRoute|precacheDirectory|useCompanies|companyCache|nativeSession|windowsSession|mobileCatalog|agentChat|chatMemory|chatMenuReader|assistantPrompt|preferenceCuts)[^/]+\.js$/,
            },
          ],
        },
      },
    },
  },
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
    translationChunks(),
    {
      name: "public-app-assets",
      apply: "build",
      generateBundle() {
        // Only ship application assets. Older installs may have private catalog images.
        for (const fileName of [
          "icon-180.png",
          "icon-192.png",
          "icon-512.png",
          "logo.svg",
          "maskable-512.png",
          "sw.js",
        ]) {
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(
              new URL("./public/" + fileName, import.meta.url),
            ),
          });
        }
      },
    },
    {
      // These are browser-only builds, so React Server Component boundaries
      // in Lucide's icon modules don't apply.
      name: "lucide-client-directive",
      apply: "build",
      transform: {
        filter: {
          id: /\/node_modules\/lucide-react\/dist\/esm\/(Icon|context)\.mjs$/,
        },
        handler(code) {
          return code.replace(/^"use client";$/m, "");
        },
      },
    },
    native(mode) && {
      name: "catalog-reader",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "catalog-reader.js",
          source: readFileSync(
            new URL("./output/catalog-reader.js", import.meta.url),
          ),
        });
      },
    },
    !native(mode) && {
      name: "omit-mobile-reader",
      resolveId(id) {
        if (id === "virtual:native-session" || id === "virtual:mobile-reader")
          return "\0omit-reader";
      },
      load(id) {
        if (id === "\0omit-reader")
          return "export const runCatalog = undefined; export default undefined";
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
