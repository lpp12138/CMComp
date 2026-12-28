import React, { useState, useEffect } from "react";
import { sheetsSession, sheetKey } from "./sheets";
import { memberTitle } from "./sheetsMacro";
import { googleClientId } from "./client.js";
function authorize(client_id, native) {
  return new Promise((resolve, reject) => {
    const scope =
      "https://www.googleapis.com/auth/spreadsheets" +
      (native ? " https://www.googleapis.com/auth/script.projects" : "");
    window.google.accounts.oauth2
      .initTokenClient({
        client_id,
        scope,
        callback: (r) =>
          r.access_token
            ? resolve(r.access_token)
            : reject(Error(r.error_description || "未取得 Google 授权")),
        error_callback: () =>
          reject(Error("Google 授权未完成，请允许登录弹窗并重试")),
      })
      .requestAccessToken();
  });
}

export function GoogleOAuthSettings({ onSave }) {
  const [saved, change] = useState(googleClientId);
  const [value, edit] = useState(saved);
  const [result, report] = useState("");
  const [copied, setCopy] = useState("");
  // The team dialog can also be opened over an already mounted settings page.
  const requested = !onSave && sessionStorage["cmcomp.googleSetup"] === "1";
  const [open, setOpen] = useState(requested);
  const dirty = saved !== value;
  const panel = React.useRef(null);
  useEffect(() => {
    if (!requested) return;
    if (!open) {
      setOpen(true);
      return;
    }
    sessionStorage.removeItem("cmcomp.googleSetup");
    requestAnimationFrame(() => {
      panel.current?.scrollIntoView({ block: "center" });
      panel.current?.querySelector("input")?.focus({ preventScroll: true });
    });
  }, [requested, open]);
  useEffect(() => {
    if (copied !== "ok") return;
    const reset = setTimeout(() => setCopy(""), 2500);
    return () => clearTimeout(reset);
  }, [copied]);
  function draft(next) {
    edit(next);
    report("");
  }
  function save() {
    const client = value.trim();
    if (client && !/^[\w-]+\.apps\.googleusercontent\.com$/i.test(client)) {
      report("invalid");
      return;
    }
    try {
      if (client) localStorage["cmcomp.client"] = client;
      else localStorage.removeItem("cmcomp.client");
    } catch {
      report("failed");
      return;
    }
    change(client);
    edit(client);
    report(client ? "" : "cleared");
    onSave?.(client);
  }
  async function copyOrigin() {
    try {
      await navigator.clipboard.writeText(location.origin);
      setCopy("ok");
    } catch {
      setCopy("manual");
    }
  }
  return (
    <details
      className="oauth-settings"
      ref={panel}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <span>Google 表格 · 自用 OAuth</span> ·{" "}
        {dirty ? "尚未保存" : saved ? "已保存" : "未设置"}
      </summary>
      {open && (
        <>
          <small>
            {
              "启用 Google Sheets API，将下方地址添加到 Web 客户端的已授权 JavaScript 来源。只需填写公开的客户端 ID，留空保存可清除。"
            }
          </small>
          <code>{location.origin}</code>
          <div className="agent-buttons">
            <button type="button" onClick={copyOrigin}>
              复制 JavaScript 来源
            </button>
            {copied && (
              <small role="status">
                {copied === "ok" ? "已复制" : "请选中上方地址手动复制"}
              </small>
            )}
          </div>
          <small>
            {
              "使用弹窗登录，无需填写重定向 URI。安装原生宏还需启用 Apps Script API。"
            }
          </small>
          <div className="pref-options">
            <label>
              Google OAuth 客户端 ID
              <input
                autoComplete="off"
                spellCheck={false}
                value={value}
                aria-invalid={result === "invalid"}
                onChange={(e) => draft(e.target.value)}
                placeholder="….apps.googleusercontent.com"
              />
            </label>
            {value && (
              <button type="button" onClick={() => draft("")}>
                清空客户端 ID
              </button>
            )}
            <button type="button" disabled={!dirty} onClick={save}>
              保存到本机
            </button>
          </div>
          {result === "invalid" ? (
            <p role="alert">
              请输入以 .apps.googleusercontent.com 结尾的 Web 客户端 ID。
            </p>
          ) : result === "failed" ? (
            <p role="alert">
              客户端 ID 未保存，请检查本机存储权限和空间后重试。
            </p>
          ) : dirty ? (
            <p role="status">请单独点击「保存到本机」应用 OAuth 更改。</p>
          ) : saved ? (
            <p role="status">已保存在本机，连接 Google 表格时会自动使用。</p>
          ) : result === "cleared" ? (
            <p role="status">已清除本机客户端 ID。</p>
          ) : null}
        </>
      )}
    </details>
  );
}

function keyOf(url) {
  try {
    return sheetKey(url);
  } catch {
    return "";
  }
}
// Restore the form once after visiting settings. Never carry over OAuth tokens,
// confirmation state or permission to install the optional Apps Script macro.
let pendingSheet;
export function SheetsFields({ run, done, event = "C109", onSettings }) {
  const localKey = event === "C109" ? "cmcomp.sheet" : "cmcomp.sheet." + event;
  const [client, configure] = useState(googleClientId);
  const draft = pendingSheet?.event === event ? pendingSheet : null;
  const [url, update] = useState(draft?.url ?? localStorage[localKey] ?? "");
  const key = keyOf(url);
  const [member, rename] = useState(
    draft?.member ?? localStorage[localKey + "." + key] ?? "",
  );
  useEffect(() => {
    pendingSheet = undefined;
  }, []);
  const [sdk, status] = useState(
    window.google?.accounts?.oauth2 ? "ready" : "loading",
  );
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!client) return;
    if (window.google?.accounts?.oauth2) {
      status("ready");
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () =>
      status(window.google?.accounts?.oauth2 ? "ready" : "error");
    script.onerror = () => status("error");
    document.head.append(script);
    return () => {
      script.onload = script.onerror = null;
      script.remove();
    };
  }, [client, attempt]);
  const [setup, promptSetup] = useState("");
  const [preview, setPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [needsClient, showSetup] = useState(false);
  const pending = React.useRef(null);
  function clearCheck() {
    promptSetup("");
    setPreview(null);
    showSetup(false);
    pending.current = null;
  }
  function connect(e, confirm = false) {
    const form = e.currentTarget.form;
    if (!form.reportValidity()) return;
    const native = new FormData(form).has("native");
    run(async () => {
      const id = member.trim().normalize("NFKC");
      sheetKey(url);
      memberTitle(id, event);
      // Keep this synchronous with the click so the sign-in window can open.
      setChecking(true);
      const identity = JSON.stringify([client, event, key, id, native]);
      const cached = pending.current?.identity === identity && pending.current;
      const confirmationKey = localKey + "." + key + ".confirmed";
      const approved =
        confirm && cached
          ? cached.memberIdentity
          : localStorage[confirmationKey];
      const mode =
        confirm && cached
          ? setup === "existing"
            ? "add"
            : setup === "macro"
              ? "install"
              : "initialize"
          : "add";
      try {
        const token = cached?.token || (await authorize(client, native));
        const session = await sheetsSession({
          url,
          id,
          token,
          native,
          event,
          mode,
          isConfirmedMember: (value) => value === approved,
        });
        if (session.setup) {
          if (!form.isConnected) return;
          pending.current = {
            identity,
            token,
            memberIdentity: session.memberIdentity || approved,
          };
          setPreview(session.setup === "existing" ? session : null);
          promptSetup(session.setup);
          return;
        }
        clearCheck();
        localStorage[localKey] = session.url;
        localStorage[localKey + "." + key] = id;
        localStorage[confirmationKey] = session.memberIdentity;
        done(session);
      } catch (error) {
        clearCheck();
        throw error;
      } finally {
        setChecking(false);
      }
    });
  }
  return (
    <>
      <label>
        共享表格链接
        <input
          name="sheet"
          type="url"
          required
          placeholder="https://docs.google.com/spreadsheets/d/…"
          value={url}
          onChange={(e) => {
            clearCheck();
            const next = e.target.value;
            const nextKey = keyOf(next);
            if (
              nextKey !== key &&
              (!member || member === localStorage[localKey + "." + key])
            )
              rename(localStorage[localKey + "." + nextKey] || "");
            update(next);
          }}
        />
      </label>
      {key && (
        <a href={url.trim()} target="_blank" rel="noreferrer">
          在 Google 表格中打开
        </a>
      )}
      <small>
        {
          "允许任何持链接者编辑的表格可在 Google 网页匿名编辑。应用通过 API 写入需使用有编辑权限的 Google 账号授权。"
        }
      </small>
      {client ? (
        <>
          <label>
            队内昵称
            <input
              name="member"
              required
              value={member}
              onChange={(e) => {
                clearCheck();
                rename(e.target.value);
              }}
              placeholder="例如 小林 或 neko_07"
            />
          </label>
          <small>
            {
              "昵称是你的分页 ID，请勿与队友重名。点击「添加」先检查表格格式，不会修改内容。"
            }
          </small>
          <label className="check">
            <input name="native" type="checkbox" onChange={clearCheck} />
            同时安装 Google 原生宏（需 Apps Script 授权）
          </label>
          {sdk === "error" ? (
            <button
              type="button"
              onClick={() => {
                status("loading");
                retry(attempt + 1);
              }}
            >
              登录组件加载失败，点击重试
            </button>
          ) : (
            <>
              <button
                type="button"
                className={setup ? "" : "primary"}
                disabled={sdk !== "ready" || checking}
                onClick={(e) => connect(e)}
              >
                {sdk !== "ready"
                  ? "正在加载 Google 登录…"
                  : checking && !setup
                    ? "正在检查表格…"
                    : setup
                      ? "重新检查"
                      : "添加"}
              </button>
              {setup && (
                <div className="sheet-setup" role="status">
                  <span>
                    {setup === "existing" ? (
                      <>
                        <strong>已有同名分页</strong>
                        <br />
                        {preview?.repo} · {preview?.branch}
                        <br />
                        <span>非空数据行</span> · {preview?.rowCount}
                        <br />
                        <span>
                          连接后，发布清单会覆盖此分页。若是队友的分页，请改用其他昵称。
                        </span>
                      </>
                    ) : setup === "member" ? (
                      "表格格式正确，还没有你的分页。创建后会更新总表公式。"
                    ) : setup === "macro" ? (
                      "表格格式正确。你选择了原生宏，安装后将连接队伍。"
                    ) : setup === "missing" ? (
                      "这张表还没有本届队伍格式。请初始化总表和个人分页，已有购买记录会保留。"
                    ) : (
                      "表格格式不匹配。请初始化以修复表头和汇总公式，已有购买记录会保留。"
                    )}
                  </span>
                  <button
                    type="button"
                    className="primary"
                    disabled={checking}
                    onClick={(e) => connect(e, true)}
                  >
                    {checking
                      ? "正在连接…"
                      : setup === "existing"
                        ? "确认这是我的分页"
                        : setup === "member"
                          ? "创建个人分页"
                          : setup === "macro"
                            ? "安装原生宏"
                            : "初始化表格"}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <button
            type="button"
            className="primary"
            onClick={(e) => {
              if (!e.currentTarget.form.reportValidity()) return;
              run(async () => {
                sheetKey(url);
                showSetup(true);
              });
            }}
          >
            添加
          </button>
          {needsClient ? (
            <div className="sheet-setup" role="status">
              链接格式正确。请先配置 Google 授权，再添加表格以检查分页和表头。
            </div>
          ) : (
            <small>
              本机未配置 OAuth。已有 Apps Script 队伍链接可直接加入。
            </small>
          )}
        </>
      )}
      {onSettings ? (
        <button
          type="button"
          disabled={checking}
          onClick={() => {
            pendingSheet = { event, url, member };
            if (!client && key) {
              try {
                localStorage[localKey] = url.trim();
              } catch {
                // The in-memory draft still survives the settings round trip.
              }
            }
            sessionStorage["cmcomp.googleSetup"] = "1";
            onSettings();
          }}
        >
          配置自己的 OAuth
        </button>
      ) : (
        <GoogleOAuthSettings
          onSave={(next) => {
            clearCheck();
            configure(next);
          }}
        />
      )}
    </>
  );
}
