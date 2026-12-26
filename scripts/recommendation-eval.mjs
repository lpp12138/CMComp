// Offline: node scripts/recommendation-eval.mjs --replay report.json
// Explicitly opt in to billable model requests with CMCOMP_EVAL_BASE,
// CMCOMP_EVAL_MODEL and optional CMCOMP_EVAL_KEY in the environment:
// node scripts/recommendation-eval.mjs --live > report.json
// Measures final personal-library cards only, not prose, web or catalog coverage.
import { json } from "node:stream/consumers";
import { readFile } from "node:fs/promises";
import { runAgentTurn } from "../src/agentChat.js";
import { complete } from "../agent/model.js";
import benchmark from "../test/fixtures/recommendation-benchmark.json" with { type: "json" };
import labels from "../test/fixtures/recommendation-labels.json" with { type: "json" };

export { benchmark };

// Macro-average positive queries. Empty ground truth has its own denominator.
export function score(gold, predictions, k) {
  if (!Number.isSafeInteger(k) || k < 1) throw Error("Invalid K");
  if (!predictions || Object.keys(predictions).length !== Object.keys(gold).length)
    throw Error("Expected one prediction per query");
  let precision = 0, recall = 0, positiveQueries = 0, emptyQueries = 0, falseRecommendations = 0;
  for (const [id, relevant] of Object.entries(gold)) {
    const ids = predictions[id];
    if (!Array.isArray(ids) || !ids.every(x => typeof x === "string" && x.trim()))
      throw Error("Invalid or missing predictions for " + id);
    if (!relevant.length) {
      emptyQueries++;
      if (ids.length) falseRecommendations++;
      continue;
    }
    positiveQueries++;
    const top = new Set(ids.slice(0, k));
    const hits = relevant.filter(x => top.has(x)).length;
    precision += hits / k;
    recall += hits / relevant.length;
  }
  return {
    k, positiveQueries, emptyQueries, falseRecommendations,
    precisionAtK: positiveQueries ? precision / positiveQueries : null,
    recallAtK: positiveQueries ? recall / positiveQueries : null,
    falseRecommendationRate: emptyQueries ? falseRecommendations / emptyQueries : null,
  };
}

export async function evaluate(completion) {
  const predictions = {};
  for (const { id, question } of benchmark.queries) {
    const context = {
      t: { id: "eval", event: "C109", name: "个人库", booths: structuredClone(benchmark.booths), items: [] },
      isLocal: true, viewGit: false, capabilities: { catalog: false, scan: false },
    };
    const ids = [];
    await runAgentTurn({
      question, getContext: () => context,
      signal: AbortSignal.timeout(180000),
      approve: async () => false,
      complete: completion,
      report: ({matches}) => ids.push(...matches.map(row => row.id)),
    });
    predictions[id] = ids;
  }
  return predictions;
}

if (import.meta.main) {
  const [mode, file, ...extra] = process.argv.slice(2);
  let report;
  if (mode === "--replay" && file && !extra.length) {
    report = file === "-" ? await json(process.stdin) : JSON.parse(await readFile(file, "utf8"));
    if (report.version !== benchmark.version) throw Error("Benchmark version mismatch");
  } else if (mode === "--live" && !file) {
    const { CMCOMP_EVAL_BASE: base, CMCOMP_EVAL_MODEL: model, CMCOMP_EVAL_KEY: key } = process.env;
    if (!base || !model) throw Error("Set CMCOMP_EVAL_BASE and CMCOMP_EVAL_MODEL");
    const predictions = await evaluate((request, signal) =>
      complete({ ...request, base, key, model }, signal));
    report = {version: benchmark.version, model, predictions};
  } else {
    throw Error("Usage: node scripts/recommendation-eval.mjs --replay report.json | --live");
  }
  const {version, model, predictions} = report;
  console.log(JSON.stringify({version, model, predictions, metrics:score(labels, predictions, benchmark.k)}, null, 2));
}
