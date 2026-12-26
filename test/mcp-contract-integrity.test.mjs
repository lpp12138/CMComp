import assert from "node:assert/strict";
import test from "node:test";
import { tools, valid } from "../agent/mcpTools.js";
import { dispatchMcp } from "../src/mcpDispatch.js";

test("profile requires the public decimal ID as a string before dispatch", async () => {
  const name = "get_catalog_profile";
  const schema = tools.find((tool) => tool.name === name).inputSchema;
  const args = { day: 1, space: "ケ54a" };
  for (const webId of ["1", "12345678901234567890"])
    assert.equal(valid({ ...args, webId }, schema), true);
  for (const webId of [1, "0", "01", "a", "１２", "1 ", "1".repeat(21)]) {
    const input = { ...args, webId };
    assert.equal(valid(input, schema), false);
    await assert.rejects(dispatchMcp(name, input, {}), /请核对工具名称和参数/);
  }
});

test("edit_favorite requires at least one change and permits explicit clearing", async () => {
  const name = "edit_favorite";
  const schema = tools.find((tool) => tool.name === name).inputSchema;
  assert.equal(schema.minProperties, 2);
  const id = "booth";
  for (const input of [
    { id },
    { id, unknown: true },
    { color: 1, circleNote: "" },
  ]) {
    assert.equal(valid(input, schema), false);
    await assert.rejects(dispatchMcp(name, input, {}), /请核对工具名称和参数/);
  }
  for (const change of [
    { color: 1 },
    { circleNote: "" },
    { color: 18, circleNote: "memo" },
  ])
    assert.equal(valid({ id, ...change }, schema), true);
});
