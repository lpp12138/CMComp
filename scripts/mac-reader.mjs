import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { windowDirectory } from "../agent/macDirectory.js";
import { reader } from "./mobile-reader.mjs";
import { macSocialScript } from "../agent/xpage.mjs";
const resources = process.argv[2];
await writeFile(
  join(resources, "catalog-reader.js"),
  reader.script +
    "\n(" +
    windowDirectory.toString() +
    ")(input);\nreturn JSON.parse(JSON.stringify(await read(input)));",
);
await writeFile(join(resources, "social-reader.js"), macSocialScript());
