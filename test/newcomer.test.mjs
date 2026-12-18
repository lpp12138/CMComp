import assert from "node:assert/strict";
import test from "node:test";
import { boothHall, hallForSave } from "../src/boothHall.js";
import { afterRead, neighbor, readable } from "../src/menuQueue.js";
import { teamInvitation } from "../src/teamEndpoint.js";
import { syncLanguage } from "../src/i18n.js";

const desk = { day: 1, space: "A01a", hall: "" };
test("a blank C109 hall follows the map, unknown locations require input", () => {
  assert.equal(boothHall("C109", desk).mapped, "东7");
  assert.equal(hallForSave("C109", desk, assert.fail), "东7");
  assert.equal(hallForSave("C109", { ...desk, hall: "東7" }, assert.fail), "东7");
  assert.throws(() => hallForSave("C109", { ...desk, space: "?" }, assert.fail));
  assert.equal(hallForSave("C110", { ...desk, hall: "东2" }, assert.fail), "东2");
});

test("a manual hall conflict offers cancel and explicit correction in each language", () => {
  const manual = { ...desk, hall: "东2" };
  const messages = new Set();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    for (const lang of ["zh-CN", "zh-TW", "en", "ja", "ko"]) {
      Object.defineProperty(globalThis, "localStorage", {
        value: { "cmcomp.lang": lang }, configurable: true,
      });
      syncLanguage();
      assert.equal(hallForSave("C109", manual, (text) => {
        assert.match(text, /东2 → 东7 · A01a/);
        messages.add(text);
        return false;
      }), null);
      assert.equal(manual.hall, "东2");
      assert.equal(hallForSave("C109", manual, () => true), "东7");
    }
    assert.equal(messages.size, 5);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
    syncLanguage();
  }
});

const queue = [
  { id: "a", imageUrl: "/a.svg" },
  { id: "b", menuUrl: "https://example.org/post/b" },
  { id: "c", imageUrl: "/c.svg" },
];
test("post-only entries are reachable both ways and invalid URLs never become links", () => {
  assert.equal(neighbor(queue, 0, 1), 1);
  assert.equal(neighbor(queue, 2, -1), 1);
  assert.equal(neighbor(queue, 1, 1), 2);
  assert.equal(neighbor(queue, 0, 1, true), 2);
  assert.equal(neighbor(queue, 2, 1), undefined);
  for (const menuUrl of ["", "javascript:void(0)", "https://", "invalid"])
    assert.equal(readable({ menuUrl }), false);
});

test("unread removal keeps the immediate successor including a post-only booth", () => {
  assert.equal(afterRead(queue, "a"), "b");
  assert.equal(afterRead(queue, "b"), "c");
  assert.equal(afterRead(queue, "c"), "b");
  assert.equal(afterRead(queue.slice(1), "b"), "c");
  assert.equal(afterRead(queue.slice(2), "c"), null);
});

test("invite and code use existing endpoint rules without making a request", () => {
  const invite = "https://example.org/?join=ABC&event=C109&server=";
  assert.deepEqual(teamInvitation(" ABC "), { code: "ABC" });
  assert.deepEqual(teamInvitation(invite + encodeURIComponent("https://team.example.org/api/")), {
    code: "ABC", server: "https://team.example.org/api",
  });
  assert.throws(() => teamInvitation(invite + "http://team.example.org"));
  assert.throws(() => teamInvitation("https://example.org/no-invite"));
});
