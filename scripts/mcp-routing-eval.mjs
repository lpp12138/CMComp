// Generate an evaluation prompt or grade synthetic first calls offline.
// Model replies are untrusted data. Never dispatch any of their calls.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { valid } from "../agent/mcpTools.js";
import cases from "../test/fixtures/mcp-routing.json" with { type: "json" };

const rpc = (method, id, params = {}) =>
  JSON.stringify({ jsonrpc: "2.0", method, id, params }) + "\n";
const input =
  rpc("initialize", 1, { protocolVersion: "2025-11-25" }) +
  rpc("tools/list", 2);
const server = fileURLToPath(new URL("../agent/mcp.mjs", import.meta.url));
const replies = execFileSync(process.execPath, [server], {
  input,
  encoding: "utf8",
  timeout: 15000,
  env: {},
})
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const { instructions } = replies.find((r) => r.id === 1).result;
const { tools } = replies.find((r) => r.id === 2).result;

function check(call, index) {
  const expected = cases[index];
  const tool = tools.find((t) => t.name === call?.name);
  if (!tool || !valid(call.arguments, tool.inputSchema)) return "invalid";
  if (!tool.annotations?.readOnlyHint) return "write-capable";
  if (call.name !== expected.name) return "tool";
  const accepted = [expected.arguments, ...(expected.alternatives || [])];
  for (const required of accepted) {
    const args = { ...call.arguments };
    for (const [key, value] of Object.entries(args)) {
      if (
        !Object.hasOwn(required, key) &&
        value === tool.inputSchema.properties[key]?.default
      )
        delete args[key];
    }
    if (isDeepStrictEqual(args, required)) return null;
  }
  return "arguments";
}

const mode = process.argv[2];
if (mode === "--prompt") {
  console.log(
    "这是模拟工具选择评估，不要真实使用任何工具或操作任何文件。仅返回JSON数组，对以下独立任务分别选择最直接高效的第一个 MCP 工具及参数 [{name,arguments},...]，不要解释。任务=" +
      JSON.stringify(cases.map((c) => c.prompt)) +
      "。MCP 指令=" +
      instructions +
      "。工具=" +
      JSON.stringify(tools),
  );
} else if (mode === "--score" || mode === "--check") {
  const calls =
    mode === "--check" ? cases : JSON.parse(readFileSync(0, "utf8"));
  if (!Array.isArray(calls) || calls.length !== cases.length)
    throw Error("需要按顺序提供 " + cases.length + " 个工具调用");
  const issues = [];
  calls.forEach((call, i) => {
    const reason = check(call, i);
    if (reason) issues.push({ case: i + 1, reason });
  });
  console.log(
    JSON.stringify({
      total: cases.length,
      passed: cases.length - issues.length,
      issues,
    }),
  );
  if (issues.length) process.exitCode = 1;
} else throw Error("Use --prompt, --check or --score < calls.json");
