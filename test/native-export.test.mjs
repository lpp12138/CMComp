import test from "node:test";
import assert from "node:assert/strict";

globalThis.androidBridge = {};
globalThis.Capacitor = {
  PluginHeaders: [
    {
      name: "CMCompFiles",
      methods: [
        "beginExport",
        "appendExport",
        "finishExport",
        "discardExport",
      ].map((name) => ({ name, rtype: "promise" })),
    },
  ],
};
const { exportFile, nativeExport } = await import("../src/nativeExport.js");

test("all native save and share formats preserve bytes and send canonical MIME types", async () => {
  assert.ok(nativeExport);
  for (const [ext, mimeType] of Object.entries({
    pdf: "application/pdf",
    png: "image/png",
    zip: "application/zip",
    html: "text/html",
    csv: "text/csv",
  })) {
    const bytes = Buffer.from("\ufeff東京,新刊,💡\r\n\x00");
    const file = new File([bytes], "C109-Day1-print-p1." + ext, {
      type: mimeType + ";charset=utf-8",
    });
    for (const [action, status] of [
      ["save", "saved"],
      ["save", "cancelled"],
      ["share", "cancelled"],
      ["share", "presented"],
      ["share", "shared"],
    ]) {
      const calls = [];
      Capacitor.nativePromise = async (plugin, method, params) => {
        assert.equal(plugin, "CMCompFiles");
        calls.push([method, params]);
        return method === "beginExport" ? { id: "session" } : { status };
      };
      assert.equal(await exportFile(file, action), status);
      assert.deepEqual(calls, [
        ["beginExport", { name: file.name, mimeType, size: bytes.length }],
        [
          "appendExport",
          { id: "session", offset: 0, base64: bytes.toString("base64") },
        ],
        ["finishExport", { id: "session", action }],
      ]);
    }
  }
});

test("a large binary export waits for each chunk and reports committed byte offsets", async (t) => {
  // Exercise WebViews without Uint8Array.toBase64.
  const encode = Uint8Array.prototype.toBase64;
  if (encode) {
    Uint8Array.prototype.toBase64 = undefined;
    t.after(() => (Uint8Array.prototype.toBase64 = encode));
  }
  const bytes = Buffer.alloc(5 * 1024 * 1024 + 7);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  const file = new File([bytes], "C109-print.zip");
  const progress = [];
  let sent = 0;
  Capacitor.nativePromise = async (_, method, params) => {
    if (method === "beginExport") return { id: "large" };
    if (method === "appendExport") {
      await new Promise(setImmediate);
      assert.equal(params.offset, sent);
      const block = Buffer.from(params.base64, "base64");
      assert.equal(block.length, Math.min(192 * 1024, bytes.length - sent));
      assert.deepEqual(block, bytes.subarray(sent, sent + block.length));
      sent += block.length;
      return;
    }
    assert.equal(method, "finishExport");
    assert.equal(sent, bytes.length);
    return { status: "saved" };
  };
  await exportFile(file, "save", (n, total) => {
    assert.equal(total, bytes.length);
    assert.equal(n, sent);
    progress.push(n);
  });
  assert.equal(progress.length, Math.ceil(bytes.length / (192 * 1024)));
  assert.equal(progress.at(-1), bytes.length);
});

test("failed sessions are discarded without hiding the original error", async () => {
  const file = new File(["data"], "C109.csv");
  for (const failure of [
    "beginExport",
    "appendExport",
    "finishExport",
    "wrongStatus",
  ]) {
    const discarded = [];
    Capacitor.nativePromise = async (_, method, params) => {
      if (method === failure) throw Error("disk full");
      if (method === "beginExport") return { id: "temp" };
      if (method === "discardExport") {
        discarded.push(params);
        throw Error("already removed");
      }
      if (method === "finishExport") return { status: "presented" };
    };
    await assert.rejects(
      exportFile(file, "save"),
      failure === "wrongStatus" ? /Unexpected/ : /disk full/,
    );
    assert.deepEqual(
      discarded,
      failure === "beginExport" ? [] : [{ id: "temp" }],
    );
  }
});

test("invalid names, sizes and actions are rejected before opening a native session", async () => {
  let attempts = 0;
  Capacitor.nativePromise = async () => {
    attempts++;
  };
  for (const name of [
    "../a.csv",
    "a..b.csv",
    "a/b.zip",
    ".png",
    "csv",
    "a.json",
    "a.PDF",
    "a.constructor",
    "a".repeat(124) + ".pdf",
  ])
    await assert.rejects(exportFile(new File(["a"], name), "save"));
  for (const size of [0, -1, 2147483648, NaN])
    await assert.rejects(exportFile({ name: "a.pdf", size }, "share"));
  await assert.rejects(exportFile(new File(["a"], "a.pdf"), "open"));
  assert.equal(attempts, 0);
});

test("cancelling a multi-chunk transfer discards the partial file before presenting a picker", async () => {
  const controller = new AbortController();
  const methods = [];
  Capacitor.nativePromise = async (_, method) => {
    methods.push(method);
    if (method === "beginExport") return { id: "cancel" };
  };
  const file = new File([new Uint8Array(512 * 1024)], "sample.zip");
  await assert.rejects(
    exportFile(file, "save", () => controller.abort(), controller.signal),
    { name: "AbortError" },
  );
  assert.deepEqual(methods, ["beginExport", "appendExport", "discardExport"]);
});
