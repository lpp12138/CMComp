import { catalogSearchUrl } from "../src/directoryUrl.js";
import { readCompanies } from "../agent/companyReader.mjs";
import { matches, editor } from "../agent/catalogEditor.js";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extensionManifest } from "./extension-config.mjs";
import {
  mapRequest,
  mapTiles,
  parseCard,
  directoryPaint,
  directorySize,
  readCards,
  catalogPanel,
} from "../agent/webcatalog.mjs";

import { extensionScript } from "../agent/xpage.mjs";
const dir = new URL("../output/CMComp-X/", import.meta.url);
await mkdir(dir, { recursive: true });
const localEnv = new URL("../.env.local", import.meta.url);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);
await writeFile(
  new URL("manifest.json", dir),
  JSON.stringify(extensionManifest(process.env), null, 2) + "\n",
);
for (const file of ["worker.js", "connect.html", "connect.js"])
  await copyFile(
    new URL("../extension/" + file, import.meta.url),
    new URL(file, dir),
  );
await writeFile(new URL("reader.js", dir), extensionScript());

const catalog = await readFile(
  new URL("../extension/catalog.js", import.meta.url),
  "utf8",
);
await writeFile(
  new URL("catalog.js", dir),
  [
    catalogSearchUrl.toString(),
    matches.toString(),
    editor.toString(),
    mapRequest.toString(),
    mapTiles.toString(),
    parseCard.toString(),
    directoryPaint.toString(),
    "const directorySize = " + directorySize + ";",
    readCards.toString(),
    readCompanies.toString(),
    catalogPanel.toString(),
    catalog,
  ].join("\n"),
);
