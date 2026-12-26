import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, score, benchmark } from "../scripts/recommendation-eval.mjs";

test("Precision@K uses K, recall uses all positives, duplicate and unknown IDs consume ranks", () => {
  const labels = { a: ["x", "y", "z"], b: ["u"], c: [], d: [] };
  const result = score(labels, {a:["x","x","y"], b:["unknown","u"], c:[], d:["unknown"]}, 2);
  assert.equal(result.precisionAtK, 0.5);
  assert.equal(result.recallAtK, (1/3+1)/2);
  assert.equal(result.falseRecommendationRate, 0.5);
  assert.equal(result.positiveQueries, 2);
  assert.equal(result.emptyQueries, 2);
  assert.equal(score(labels,{a:["x"],b:[],c:[],d:[]},2).precisionAtK,0.25);
});

test("missing predictions never count as successful abstentions", () => {
  assert.throws(() => score({a:[]}, {}, 2));
  assert.throws(() => score({a:[]}, {a:null}, 2));
  assert.throws(() => score({a:[]}, {a:[]}, 0));
  assert.equal(score({a:[]},{a:[]},2).precisionAtK,null);
  assert.equal(score({a:["x"]},{a:[]},2).falseRecommendationRate,null);
});

test("production agent evaluates final cards against separately held labels", async (t) => {
  t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected network"));
  let searches = 0;
  const output = await evaluate(async ({messages}) => {
    assert.doesNotMatch(JSON.stringify(messages), /"relevantIds"|goldLabels/);
    if (!messages.some(row => row.role === "tool")) {
      searches++;
      return {tool_calls:[{id:"lookup",type:"function",function:{name:"search_circles",arguments:"{}"}}]};
    }
    const rows = JSON.parse(messages.find(row => row.role === "tool").content).results;
    const first = rows[0];
    return {content: first ? "推荐 " + first.name + " [[cards:" + first.card + "]]" : "没有符合项 [[cards:none]]"};
  });
  assert.equal(searches, benchmark.queries.length);
  assert.equal(Object.keys(output).length, searches);
  assert.ok(Object.values(output).some(ids => ids.length === 1));
  assert.equal(globalThis.fetch.mock.callCount(),0);
});

test("offline replay re-scores all independent labels and ignores stale metrics", async () => {
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const { default: labels } = await import("./fixtures/recommendation-labels.json", {with:{type:"json"}});
  const ids = new Set(benchmark.booths.map(row => row.id));
  assert.deepEqual(benchmark.queries.map(row => row.id).sort(), Object.keys(labels).sort());
  for (const relevant of Object.values(labels)) {
    assert.equal(new Set(relevant).size, relevant.length);
    assert.ok(relevant.every(id => ids.has(id)));
  }
  const predictions = Object.fromEntries(benchmark.queries.map(({id}) => [id, ["s01"]]));
  const report = JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL("../scripts/recommendation-eval.mjs", import.meta.url)),
    "--replay", "-"
  ], {input: JSON.stringify({version:benchmark.version,model:"fixture",predictions,metrics:{}})}));
  assert.equal(report.metrics.precisionAtK, 1/6);
  assert.equal(report.metrics.recallAtK, (1/2+1/3)/6);
  assert.equal(report.metrics.falseRecommendationRate, 1);
});

test("model errors abort the run", async () => {
  await assert.rejects(evaluate(async () => {throw Error("fixture unavailable")}), /fixture unavailable/);
});
