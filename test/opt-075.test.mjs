import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { extensionScript, macSocialScript } from "../agent/xpage.mjs";

const image = (n) => "https://pbs.twimg.com/media/" + n;
async function render(frames, mac = false) {
  let scans = 0;
  const visible = { getClientRects: () => [{}] };
  const article = {
    ...visible,
    parentElement: { closest: () => null },
    closest: () => null,
    querySelector: () => null,
    querySelectorAll(selector) {
      if (selector === "time")
        return [node({ pathname: "/Alice/status/123" })];
      if (selector === 'a[href]') return anchors;
      if (selector === '[data-testid="tweetPhoto"] img')
        return anchors.flatMap((a) => a.querySelectorAll("img"));
      return [];
    },
  };
  function node(anchor, quoted = false) {
    return {
      closest: (s) => s === "article" ? article : s === "a" ? anchor : quoted ? {} : null,
    };
  }
  let anchors;
  const context = {
    URL, AbortController, cmcompTarget: { status: "123" }, input: { status: "123" },
    location: new URL("https://x.com/i/status/123"),
    window: { scrollY: 0 }, innerHeight: 500,
    getComputedStyle: () => ({ visibility: "visible" }),
    setTimeout: (resolve) => resolve(),
    document: {
      documentElement: { scrollHeight: 500 },
      querySelectorAll(s) {
        if (s.includes('href="/home"')) return [visible];
        if (s !== 'article[data-testid="tweet"]') return [];
        const frame = frames[Math.min(scans++, frames.length - 1)];
        anchors = frame.map(([index, src, id = "123", quoted]) => {
          const a = {
            ...node(null, quoted),
            pathname: "/Alice/status/" + id + "/photo/" + index,
            querySelectorAll: () => src ? [{ ...node(a, quoted), src }] : [],
          };
          return a;
        });
        return [article];
      },
    },
  };
  const result = await vm.runInNewContext(
    mac ? `(async()=>{${macSocialScript()}})()` : extensionScript(), context,
  );
  assert.equal(result.error, undefined);
  return { images: Array.from(result.post.images), scans };
}

test("X waits for a second photo anchor to receive its image", async () => {
  const first = [1, image(1)];
  assert.deepEqual(await render([[first, [2]], [first, [2, image(2)]]]), {
    images: [image(1), image(2)], scans: 2,
  });
});

test("Mac waits for a missing lower photo number and excludes quotes and replies", async () => {
  const second = [2, image(2)];
  const other = [[3, image(3), "456"], [4, image(4), "123", true]];
  assert.deepEqual(await render([[second, ...other], [second, [1, image(1)], ...other]], true), {
    images: [image(1), image(2)], scans: 2,
  });
});

test("X keeps available photos when a sibling never loads within 16 polls", async () => {
  assert.deepEqual(await render([[[1, image(1)], [2, "https://example.org/bad"]]]), {
    images: [image(1)], scans: 16,
  });
});

test("X allows one extra render for late photo links", async () => {
  const first = [1, image(1)];
  assert.deepEqual(await render([[first], [first, [2, image(2)]]]), {
    images: [image(1), image(2)], scans: 2,
  });
});
