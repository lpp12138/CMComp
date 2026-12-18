import {
  migrateSnapshot,
  readSnapshot,
  saveSnapshot,
  forgetSnapshot,
} from "./githubCache.js";
function namespace(repo, branch, event) {
  if (!/^C\d+$/.test(event)) throw Error("请选择活动");
  return {
    folder: "cmcomp/" + event + "/members",
    cacheKey: [branch, event],
    teamId: "github:" + JSON.stringify([repo, branch, event]),
  };
}
const suffix = ".enc.json";
const limit = 1_000_000; // Contents API returns inline Base64 up to 1 MB.
const utf8 = new TextEncoder();
const text = new TextDecoder();
const tooBig = "加密表格超过 1 MB，请减少数据或改用图片链接";
const conflict = "队伍表格已发生变化，请先拉取最新版本再合并发布";
const emptyRepo = "仓库尚无提交，请先在 GitHub 创建 README 初始化仓库";

function base64(bytes) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}

function bytes(encoded) {
  return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
}

async function tableCipher(secret, repo, branch) {
  if (!globalThis.crypto?.subtle)
    throw Error(
      "加解密需要 HTTPS 或本机 localhost，请使用支持 Web Crypto 的浏览器",
    );
  const material = await crypto.subtle.importKey(
    "raw",
    utf8.encode(secret),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = (salt) =>
    crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  const params = (path, iv) => ({
    name: "AES-GCM",
    iv,
    additionalData: utf8.encode(
      JSON.stringify(["cmcomp-v1", repo, branch, path]),
    ),
  });
  return {
    async seal(path, table) {
      const plain = utf8.encode(JSON.stringify(table));
      if (plain.length > limit * 0.75) throw Error(tooBig);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        params(path, iv),
        await key(salt),
        plain,
      );
      const file = utf8.encode(
        JSON.stringify({
          v: 1,
          salt: base64(salt),
          iv: base64(iv),
          ciphertext: base64(new Uint8Array(cipher)),
        }),
      );
      if (file.length > limit) throw Error(tooBig);
      return base64(file);
    },
    async open(path, content) {
      try {
        const envelope = JSON.parse(text.decode(bytes(content)));
        if (envelope.v !== 1) throw Error("version");
        const plain = await crypto.subtle.decrypt(
          params(path, bytes(envelope.iv)),
          await key(bytes(envelope.salt)),
          bytes(envelope.ciphertext),
        );
        return JSON.parse(text.decode(plain));
      } catch {
        throw Error("无法解密 " + path + "，请检查队伍密钥或文件版本");
      }
    },
  };
}

export async function offlineGithub({ repo, branch, secret, event = "C109" }) {
  repo = repo.trim().toLowerCase();
  branch = branch?.trim() || "cmcomp-data";
  const { folder, cacheKey, teamId } = namespace(repo, branch, event);
  const legacy = event === "C109" ? branch : branch + "@" + event;
  const current = await readSnapshot(repo, cacheKey);
  const saved =
    current === undefined ? await readSnapshot(repo, legacy) : current;
  // Empty legacy snapshots have no authenticated file to prove their scope.
  if (!saved || (!current && !saved.files.length))
    throw Error("本机尚无此仓库和分支的离线表格，请先联网拉取一次");
  const cipher = await tableCipher(secret, repo, branch);
  const records = [];
  for (const { login, sha, content } of saved.files) {
    const table = await cipher.open(folder + "/" + login + suffix, content);
    records.push({ login, sha, table });
  }
  // Verify branch and event via authenticated decryption before adopting a legacy key.
  if (!current && records.length)
    await migrateSnapshot(repo, legacy, cacheKey, saved);
  return {
    login: saved.login,
    event,
    teamId,
    offline: true,
    cachedAt: saved.at,
    async clearSnapshot() {
      await forgetSnapshot(repo, cacheKey);
      this.cachedAt = null;
      this.removed = true;
    },
    read: async () => records,
  };
}

export async function connectGithub({
  repo,
  branch,
  token,
  secret,
  event = "C109",
}) {
  repo = repo?.trim().toLowerCase();
  branch = branch?.trim() || "cmcomp-data";
  token = token?.trim();
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repo || "") ||
    repo.split("/").some((s) => s === "." || s === "..")
  )
    throw Error("请按 owner/repo 填写 GitHub 仓库");
  if (!token || !secret?.trim())
    throw Error("请填写个人 GitHub 令牌和队伍共享密钥");
  if (branch.split("/").some((s) => !s || s === "." || s === ".."))
    throw Error("请检查数据分支名称");
  const cipher = await tableCipher(secret, repo, branch);
  const { folder, cacheKey, teamId } = namespace(repo, branch, event);
  const root = "/repos/" + repo;
  const cache = new Map();
  const encrypted = new Map();
  let cachedAt = null,
    removed = false;
  async function remember() {
    if (!globalThis.indexedDB) return;
    try {
      await saveSnapshot(repo, cacheKey, login, [...encrypted.values()]);
      cachedAt = Date.now();
      removed = false;
    } catch {
      // Cache quota failures must not turn an accepted Git commit into a retry.
      cachedAt = null;
    }
  }
  async function request(route, method = "GET", payload, optional = false) {
    let res;
    try {
      res = await fetch("https://api.github.com" + route, {
        method,
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: "Bearer " + token,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
    } catch {
      throw Object.assign(Error("无法连接 GitHub，请检查网络后重新拉取"), {
        retryable: true,
      });
    }
    if (optional && res.status === 404) return null;
    const limited =
      res.status === 403 &&
      (res.headers?.get("x-ratelimit-remaining") === "0" ||
        res.headers?.get("retry-after") ||
        /rate limit/i.test(await res.text().catch(() => "")));
    const failure = (message) =>
      Object.assign(Error(message), {
        status: res.status,
        retryable: Boolean(limited) || res.status === 429 || res.status >= 500,
      });
    if (res.status === 401) throw failure("GitHub 令牌无效或已过期");
    if (res.status === 429 || (res.status === 403 && limited))
      throw failure("GitHub 请求已限流，请稍后再试");
    if (res.status === 403)
      throw failure("GitHub 拒绝访问，请确认仓库 Contents 读写权限及分支规则");
    if (res.status === 404)
      throw failure("找不到 GitHub 仓库或文件，请检查仓库名称与访问权限");
    if (res.status === 409 && method === "GET") throw failure(emptyRepo);
    if (res.status === 409 || res.status === 422)
      throw Object.assign(Error(conflict), { status: res.status });
    if (!res.ok) throw failure("GitHub 请求失败（" + res.status + "）");
    return res.json().catch(() => {
      throw Object.assign(failure("GitHub 响应不完整，请重新拉取"), {
        retryable: true,
      });
    });
  }
  async function defaultBranch() {
    const info = await request(root);
    if (!info.default_branch) throw Error(emptyRepo);
    if (
      ["main", "master", info.default_branch.toLowerCase()].includes(
        branch.toLowerCase(),
      )
    )
      throw Error("请另选独立的数据分支，不能使用默认分支、main 或 master");
    return info.default_branch;
  }
  const ref = (name) =>
    request(
      root +
        "/git/ref/heads/" +
        name.split("/").map(encodeURIComponent).join("/"),
      "GET",
      null,
      true,
    );
  const { login } = await request("/user");
  await defaultBranch();
  const path = folder + "/" + login + suffix;

  async function snapshot(head) {
    if (!head) {
      encrypted.clear();
      cache.clear();
      return [];
    }
    // Read all files at one commit, even while another member publishes.
    const getPath = (key) =>
      root + "/contents/" + key + "?ref=" + encodeURIComponent(head.object.sha);
    const entries = (await request(getPath(folder), "GET", null, true)) || [];
    const rows = [];
    const current = new Set();
    for (const entry of entries) {
      if (entry.type !== "file" || !entry.name.endsWith(suffix)) continue;
      const file = folder + "/" + entry.name;
      const member = entry.name.slice(0, -suffix.length);
      current.add(file);
      if (cache.get(file)?.sha !== entry.sha) {
        if (entry.size > limit) throw Error(tooBig);
        const data = await request(getPath(file));
        if (data.encoding === "none") throw Error(tooBig);
        const table = await cipher.open(file, data.content);
        cache.set(file, { login: member, sha: entry.sha, table });
        encrypted.set(file, {
          login: member,
          sha: entry.sha,
          content: data.content,
        });
      }
      rows.push(structuredClone(cache.get(file)));
    }
    for (const file of cache.keys())
      if (!current.has(file)) {
        cache.delete(file);
        encrypted.delete(file);
      }
    return rows;
  }
  return {
    login,
    event,
    teamId,
    encryptQueue: (data) => cipher.seal(path + ".outbox", data),
    decryptQueue: (data) => cipher.open(path + ".outbox", data),
    get removed() {
      return removed;
    },
    async clearSnapshot() {
      await forgetSnapshot(repo, cacheKey);
      cachedAt = null;
      removed = true;
    },
    get cachedAt() {
      return cachedAt;
    },
    async read() {
      const records = await snapshot(await ref(branch));
      await remember();
      return records;
    },
    rows() {
      return structuredClone([...cache.values()]);
    },
    async write(table, sha = null) {
      const primary = await defaultBranch();
      const content = await cipher.seal(path, table);
      let head = await ref(branch);
      if (!head) {
        if (sha) throw Object.assign(Error(conflict), { status: 409 });
        const base = await ref(primary);
        if (!base) throw Error(emptyRepo);
        try {
          head = await request(root + "/git/refs", "POST", {
            ref: "refs/heads/" + branch,
            sha: base.object.sha,
          });
        } catch (err) {
          // A teammate may have created the same branch concurrently.
          if (err.status !== 422 && err.status !== 409) throw err;
          head = await ref(branch);
          if (!head) throw Error("无法创建数据分支，请检查分支名称和仓库权限");
        }
      }
      const rows = await snapshot(head);
      const mine = rows.find((row) => row.login === login);
      if ((mine?.sha ?? null) !== sha)
        throw Object.assign(Error(conflict), { status: 409 });
      const result = await request(root + "/contents/" + path, "PUT", {
        branch,
        content,
        message: "Update CMComp " + event + " member table",
        ...(sha ? { sha } : {}),
      });
      const next = result.content.sha;
      encrypted.set(path, { login, sha: next, content });
      cache.set(path, { login, sha: next, table: structuredClone(table) });
      await remember();
      return next;
    },
  };
}
