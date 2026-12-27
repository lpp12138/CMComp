import React, { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { locale, tr } from "./i18n.js";
import { teamRoot } from "./client.js";
import { desktop, inviteBase, mobile, pages } from "./runtime.js";
import { recoveryLink, teamRecovery } from "./teamEndpoint.js";

export function RecoveryFields({ initial }) {
  const [value, change] = useState(initial);
  const input = useRef(null);
  useEffect(() => {
    // The parent focuses the dialog heading when replacing an open form.
    if (!initial) queueMicrotask(() => input.current?.focus());
  }, [initial]);
  let server, problem;
  if (value.trim()) {
    try {
      server = teamRecovery(value).server;
    } catch (error) {
      problem = error.message;
    }
  }
  return (
    <>
      <label>
        {tr("个人恢复链接或恢复码")}
        <input
          ref={input}
          type="password"
          name="resume"
          autoComplete="off"
          required
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {problem && <small role="alert">{tr(problem)}</small>}
      {server ? (
        <small style={{ overflowWrap: "anywhere" }}>
          {tr("队伍服务器")} · {server}
        </small>
      ) : (
        <label>
          {tr("队伍服务器")}
          <input
            type="url"
            name="server"
            defaultValue={teamRoot() || (pages ? "" : location.origin)}
            required
          />
        </label>
      )}
      <small>{tr("请确认这是你自己的恢复链接，且服务器地址正确。")}</small>
      <label className="check" key={server}>
        <input type="checkbox" name="syncPersonal" />
        {tr("同步个人购买需求（会合并并上传本机清单）")}
      </label>
    </>
  );
}

export function CopyRecovery({ event, token, run, privateList }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          disabled={!privateList.available}
          checked={privateList.enabled}
          onChange={privateList.toggle}
        />
        {tr("同步个人购买需求")}
      </label>
      <small>
        {tr(
          "合并本机和服务器的购买需求。队友看不到未分享的需求，服务器管理员可读取。",
        )}
      </small>
      {privateList.enabled && (
        <small role="status">
          {tr(privateList.status || "个人清单待同步")}
        </small>
      )}
      {privateList.lastSuccess && (
        <small>
          {tr("上次同步成功")} · {new Date(privateList.lastSuccess).toLocaleString(locale)}
        </small>
      )}
      {privateList.enabled && !privateList.conflict && (
        <button type="button" onClick={privateList.syncNow}>
          {tr("立即同步")}
        </button>
      )}
      {privateList.conflict && (
        <>
          <button type="button" onClick={() => privateList.choose("local")}>
            {tr("保留本机修改")}
          </button>
          <button type="button" onClick={() => privateList.choose("server")}>
            {tr("保留服务器修改")}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() =>
          run(async () => {
            const link = recoveryLink(
              inviteBase(),
              event,
              teamRoot() || location.origin,
              token,
            );
            try {
              await navigator.clipboard.writeText(link);
              setManual("");
              setCopied(true);
            } catch {
              setCopied(false);
              setManual(link);
            }
          })
        }
      >
        <Copy />
        {tr(copied ? "个人恢复链接已复制" : "复制个人恢复链接")}
      </button>
      {manual && (
        <textarea
          aria-label={tr("长按复制")}
          value={manual}
          readOnly
          onFocus={(e) => e.target.select()}
        />
      )}
      <small>
        {desktop || mobile
          ? tr(
              "在另一台设备的「恢复个人身份」中粘贴链接。请勿分享，服务器须可访问。",
            )
          : tr("在另一台设备打开链接即可恢复身份。链接等同于密码，请勿分享。")}
      </small>
    </>
  );
}
