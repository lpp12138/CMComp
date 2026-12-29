import assert from "node:assert/strict";
import test from "node:test";
import { chatURL } from "../agent/model.js";
import { listModels } from "../agent/modelList.js";

test("Ollama Cloud native URLs resolve to compatible chat and model endpoints", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: [] }),
  );
  for (const path of [
    "",
    "/api",
    "/api/chat/",
    "/api/tags",
    "/api/chat/completions",
    "/v1",
    "/v1/responses/",
  ]) {
    const base = "https://ollama.com" + path + "?region=eu";
    assert.equal(
      chatURL(base).href,
      "https://ollama.com/v1/chat/completions?region=eu",
    );
    await listModels({ base });
    assert.equal(
      mock.mock.calls.at(-1).arguments[0].href,
      "https://ollama.com/v1/models?region=eu",
    );
  }
});

test("custom prefixes survive and only terminal Responses paths are stripped", () => {
  for (const base of [
    "https://relay.example/api",
    "https://relay.example/api/chat",
    "https://ollama.com.example/api/tags",
    "https://ollama.com/custom/api",
    "https://relay.example/responses/v1",
    "http://localhost:11434/api",
  ]) {
    assert.equal(chatURL(base).href, base + "/chat/completions");
  }
  assert.equal(
    chatURL("https://relay.example/custom/v1/responses/?group=2").href,
    "https://relay.example/custom/v1/chat/completions?group=2",
  );
});
