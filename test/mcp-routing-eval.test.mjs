import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import cases from "./fixtures/mcp-routing.json" with { type: "json" };

const script = fileURLToPath(
  new URL("../scripts/mcp-routing-eval.mjs", import.meta.url),
);

function score(calls, status) {
  const result = spawnSync(process.execPath, [script, "--score"], {
    input: JSON.stringify(calls),
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(result.status, status, result.stderr);
  return JSON.parse(result.stdout);
}

test("routing fixtures match the advertised read-only schemas", () => {
  const calls = cases.map(({ name, arguments: args, alternatives }) => ({
    name,
    arguments: alternatives?.[0] ?? args,
  }));
  assert.equal(score(calls, 0).passed, cases.length);
  const modified = structuredClone(calls);
  delete modified[0].arguments.day;
  modified[1] = {
    name: "scan_menus",
    arguments: { ids: ["demo1"], apply: true },
  };
  modified[2].arguments.limit = "3";
  modified[3] = { name: "get_context", arguments: {} };
  assert.deepEqual(
    score(modified, 1).issues.map((i) => i.reason),
    ["arguments", "write-capable", "invalid", "tool"],
  );
});
