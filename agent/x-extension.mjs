import { randomUUID, createHash } from "node:crypto";
import manifest from "../extension/manifest.json" with { type: "json" };

export const extensionOrigin =
  "chrome-extension://" +
  createHash("sha256")
    .update(Buffer.from(manifest.key, "base64"))
    .digest("hex")
    .slice(0, 32)
    .replace(/./g, (n) => String.fromCharCode(97 + parseInt(n, 16)));

export function createExtension() {
  let waiting,
    job,
    seen = 0;
  function connected() {
    return Date.now() - seen < 22000 || !!job;
  }
  function deliver() {
    if (waiting && job && !job.sent) {
      job.sent = true;
      waiting.resolve({ id: job.id, handle: job.handle });
      waiting = null;
    }
  }
  function stop() {
    seen = 0;
    waiting?.resolve({});
    waiting = null;
    job?.reject(Error("X 扩展连接中断"));
  }
  async function exchange(data, signal) {
    if (data.action === "stop") {
      stop();
      return {};
    }
    if (data.action === "result") {
      if (job && data.id === job.id) {
        seen = Date.now();
        if (data.error || !Array.isArray(data.feed)) {
          job.reject(
            Object.assign(Error("X 网页读取失败"), {
              code: data.error || "blocked",
            }),
          );
        } else {
          const prefix = "https://x.com/" + job.handle + "/status/";
          job.resolve(
            data.feed
              .filter(
                (p) =>
                  typeof p?.menuUrl === "string" &&
                  p.menuUrl.startsWith(prefix) &&
                  typeof p.text === "string" &&
                  Array.isArray(p.images),
              )
              .slice(0, 30),
          );
        }
      }
      return {};
    }
    if (data.action !== "poll") throw Error("未知扩展请求");
    signal.throwIfAborted();
    seen = Date.now();
    // The extension polls serially, after posting its result. A new poll
    // while a read is outstanding means the previous delivery was lost.
    if (job?.sent) job.sent = false;
    waiting?.resolve({});
    const next = (waiting = Promise.withResolvers());
    const timer = setTimeout(() => next.resolve({}), 15000);
    const abort = () => next.resolve({});
    signal.addEventListener("abort", abort, { once: true });
    try {
      deliver();
      return await next.promise;
    } finally {
      if (waiting === next) waiting = null;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
  async function read(handle, signal) {
    signal?.throwIfAborted();
    if (job) throw Error("已有 X 读取任务");
    const current = (job = {
      ...Promise.withResolvers(),
      id: randomUUID(),
      handle,
    });
    const abort = () => current.reject(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(
      () => current.reject(Error("X 扩展响应超时")),
      32000,
    );
    try {
      deliver();
      return await current.promise;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      job = null;
    }
  }
  return { connected, exchange, read, stop };
}
