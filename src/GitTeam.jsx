import { locale, tr } from "./i18n.js";
import { GasInvite } from "./GasTeam.jsx";
import React, { useState } from "react";
import { connectGithub, offlineGithub } from "./github";
import { preserveSheetProgress, refreshed } from "./gitSync";
export { useGitSync } from "./useGitSync";
import { combined, makeTable, rowKey, TeamItemConflict } from "./tables";
import { personalApi } from "./personal";
import { inLibrary } from "./library.js";
import { boothMatcher } from "./layout";
import { RefreshCw, Upload } from "lucide-react";

export async function githubSession(values) {
  const client = values.offline
    ? await offlineGithub(values)
    : await connectGithub(values);
  const repo = values.repo.trim(),
    branch = values.branch.trim() || "cmcomp-data";
  const records = await client.read();
  return {
    repo,
    branch,
    client,
    records,
    team: combined(repo, client.login, records, client.teamId, client.event),
  };
}
export function GitFields() {
  const [offline, toggle] = useState(() => navigator.onLine === false);
  return (
    <>
      <p>每位成员使用自己的 GitHub 账号，表格在本机加密和解密。</p>
      <label>
        共享仓库
        <input
          required
          name="repo"
          placeholder="owner/repository"
          defaultValue={localStorage["cmcomp.repo"]}
        />
      </label>
      <label>
        数据分支
        <input
          required
          name="branch"
          defaultValue={localStorage["cmcomp.branch"] || "cmcomp-data"}
        />
      </label>
      <label className="check">
        <input
          name="offline"
          type="checkbox"
          checked={offline}
          onChange={(e) => toggle(e.target.checked)}
        />
        只读打开上次保存的加密快照
      </label>
      {!offline && (
        <>
          <label>
            个人 GitHub 令牌
            <input name="token" type="password" autoComplete="off" required />
          </label>
          <small>
            使用可访问该仓库的令牌，发布需要 Contents
            读写权限。不要和队友共享个人令牌。
          </small>
        </>
      )}
      <label>
        队伍共享密钥
        <input required name="secret" type="password" autoComplete="off" />
      </label>
      <small>
        密钥仅在本次会话持有。
        {offline
          ? "离线打开无需令牌，不会访问 GitHub。"
          : "初次连接只拉取，密文保存在本机供离线使用。发布时才会创建数据分支。"}
      </small>
    </>
  );
}
export function GitPublish({ connection, run, done }) {
  const { repo, branch, client, records } = connection;
  const personal = React.useMemo(() => {
    const all = connection.personal;
    const ordered = new Set(all.items.map((i) => i.boothId));
    return {
      ...all,
      booths: all.booths.filter((b) => inLibrary(b, ordered.has(b.id))),
    };
  }, [connection.personal]);
  const sheets = connection.kind === "sheets";
  const mine = records.find((r) => r.login === client.login);
  const [selected, choose] = useState(
    () => new Set((mine?.table.booths || []).map(rowKey)),
  );
  const [filter, search] = useState("");
  const [notes, include] = useState(connection.auto?.notes || false);
  const [automatic, setAutomatic] = useState(!!connection.auto);
  const ids = personal.booths
    .filter((b) => selected.has(rowKey(b)))
    .map((b) => b.id);
  const auto = automatic && ids.length ? { ids, notes } : null;
  const localKeys = new Set(personal.booths.map(rowKey));
  const remote = (mine?.table.booths || []).filter(
    (b) => !localKeys.has(rowKey(b)),
  );
  const visible = [...personal.booths, ...remote].filter(boothMatcher(filter));
  let table, conflict;
  try {
    table = makeTable(personal, selected, mine?.table, notes);
  } catch (error) {
    if (!(error instanceof TeamItemConflict)) throw error;
    conflict = error.message;
  }
  function toggle(rows, checked) {
    const next = new Set(selected);
    for (const r of rows)
      checked ? next.add(rowKey(r)) : next.delete(rowKey(r));
    choose(next);
  }
  return (
    <>
      <small>
        {repo} · {branch} · @{client.login}
      </small>
      <p>
        勾选的个人摊位、公开链接、摊位进度（含进度备注）及关联购买记录会组成你的表格。取消勾选会从已发布的表中移除该行。队友的表保持不变。
      </p>
      <input
        type="search"
        aria-label="筛选发布摊位"
        value={filter}
        placeholder="搜索桌号、社团或备注"
        onChange={(e) => search(e.target.value)}
      />
      <div className="links">
        <button type="button" onClick={() => toggle(visible, true)}>
          选中筛选结果
        </button>
        <button type="button" onClick={() => toggle(visible, false)}>
          取消所选范围
        </button>
      </div>
      <div className="publish-list">
        {visible.map((b) => (
          <label key={b.id} className="check">
            <input
              type="checkbox"
              checked={selected.has(rowKey(b))}
              onChange={(e) => toggle([b], e.target.checked)}
            />
            D{b.day} · {b.hall} {b.space}　{b.name}
            {!localKeys.has(rowKey(b)) ? "（仅远端）" : ""}
          </label>
        ))}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={notes}
          onChange={(e) => include(e.target.checked)}
        />
        同时分享本机所选摊位的备注
      </label>
      {remote.some((b) => selected.has(rowKey(b)) && b.note) && (
        <small>
          关闭此选项仍会保留仅远端摊位的已分享备注。取消勾选该摊位可将整行移出共享表格。
        </small>
      )}
      {sheets ? (
        <small>
          仅远端的行会保留。发布到 Google 表格后，协作者可直接查看和编辑。
        </small>
      ) : (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={automatic && !!ids.length}
              disabled={!ids.length}
              onChange={(e) => setAutomatic(e.target.checked)}
            />
            本次连接自动同步所选的 {ids.length} 个本机摊位
          </label>
          <small>
            自动同步包含所选摊位之后新增的购买项，备注沿用上方选择。恢复联网后自动发布。断开或刷新即停止，未同步的修改仍在个人版。
          </small>
          <small>
            仅仓库中的行保留原内容。Git 历史会保留旧密文，文件名和提交作者可见。
          </small>
        </>
      )}
      {conflict && <p role="alert">{conflict}</p>}
      <button
        className="primary"
        disabled={!!conflict || (!mine && !selected.size)}
        type="button"
        onClick={() =>
          run(async (latest = connection) => {
            const mine = latest.records.find((r) => r.login === client.login);
            const table = preserveSheetProgress(
              latest,
              makeTable(personal, selected, mine?.table, notes),
            );
            if (
              !confirm(
                "将替换 @" +
                  client.login +
                  (sheets ? " 的 Google 个人分页，共 " : " 的加密表格，共 ") +
                  table.booths.length +
                  " 个摊位、" +
                  table.items.length +
                  " 项物品。" +
                  (auto ? "本次连接还会自动发布这些摊位的后续修改。" : "") +
                  "确认发布？",
              )
            )
              return;
            await client.write(table, mine?.sha || null);
            const next = client.rows();
            done(
              {
                ...latest,
                personal: null,
                auto,
                warning: "",
                delayed: false,
                records: next,
                team: combined(
                  repo,
                  client.login,
                  next,
                  client.teamId,
                  client.event,
                ),
              },
              sheets
                ? "已更新我的个人分页"
                : auto
                  ? "已发布并开启自动同步"
                  : "已发布我的加密表格",
            );
          })
        }
      >
        <Upload />
        {sheets ? "发布到个人分页" : "加密发布"}
        {table && (
          <> · {table.booths.length} 摊 / {table.items.length} 项</>
        )}
      </button>
    </>
  );
}
export function GitManage({
  connection,
  run,
  done,
  disconnect,
  publish,
  view,
}) {
  const { repo, branch, client, records } = connection;
  const [deleted, setDeleted] = useState(!!client.removed);
  return (
    <>
      <strong>
        {repo} · {branch}
      </strong>
      <small>
        当前身份 @{client.login} ·{" "}
        {client.offline ? "离线只读" : "共用摊位进度，各自维护购买需求"}
      </small>
      {connection.gas && <GasInvite connection={connection} />}
      {connection.kind === "sheets" ? (
        <a target="_blank" rel="noreferrer" href={connection.url}>
          打开 Google 表格 ·{" "}
          {connection.installed ? "原生宏及实时汇总" : "实时汇总"}
        </a>
      ) : (
        <small>
          {deleted
            ? "本机快照已移除"
            : client.cachedAt
              ? "离线快照 · " + new Date(client.cachedAt).toLocaleString(locale)
              : "本次未能保存离线快照"}
        </small>
      )}
      {connection.warning && <p role="alert">{connection.warning}</p>}
      {connection.auto && (
        <>
          <p role="status">
            自动同步 {connection.auto.ids.length} 个本机摊位
            {connection.syncing
              ? " · 同步中"
              : connection.delayed
                ? " · 等待网络恢复"
                : ""}
            。回到个人版修改，关闭此面板后继续同步。
          </p>
          <button
            type="button"
            disabled={connection.syncing}
            onClick={() =>
              done(
                { ...connection, auto: null, delayed: false },
                "已停止自动同步",
              )
            }
          >
            停止自动同步
          </button>
        </>
      )}
      {records.map((r) => (
        <div key={r.login}>
          @{r.login}　
          {tr("{booths} 个摊位 · {items} 项物品")
            .replace("{booths}", r.table.booths.length)
            .replace("{items}", r.table.items.length)}
        </div>
      ))}
      {!client.offline && (
        <>
          <button
            type="button"
            disabled={connection.syncing}
            className="primary"
            onClick={() =>
              run(async (latest = connection) =>
                publish({
                  ...latest,
                  personal: await personalApi(
                    "team",
                    "GET",
                    undefined,
                    client.event,
                  ),
                }),
              )
            }
          >
            <Upload />
            选择并发布我的表格
          </button>
          <button
            type="button"
            disabled={connection.syncing}
            onClick={() =>
              run(async (latest = connection) => {
                const rows = await client.read();
                done(
                  refreshed(latest, rows),
                  tr("已拉取 {n} 份表格").replace("{n}", rows.length),
                );
              })
            }
          >
            <RefreshCw />
            拉取全队表格
          </button>
        </>
      )}
      {client.cachedAt && !deleted && (
        <button
          type="button"
          disabled={connection.syncing}
          onClick={() =>
            run(async () => {
              await client.clearSnapshot();
              setDeleted(true);
            })
          }
        >
          清除本机快照
        </button>
      )}
      <button type="button" onClick={view}>
        查看合并地图
      </button>
      <button disabled={connection.syncing} type="button" onClick={disconnect}>
        {connection.kind === "sheets" ? "断开 Google 表格" : "断开 GitHub"}
      </button>
    </>
  );
}
