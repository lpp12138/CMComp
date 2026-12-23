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
export async function probeExtension(signal) {
  try {
    return !!(await request({ action: "status" }, signal)).enabled;
  } catch {
    signal?.throwIfAborted();
    return false;
  }
}
export async function browserRequest(route, body, signal) {
  if (route === "webcatalog") {
    if (
      body.action === "companies" &&
      !(await request({ action: "status" }, signal)).companies
    )
      return { status: "updateExtension" };
    if (
      body.action === "mapCuts" &&
      !(await request({ action: "status" }, signal)).reusableMap
    )
      return { status: "updateExtension" };
    if (body.chat && !(await request({ action: "status" }, signal)).chatReader)
      throw Error("请更新 CMComp 扩展后再使用助手查询官网目录");
    if (
      body.directory &&
      !(await request({ action: "status" }, signal)).directoryPages
    )
      throw Error("请更新 CMComp 扩展至 1.3.4 或更高版本，然后重新打开应用。");
    return request({ action: "catalog", input: body }, signal);
  }
  const enabled = await probeExtension(signal);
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

export async function connectExtension(language) {
  const status = await request({ action: "status" }).catch(() => null);
  if (!status)
    throw Error("请在同一桌面浏览器安装 CMComp 扩展，然后重新打开应用。");
  if (!status.directoryPages)
    throw Error("请更新 CMComp 扩展至 1.3.4 或更高版本，然后重新打开应用。");
  if (status.enabled) return;
  const result = await request({ action: "connect", language });
  if (!result.enabled) throw Error("未授权连接，请重试。");
  window.dispatchEvent(new Event("cmcomp-extension"));
}
export async function disconnectExtension() {
  await request({ action: "disconnect" });
  window.dispatchEvent(new Event("cmcomp-extension"));
}
