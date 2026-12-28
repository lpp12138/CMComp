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

function purchaseSummary(item, other) {
  if (!item) return tr("物品已删除");
  const details = [
    item.name,
    `${tr("数量")} ${item.quantity} ${tr("· 已购")} ${item.purchased ?? 0}`,
  ];
  if (item.price !== other?.price) details.push(`${tr("单价")} ¥${item.price}`);
  if (item.limit !== other?.limit)
    details.push(`${tr("限购数量")} ${item.limit ?? "—"}`);
  if (item.bundle !== other?.bundle)
    details.push(`${tr("套装说明")} ${item.bundle || "—"}`);
  return details.join(" · ");
}

function PurchaseConflicts({ privateList }) {
  const { conflicts } = privateList;
  const [review, setReview] = useState(null);
  const sides = review?.conflicts === conflicts ? review.sides : [];
  function choose(selection) {
    const reduces = conflicts.some((row, i) => {
      const side = selection[i];
      const opposite = side === "local" ? "server" : "local";
      return (row[side]?.purchased ?? 0) < (row[opposite]?.purchased ?? 0);
    });
    if (
      reduces &&
      !window.confirm(
        tr("此选择会减少已购数量，可能导致重复购买。仍要继续吗？"),
      )
    )
      return;
    privateList.choose(selection);
  }
  const multiple = conflicts.length > 1;
  return (
    <>
      {conflicts.map((row, i) => (
        <div key={row.id}>
          {["local", "server"].map((side) => (
            <label key={side} className="check">
              {multiple && (
                <input
                  type="radio"
                  name={"purchase-conflict-" + i}
                  checked={sides[i] === side}
                  onChange={() => {
                    const next = [...sides];
                    next[i] = side;
                    setReview({ conflicts, sides: next });
                  }}
                />
              )}
              {side === "local" ? tr("本机") : tr("服务器")} ·{" "}
              {purchaseSummary(
                row[side],
                side === "local" ? row.server : row.local,
              )}
            </label>
          ))}
        </div>
      ))}
      {multiple ? (
        <button
          type="button"
          disabled={!conflicts.every((_, i) => sides[i])}
          onClick={() => choose(sides)}
        >
          {tr("确认所选记录")}
        </button>
      ) : (
        <>
          <button type="button" onClick={() => choose(["local"])}>
            {tr("保留本机修改")}
          </button>
          <button type="button" onClick={() => choose(["server"])}>
            {tr("保留服务器修改")}
          </button>
        </>
      )}
    </>
  );
}

export function PersonalSyncSettings({ privateList }) {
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
      {privateList.conflict && <PurchaseConflicts privateList={privateList} />}
    </>
  );
}

export function CopyRecovery({ event, token, run, privateList }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  return (
    <>
      <PersonalSyncSettings privateList={privateList} />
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
