import { tr } from "./i18n.js";
import { validateTable } from "./cloudValidation.js";
import { memberRecord, encodeRows } from "./sheets.js";
import { memberTitle } from "./sheetsMacro.js";
import { boothKey, combined } from "./tables.js";

export function gasUrl(value) {
  const match = String(value ?? "")
    .trim()
    .match(
      /^https:\/\/script\.google\.com\/(?:a\/[^/?#]+\/)?macros\/(?:u\/\d+\/)?s\/([\w-]+)\/exec\/?(?:[?#].*)?$/i,
    );
  if (!match) throw Error("请粘贴以 /exec 结尾的 Apps Script 部署链接");
  return "https://script.google.com/macros/s/" + match[1] + "/exec";
}

const unavailable = "无法连接 Apps Script，请检查网络和部署权限";
const deployment = "请确认 Apps Script 已部署为允许任何人访问的 Web 应用";
const incomplete = "Google 表格读取不完整，请重试";
function failure(message, status) {
  return Object.assign(Error(message), {
    status,
    retryable: status === 429 || status >= 500,
  });
}

async function post(url, body) {
  // Keep this a simple CORS request. Apps Script's Content Service responds
  // via a one-time redirect and the web app has no OPTIONS handler.
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      credentials: "omit",
      redirect: "follow",
      signal: AbortSignal.timeout(45000),
      body,
    });
  } catch (error) {
    throw failure(unavailable, error.name === "TimeoutError" ? 504 : 503);
  }
  if (!response.ok) {
    if (response.status === 429 || response.status >= 500)
      throw failure(unavailable, response.status);
    if (response.status === 403) {
      const body = await response.text().catch(() => "");
      const limited =
        /quota|rate.?limit/i.test(body) ||
        !!response.headers.get("retry-after");
      throw Object.assign(failure(limited ? unavailable : deployment, 403), {
        retryable: limited,
      });
    }
    throw failure(deployment, 401);
  }
  const text = await response.text().catch(() => {
    throw failure(unavailable, 503);
  });
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    if (text.trimStart().startsWith("<")) throw failure(deployment, 401);
    throw failure(incomplete, 502);
  }
  if (result?.ok === false) {
    const status =
      {
        AUTH: 401,
        SETUP: 401,
        INVALID: 400,
        CONFLICT: 409,
        BUSY: 503,
        ERROR: 502,
      }[result.code] || 502;
    const message = result.error || incomplete;
    const prefix = [
      "分页标记重复，请检查",
      "总表重复或改名，请检查",
      "个人分页重复或改名，请检查",
      "分页名称已占用，现有内容未修改：",
    ].find((text) => message.startsWith(text));
    throw failure(
      prefix ? tr(prefix) + message.slice(prefix.length) : message,
      status,
    );
  }
  if (!result?.ok || !result.id || !Array.isArray(result.members))
    throw failure(incomplete, 502);
  return result;
}

export async function gasSession({ url, key, id, event = "C109" }) {
  const login = String(id ?? "")
    .normalize("NFKC")
    .trim();
  const branch = memberTitle(login, event);
  const gas = { url: gasUrl(url), key: String(key ?? "").trim() };
  if (!gas.key) throw Error("请填写队伍密钥");
  let sheetId, records, pendingRead;
  let generation = 0;
  async function request(action, fields) {
    const started = generation;
    const body = JSON.stringify({
      action,
      key: gas.key,
      event,
      login,
      ...fields,
    });
    if (globalThis.navigator?.onLine === false) throw failure(unavailable, 503);
    let result;
    try {
      result = await post(gas.url, body);
    } catch (err) {
      // Replay exactly the same version and rows once for a dropped response
      // or a busy sheet. Longer outages are handled by the team's offline queue.
      if (err.status !== 503 || globalThis.navigator?.onLine === false)
        throw err;
      await new Promise((resolve) => setTimeout(resolve, 750));
      result = await post(gas.url, body);
    }
    if (sheetId && result.id !== sheetId) throw failure(deployment, 401);
    // A refresh started before a successful write must not restore stale rows.
    if (action === "read" && generation !== started) return;
    const prior = new Map(records?.map((entry) => [entry.login, entry]));
    const next = result.members.map(({ login: owner, sha, rows }) => {
      if (!owner || !sha || !Array.isArray(rows))
        throw failure(incomplete, 502);
      const cached = prior.get(owner);
      if (cached?.sha === sha) return cached;
      return memberRecord(rows, owner, sha, event, login);
    });
    if (!next.some((row) => row.login === login))
      throw failure("个人分页已移除，请重新连接", 401);
    sheetId = result.id;
    if (action === "write") generation++;
    if (
      records?.length !== next.length ||
      next.some((r, i) => r !== records[i])
    )
      records = next;
    return result;
  }
  const { title: repo } = await request("join");
  function read() {
    if (pendingRead?.generation === generation) return pendingRead.promise;
    const promise = request("read")
      .then(() => records)
      .finally(() => {
        if (pendingRead?.promise === promise) pendingRead = null;
      });
    pendingRead = { generation, promise };
    return promise;
  }
  async function write(table, expected, baseline = records) {
    validateTable(table, event);
    try {
      const before = baseline.find((r) => r.login === login)?.table;
      const signature = (b) =>
        JSON.stringify([
          boothKey(b),
          b.progressAt,
          b.progress,
          b.progressNote || "",
        ]);
      const prior = new Set(
        [...(before?.booths || []), ...(before?.updates || [])].map(signature),
      );
      const editing = [...table.booths, ...(table.updates || [])].some(
        (b) => b.progressAt && !prior.has(signature(b)),
      );
      await request("write", {
        expected,
        rows: encodeRows(table, login),
        ...(editing
          ? {
              progressVersions: Object.fromEntries(
                baseline.map((r) => [r.login, r.sha]),
              ),
            }
          : {}),
      });
    } catch (error) {
      // The team queue uses rows() to restore the latest sheet on conflict.
      if (error.status === 409) {
        generation++;
        await read();
      }
      throw error;
    }
  }
  const client = {
    versionedWrite: true,
    login,
    event,
    read,
    write,
    rows: () => records,
    teamId: "sheets:" + sheetId + (event === "C109" ? "" : ":" + event),
  };
  return {
    kind: "sheets",
    gas,
    repo,
    branch,
    client,
    records,
    warning: records
      .map((r) => r.warning)
      .filter(Boolean)
      .join(" "),
    url: "https://docs.google.com/spreadsheets/d/" + sheetId + "/edit",
    team: combined(repo, login, records, client.teamId, event),
  };
}
