import React, { useEffect, useState } from "react";
import { Download, CheckCircle2 } from "lucide-react";
const standalone = matchMedia("(display-mode: standalone)");
const ios =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let deferred,
  installed = standalone.matches || navigator.standalone;
const refresh = () => window.dispatchEvent(new Event("cmcomp-install"));
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e;
  refresh();
});
window.addEventListener("appinstalled", () => {
  installed = true;
  deferred = null;
  refresh();
});

export function Install() {
  const [, repaint] = useState(0);
  const [help, show] = useState(false);
  const [checking, check] = useState(false);
  const [ready, setReady] = useState(!!navigator.serviceWorker?.controller);
  const [feedback, report] = useState("");
  useEffect(() => {
    const paint = () => repaint((n) => n + 1);
    const activated = () => setReady(!!navigator.serviceWorker.controller);
    window.addEventListener("cmcomp-install", paint);
    navigator.serviceWorker?.addEventListener("controllerchange", activated);
    return () => {
      window.removeEventListener("cmcomp-install", paint);
      navigator.serviceWorker?.removeEventListener(
        "controllerchange",
        activated,
      );
    };
  }, []);
  async function install() {
    if (!deferred) return show(!help);
    const request = deferred;
    deferred = null;
    try {
      await request.prompt();
      show((await request.userChoice).outcome !== "accepted");
    } catch {
      show(true);
    }
  }
  async function update() {
    check(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const current = registration.active;
      await registration.update();
      const next = registration.installing || registration.waiting;
      if (next && !["activated", "redundant"].includes(next.state)) {
        await new Promise((resolve) => {
          const finish = () => {
            if (["activated", "redundant"].includes(next.state)) {
              next.removeEventListener("statechange", finish);
              resolve();
            }
          };
          next.addEventListener("statechange", finish);
        });
      }
      if (next?.state === "redundant") throw Error();
      report(current !== registration.active ? "updated" : "current");
    } catch {
      report("failed");
    } finally {
      check(false);
    }
  }
  return (
    <div className="install-app">
      <div>
        {installed ? (
          <strong>
            <CheckCircle2 size={16} /> 已安装 CMComp
          </strong>
        ) : (
          <button type="button" className="primary" onClick={install}>
            <Download size={16} /> 安装 CMComp
          </button>
        )}
        {ready && (
          <button type="button" disabled={checking} onClick={update}>
            {checking ? "正在检查…" : "检查更新"}
          </button>
        )}
        {feedback === "updated" && (
          <button type="button" onClick={() => location.reload()}>
            重新加载新版本
          </button>
        )}
      </div>
      <small role="status">
        {feedback === "failed"
          ? "检查失败，请联网重试"
          : feedback === "current"
            ? "已是最新版本"
            : ready
              ? "应用已可离线启动。远程图片请提前下载。"
              : "离线启动尚未就绪"}
      </small>
      {help && (
        <p>
          {!window.isSecureContext
            ? "请通过 HTTPS 或本机 localhost 打开后安装。"
            : ios
              ? "在 Safari 中点分享，选择「添加到主屏幕」，以网页 App 打开。"
              : "在浏览器菜单中选择「安装应用」或「添加到主屏幕」。Mac Safari 可从文件菜单添加到程序坞。"}
        </p>
      )}
    </div>
  );
}
