import { rm } from "node:fs/promises";
for (const path of [
  "dist",
  "output/pages",
  "output/windows",
  "output/mobile",
  "output/mobile-reader.js",
  "output/catalog-reader.js",
  ".cache",
  "node_modules/.vite",
  "node_modules/.vite-temp",
])
  await rm(new URL(path, import.meta.url), { recursive: true, force: true });
