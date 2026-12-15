import { rm } from "node:fs/promises";
for (const path of [
  "dist",
  "output/pages",
  ".cache",
  "node_modules/.vite",
  "node_modules/.vite-temp",
])
  await rm(path, { recursive: true, force: true });
