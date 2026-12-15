import { browserScan } from "./browserScan.js";
const extensionId = "lmnmjbkafafdncfihaehcdkeoaijkamm";
async function request(body, signal) {
  signal?.throwIfAborted();
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.sendMessage)
    throw Error("请在安装 CMComp 扩展的 Chrome 中打开本站");
  const controller = AbortSignal.any([
    AbortSignal.timeout(60000),
    ...(signal ? [signal] : []),
  ]);
  const response = await new Promise((resolve, reject) => {
    const abort = () => reject(controller.reason);
    controller.addEventListener("abort", abort, { once: true });
    runtime
      .sendMessage(extensionId, body)
      .then(resolve, () =>
        reject(Error("请安装 CMComp 扩展并在本站点击扩展图标")),
      )
      .finally(() => controller.removeEventListener("abort", abort));
  });
  if (response?.error)
    throw Object.assign(Error(response.error), { code: response.error });
  if (!response) throw Error("未连接浏览器扩展");
  return response;
}
export async function probeExtension() {
  try {
    return !!(await request({ action: "status" })).enabled;
  } catch {
    return false;
  }
}
export async function browserRequest(route, body, signal) {
  if (route === "webcatalog")
    return request({ action: "catalog", input: body }, signal);
  const enabled = await probeExtension();
  if (route === "x") {
    if (enabled) window.dispatchEvent(new Event("cmcomp-extension"));
    return { connected: enabled, stage: enabled ? "extension" : "offline" };
  }
  if (route === "scan")
    return browserScan(
      body,
      enabled
        ? async (handle, ctrl) =>
            (await request({ action: "read", handle }, ctrl)).feed
        : null,
      signal,
    );
  throw Error("此操作需要本机完整版");
}
