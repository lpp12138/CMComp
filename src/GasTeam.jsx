import React, { useState } from "react";
import { Copy, ExternalLink, Users } from "lucide-react";
import code from "../google-apps-script/Code.gs?raw";
import { wikiUrl } from "./i18n.js";
import { gasSession, gasUrl } from "./gasClient.js";
import { googleTemplateUrl } from "./client.js";
import { SheetsFields } from "./SheetsTeam.jsx";
import { eventKey } from "./events.js";
import { inviteBase, desktop, mobile } from "./runtime.js";

export function takeGasInvite() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has("gas")) return "";
  const link = location.href;
  history.replaceState(history.state, "", location.pathname + location.search);
  return link;
}

function parseLink(value, event) {
  const link = URL.parse(value.trim());
  if (!link) throw Error("请粘贴完整的队伍连接链接");
  const params = new URLSearchParams(link.hash.slice(1));
  const season = link.searchParams.get("event");
  if (season && season !== event) throw Error("邀请所属届次不同，请先切换活动");
  const url = gasUrl(params.get("gas") || value.trim());
  const key = params.get("key");
  if (!key) throw Error("链接缺少队伍密钥，请复制表格菜单中的完整链接");
  return { url, key };
}

function CopyButton({ value, children }) {
  const [status, set] = useState("");
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("ok");
          } catch {
            set("manual");
          }
        }}
      >
        <Copy size={16} />
        {children}
      </button>
      {status === "ok" && <small role="status">已复制</small>}
      {status === "manual" && (
        <textarea
          aria-label="长按复制"
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
        />
      )}
    </>
  );
}

export function GasInvite({ connection }) {
  const { gas, client } = connection;
  const link = new URL(inviteBase());
  link.searchParams.set("event", client.event);
  link.hash = new URLSearchParams({ gas: gas.url, key: gas.key }).toString();
  return (
    <div className="gas-guide">
      <CopyButton value={link.href}>复制队伍邀请链接</CopyButton>
      <small>链接含队伍密钥，持有者可读写共享数据。只发给队友。</small>
      {desktop && (
        <small>
          本机地址需队友也运行 CMComp。其他设备可在 Google 表格入口粘贴此链接。
        </small>
      )}
    </div>
  );
}

export function GoogleTeam({ invite, event, ...props }) {
  const [direct, choose] = useState(false);
  if (mobile) return <GasFields {...props} event={event} invite={invite} />;
  return (
    <>
      <div className="reader-switch">
        <button
          type="button"
          aria-pressed={!direct}
          onClick={() => choose(false)}
        >
          Apps Script
        </button>
        <button
          type="button"
          aria-pressed={direct}
          onClick={() => choose(true)}
        >
          自用 OAuth
        </button>
      </div>
      {direct ? (
        <SheetsFields {...props} event={event} />
      ) : (
        <GasFields {...props} event={event} invite={invite} />
      )}
    </>
  );
}
function ManualSetup() {
  return (
    <>
      <li>
        <a href="https://sheets.new/" target="_blank" rel="noreferrer">
          新建 Google 表格
        </a>{" "}
        · 打开「扩展程序 → Apps Script」。
      </li>
      <li>
        用下方脚本替换空白项目中的示例代码并保存。
        <CopyButton value={code}>复制部署脚本</CopyButton>
        <details>
          <summary>Code.gs</summary>
          <textarea
            style={{ width: "100%", fontFamily: "monospace" }}
            rows={8}
            aria-label="Code.gs"
            readOnly
            value={code}
            onFocus={(e) => e.target.select()}
          />
        </details>
      </li>
    </>
  );
}

function GasFields({ event, invite, run, done }) {
  const template = googleTemplateUrl();
  const saved = eventKey("cmcomp.gas", event);
  const [link, setLink] = useState(invite || sessionStorage[saved] || "");
  const [id, rename] = useState(() => {
    try {
      return localStorage[saved + "." + parseLink(link, event).url] || "";
    } catch {
      return "";
    }
  });
  function join(e) {
    if (!e.currentTarget.form.reportValidity()) return;
    run(async () => {
      const { url, key } = parseLink(link, event);
      const connection = await gasSession({ url, key, id, event });
      sessionStorage[saved] = url + "#key=" + encodeURIComponent(key);
      localStorage[saved + "." + url] = connection.client.login;
      done(connection);
    });
  }
  return (
    <>
      <small>使用队伍链接加入，无需登录 Google 或配置 OAuth。</small>
      <label>
        队伍连接链接
        <input
          type="url"
          autoComplete="off"
          name="gas"
          placeholder="https://script.google.com/…/exec#key=…"
          required
          value={link}
          onChange={(e) => setLink(e.target.value.trim())}
        />
      </label>
      <label>
        队内昵称
        <input
          name="member"
          required
          autoComplete="off"
          value={id}
          onChange={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              join(e);
            }
          }}
        />
      </label>
      <small>使用唯一昵称创建个人分页。再次加入时使用原昵称。</small>
      <button type="button" className="primary" onClick={join}>
        <Users size={16} />
        添加
      </button>
      <details className="gas-guide">
        <summary>队长首次设置</summary>
        <a href={wikiUrl("Apps-Script")} target="_blank" rel="noreferrer">
          队长图文教程
          <ExternalLink size={14} aria-hidden="true" />
        </a>
        <ol>
          {template ? (
            <li>
              <a
                className="primary"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  padding: "9px 12px",
                  borderRadius: 9,
                  fontWeight: 600,
                  marginBottom: 6,
                }}
                href={template}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink aria-hidden="true" />
                复制 Google 表格模板
              </a>
              副本已包含脚本。请在副本中打开「扩展程序 → Apps Script」。
              <details>
                <summary>无法复制模板？手动安装脚本</summary>
                <ol>
                  <ManualSetup />
                </ol>
              </details>
            </li>
          ) : (
            <ManualSetup />
          )}
          <li>
            选择「部署 → 新建部署 → Web
            应用」，以自己的身份执行，访问权限选「任何人」。完成 Google 授权。
          </li>
          <li>
            {
              "复制正式网址（/exec）。刷新表格，打开「CMComp → 初始化并查看连接信息」，按提示填写网址，再把含密钥的链接粘贴到上方。"
            }
          </li>
        </ol>
        <small>表格可保持私有。连接后在队伍管理中复制邀请链接。</small>
      </details>
    </>
  );
}
