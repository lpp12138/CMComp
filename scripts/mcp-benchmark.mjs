// Synthetic local workloads only. Use a separate process per revision and
// compare matching checksums before interpreting the timing distributions.
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = process.argv[2] || ".";
const size = Number(process.argv[3] || 10000);
const runs = Number(process.argv[4] || 11);
if (![size, runs].every(Number.isSafeInteger) || size < 100 || runs < 3)
  throw Error(
    "Usage: node scripts/mcp-benchmark.mjs [root] [booths >=100] [runs >=3]",
  );
const moduleAt = (path) => import(pathToFileURL(resolve(root, path)));
const { dispatchMcp } = await moduleAt("src/mcpDispatch.js");
const { applyMenus } = await moduleAt("src/agent.js");
const booths = Array.from({ length: size }, (_, i) => ({
  id: "booth-" + i,
  webId: String(1 + i),
  name: "社團" + i,
  author: "作者" + (i % 700),
  space: "ア" + (1 + (i % 60)) + "a",
  day: (i % 3) + 1,
  marked: i % 4 !== 0,
  color: (i % 18) + 1,
  priority: i % 11 === 0 ? 1 : 0,
  genre: i % 7 === 0 ? "星図" : "創作",
  description: "作品紹介 " + (i % 9 === 0 ? "天文観測" : "鉄道風景"),
  menuUrl: i % 5 === 0 ? "https://x.com/test" + i + "/status/" + (i + 1) : "",
  socialUrl: "https://x.com/test" + i,
  progress: i % 8 === 0 ? "bought" : "pending",
}));
const items = Array.from({ length: Math.floor(size / 2) }, (_, i) => ({
  id: "item-" + i,
  boothId: booths[size - 1 - i].id,
  name: "新刊 " + i,
  quantity: 1,
  price: 500,
}));
const t = { id: "synthetic", name: "Fixture", event: "C109", booths, items };
const ctx = {
  isLocal: true,
  t,
  preferences: { include: "星図", learn: false },
  scan: async (targets) =>
    targets.map(({ id }) => ({ id, status: "empty", candidates: [] })),
  api: async (path) => (path === "team" ? t : undefined),
  load: async () => {},
};
const call = (name, args) => () => dispatchMcp(name, args, ctx);
const batch = booths
  .slice(-Math.min(500, size))
  .map(({ id }) => ({ id, menuUrl: "https://example.org/post" }));
const cases = {
  context: call("get_context", {}),
  filter: call("search_circles", {
    day: 2,
    marked: true,
    hasImage: false,
    limit: 10,
  }),
  aliases: call("search_circles", {
    query: "天文",
    aliases: ["星図", "無該当"],
    limit: 10,
  }),
  recommend: call("recommend_circles", { matchedOnly: true, limit: 10 }),
  saved: call("list_saved_menus", { offset: 20, limit: 10 }),
  group: call("find_group_menus", { day: 2, missing: true, limit: 5 }),
  preview: call("preview_menus", { ids: booths.slice(-5).map((b) => b.id) }),
  items: call("list_items", {}),
  apply: () => applyMenus(batch, ctx),
};
const results = {};
for (const [label, run] of Object.entries(cases)) {
  const elapsed = [];
  const cpu = [];
  let fingerprint;
  for (let i = 0; i < runs + 2; i++) {
    const usage = process.cpuUsage();
    const start = performance.now();
    const result = await run();
    const ms = performance.now() - start;
    const { user, system } = process.cpuUsage(usage);
    const hash = createHash("sha256")
      .update(JSON.stringify(result))
      .digest("hex")
      .slice(0, 16);
    if (fingerprint && fingerprint !== hash)
      throw Error(label + " returned inconsistent data");
    fingerprint = hash;
    if (i >= 2) {
      elapsed.push(ms);
      cpu.push((user + system) / 1000);
    }
  }
  cpu.sort((a, b) => a - b);
  elapsed.sort((a, b) => a - b);
  const percentile = (q) => Number(elapsed[Math.ceil(runs * q) - 1].toFixed(3));
  results[label] = {
    medianCpuMs: Number(cpu[Math.ceil(runs / 2) - 1].toFixed(3)),
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
    fingerprint,
  };
}
console.log(
  JSON.stringify({ node: process.version, size, runs, results }, null, 2),
);
