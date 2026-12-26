import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = (file) =>
  fileURLToPath(new URL("../src/" + file, import.meta.url));
const langs = ["en", "ja", "zh-TW", "ko"];
const ids = langs.map((lang) => "virtual:translations-" + lang);

export function translationChunks() {
  let table;
  return {
    name: "cmcomp-translation-chunks",
    enforce: "pre",
    apply(config, { command }) {
      return (
        command === "build" &&
        config.build?.rolldownOptions?.output?.codeSplitting !== false
      );
    },
    resolveId(id, importer) {
      if (id === "./translationData.js" && importer?.endsWith("/src/i18n.js"))
        return "\0translation-data";
      if (ids.includes(id)) return "\0" + id;
    },
    load(id) {
      if (id === "\0translation-data") {
        const file = source("messages.json");
        this.addWatchFile(file);
        table = Object.entries(JSON.parse(readFileSync(file, "utf8")));
        // These labels may be requested synchronously for a different language.
        const exportsFile = source("purchaseExport.js");
        this.addWatchFile(exportsFile);
        const labels = readFileSync(exportsFile, "utf8");
        const shared = table.filter(
          ([key]) => key === "跟随系统" || labels.includes(JSON.stringify(key)),
        );
        const loaders = ids.map((name) => '()=>import("' + name + '")');
        return (
          "export const messages=" +
          JSON.stringify(Object.fromEntries(shared)) +
          ", loaders=[" +
          loaders.join(",") +
          "];"
        );
      }
      if (!id.startsWith("\0virtual:translations-")) return;
      const column = ids.indexOf(id.slice(1));
      if (column < 0) return;
      const messages = Object.fromEntries(
        table.map(([key, row]) => [key, row[column]]),
      );
      return "export default " + JSON.stringify(messages);
    },
  };
}
