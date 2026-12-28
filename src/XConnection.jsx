import { language, tr } from "./i18n.js";
import React, { useEffect, useState, useRef } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { connectExtension, disconnectExtension } from "./browserTools.js";
import { agentRequest } from "./agent.js";

function ExtensionHelp() {
  return (
    <details>
      <summary>如何启用 Chrome 扩展</summary>
      <small>
        在普通 Chrome 打开
        chrome://extensions，开启开发者模式，选择「加载已解压的扩展程序」，选中
        CMComp 发行包中的 CMComp-X 文件夹。点击扩展图标显示 ON
        后即可采集，再点一次断开。
      </small>
    </details>
  );
}

function ExtensionSettings({ extension, disabled }) {
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const enabled = !!extension?.enabled;
  const outdated =
    extension &&
    !extension.probeError &&
    (!extension.directoryPages || !extension.canConnect);
  useEffect(() => report(""), [enabled]);

  async function toggle() {
    report("");
    setBusy(true);
    try {
      if (enabled) await disconnectExtension();
      else await connectExtension(language);
    } catch (err) {
      report(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p role="status">
        {tr(
          busy
            ? enabled
              ? "正在断开扩展…"
              : "请在扩展弹窗中允许连接。"
            : extension === undefined
              ? "正在检查浏览器扩展…"
              : extension === null
                ? "请在同一桌面浏览器安装 CMComp 扩展，然后重新打开应用。"
                : extension.probeError ||
                  (enabled ? "已连接浏览器扩展" : "未连接浏览器扩展"),
        )}
      </p>
      {outdated && (
        <small>
          {tr("请更新 CMComp 扩展至 1.3.4 或更高版本，然后重新打开应用。")}
        </small>
      )}
      {!extension?.probeError && extension && (
        <small>
          {tr(
            "授权仅限当前窗口，同时影响 X 和 Circle.ms。请在浏览器中分别登录。",
          )}
        </small>
      )}
      <div className="agent-buttons">
        {extension?.canConnect && (enabled || !outdated) && (
          <button type="button" disabled={busy || disabled} onClick={toggle}>
            {tr(enabled ? "断开扩展" : "连接浏览器扩展")}
          </button>
        )}
        {extension !== undefined && (
          <button
            type="button"
            disabled={busy || disabled}
            onClick={() => {
              report("");
              window.dispatchEvent(new Event("cmcomp-extension"));
            }}
          >
            <RefreshCw size={16} />
            {tr("重新检查")}
          </button>
        )}
        {(extension === null || outdated || extension?.probeError) && (
          <a
            href="https://github.com/lpp12138/CMComp/releases/latest/download/CMComp-X.zip"
            target="_blank"
            rel="noreferrer"
          >
            {tr("下载 Chrome 扩展")}
          </a>
        )}
      </div>
      {error && <p role="alert">{tr(error)}</p>}
      {(!enabled || outdated) && <ExtensionHelp />}
    </div>
  );
}

export function XConnection({ extensionStatus, resume, disabled = false }) {
  if (!globalThis.cmcompNativeLinks && !resume)
    return (
      <ExtensionSettings extension={extensionStatus} disabled={disabled} />
    );
  return <LoginFlow resume={resume} disabled={disabled} />;
}

function LoginFlow({ resume, disabled }) {
  const [status, setStatus] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [retry, setRetry] = useState(false);
  const active = useRef(null);
  const latest = useRef(resume);
  latest.current = resume;
  useEffect(() => () => active.current?.abort(), []);

  function stop(message, canRetry = false) {
    active.current?.abort();
    active.current = null;
    setWaiting(false);
    setRetry(canRetry);
    setStatus(message);
  }

  function connect(action) {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setWaiting(true);
    setRetry(action !== "extension");
    setStatus(action === "retry" ? "正在重新打开 X 登录页…" : "正在打开 X…");
    let timer;
    const timeout = setTimeout(() => {
      stop("等待登录超时。如果已经登录，请重新连接检查状态。", true);
    }, 180000);
    request.signal.addEventListener("abort", () => {
      clearTimeout(timeout);
      clearTimeout(timer);
    });

    async function check(step) {
      try {
        const result = await agentRequest(
          "x",
          { action: step },
          request.signal,
        );
        request.signal.throwIfAborted();
        if (result.connected) {
          stop(
            result.stage === "extension"
              ? "已连接 Chrome 扩展，将使用普通窗口中的 X 账号"
              : "已连接 X，登录窗口已关闭，采集将在后台进行",
          );
          latest.current?.();
          return;
        }
        if (step === "extension") {
          setStatus(
            "请在已登录 X 的 Chrome 里点击 CMComp 扩展图标，等待 ON 标记。",
          );
          timer = setTimeout(() => check("extension"), 1500);
          return;
        }
        if (!result.open) return stop("X 窗口已关闭，可重新连接。", true);
        const messages = {
          obstructed: "X 登录框被遮挡，请重新打开登录页。",
          landing: "请在 X 窗口点击登录。若无响应，请重新打开登录页。",
          loading: "X 网页正在加载。如果长时间没有响应，请重新打开登录页。",
          error: "X 页面加载失败，请重新打开登录页。",
          other: "当前窗口没有显示登录表单，请重新打开登录页。",
          ready: "正在确认 X 登录状态…",
          login:
            "请在 CMComp 打开的 X 窗口登录，成功后窗口会自动关闭" +
            (latest.current ? "，登录后自动继续。" : "。") +
            "如果按钮没有响应，请重新打开登录页。",
        };
        setStatus(messages[result.stage] || messages.login);
        timer = setTimeout(() => check("status"), 1500);
      } catch (err) {
        if (!request.signal.aborted) stop(err.message, true);
      }
    }
    check(action);
  }

  return (
    <div>
      <div className="agent-buttons">
        {!globalThis.cmcompNativeLinks && (!waiting || retry) && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => connect("extension")}
          >
            使用已登录的 Chrome
          </button>
        )}
        {globalThis.cmcompNativeLinks && retry && (
          <button
            type="button"
            className="primary"
            disabled={disabled}
            onClick={() => connect("retry")}
          >
            <RefreshCw />
            重新打开登录页
          </button>
        )}
        {waiting ? (
          <button type="button" onClick={() => stop("已停止等待。", true)}>
            停止等待
          </button>
        ) : (
          globalThis.cmcompNativeLinks && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => connect("open")}
            >
              <ExternalLink />
              {resume ? "登录 X 并继续" : "连接 X 网页"}
            </button>
          )
        )}
      </div>
      {!globalThis.cmcompNativeLinks && <ExtensionHelp />}
      {status && <p role="status">{tr(status)}</p>}
    </div>
  );
}
