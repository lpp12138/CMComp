import test from "node:test";
import assert from "node:assert/strict";
import { connectGithub } from "../src/github.js";

const config = {
  repo: "Owner/Repo",
  token: "PAT-for-test",
  secret: "密钥-仅用于模拟",
};
const folder = "cmcomp/C109/members/";
function github(t) {
  const calls = [],
    files = new Map();
  const state = {
    calls,
    files,
    login: "alice",
    branch: "cmcomp-data",
    primary: "trunk",
    head: null,
  };
  let serial = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { pathname, searchParams, origin } = new URL(url);
    const method = init.method,
      payload = init.body && JSON.parse(init.body);
    calls.push({ pathname, method, payload });
    const reply = (data, status = 200) => Response.json(data, { status });
    if (
      origin !== "https://api.github.com" ||
      init.headers.Authorization !== "Bearer " + config.token
    )
      return reply({}, 401);
    if (pathname === "/user") return reply({ login: state.login });
    if (state.missing || !pathname.startsWith("/repos/owner/repo"))
      return reply({}, 404);
    const route = pathname.slice("/repos/owner/repo".length);
    if (!route) return reply({ default_branch: state.primary });
    if (route.startsWith("/git/ref/heads/")) {
      if (state.empty) return reply({}, 409);
      const name = route.slice("/git/ref/heads/".length);
      const sha =
        name === state.primary
          ? "initial"
          : name === state.branch && state.head;
      return sha ? reply({ object: { sha } }) : reply({}, 404);
    }
    if (route === "/git/refs" && method === "POST") {
      if (
        payload.ref !== "refs/heads/" + state.branch ||
        payload.sha !== "initial"
      )
        return reply({}, 422);
      state.head = payload.sha;
      if (state.race) return reply({}, 422);
      return reply({ object: { sha: state.head } }, 201);
    }
    if (method === "GET" && searchParams.get("ref") !== state.head)
      return reply({}, 404);
    if (route === "/contents/" + folder.slice(0, -1) && method === "GET") {
      if (!files.size) return reply({}, 404);
      return reply(
        Array.from(files, ([name, file]) => ({
          name,
          sha: file.sha,
          type: "file",
          size: file.size,
        })),
      );
    }
    if (route.startsWith("/contents/" + folder)) {
      const key = route.slice(("/contents/" + folder).length);
      const file = files.get(key);
      if (method === "GET") return file ? reply(file) : reply({}, 404);
      if (method === "PUT") {
        if (
          state.conflict ||
          payload.branch !== state.branch ||
          key !== state.login + ".enc.json" ||
          payload.sha !== file?.sha
        )
          return reply({}, 409);
        const sha = "blob-" + ++serial;
        files.set(key, { sha, content: payload.content, encoding: "base64" });
        state.head = "head-" + serial;
        return reply({ content: { sha } }, file ? 200 : 201);
      }
    }
    return reply({}, 400);
  });
  return state;
}
function envelope(repo, key = "alice.enc.json") {
  return JSON.parse(
    Buffer.from(repo.files.get(key).content, "base64").toString(),
  );
}
test("members publish independent encrypted files, reuse unchanged reads and reject stale versions", async (t) => {
  const repo = github(t);
  const a = await connectGithub(config);
  assert.equal(a.login, "alice");
  assert.deepEqual(await a.read(), []);
  assert.ok(repo.calls.every((c) => c.method === "GET"));
  const table = { rows: [{ item: "私有商品名🧾", quantity: 8 }] };
  repo.race = true;
  const sha = await a.write(table, null);
  const first = envelope(repo);
  assert.deepEqual(Object.keys(first).sort(), [
    "ciphertext",
    "iv",
    "salt",
    "v",
  ]);
  assert.equal(Buffer.from(first.salt, "base64").length, 16);
  assert.equal(Buffer.from(first.iv, "base64").length, 12);
  assert.ok(!JSON.stringify(repo.calls).includes(config.secret));
  assert.ok(!JSON.stringify(repo.calls).includes("私有商品名"));
  const rows = await a.read();
  assert.deepEqual(rows, [{ login: "alice", sha, table }]);
  rows[0].table.rows = [];
  const before = repo.calls.length;
  assert.deepEqual((await a.read())[0].table, table);
  assert.equal(repo.calls.length - before, 2);
  const sha2 = await a.write(table, sha);
  const second = envelope(repo);
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
  await assert.rejects(a.write({}, sha), /拉取/);
  await assert.rejects(a.write({}, null), /拉取/);
  repo.conflict = true;
  await assert.rejects(a.write({}, sha2), /拉取/);
  repo.conflict = false;
  repo.login = "bob";
  const b = await connectGithub(config);
  const other = { rows: [{ item: "本子", quantity: 2 }] };
  const bobSha = await b.write(other, null);
  assert.deepEqual(await b.read(), [
    { login: "alice", sha: sha2, table },
    { login: "bob", sha: bobSha, table: other },
  ]);
  assert.equal(repo.calls.filter((c) => c.method === "POST").length, 1);
});
test("wrong secret or renamed member file is rejected and cannot overwrite working data", async (t) => {
  const repo = github(t);
  const a = await connectGithub(config);
  const sha = await a.write({ items: ["测试"] }, null);
  const wrong = await connectGithub({ ...config, secret: "other" });
  await assert.rejects(wrong.read(), /解密/);
  await assert.rejects(wrong.write({}, sha), /解密/);
  assert.equal(repo.calls.filter((c) => c.method === "PUT").length, 1);
  repo.files.set("bob.enc.json", repo.files.get("alice.enc.json"));
  await assert.rejects(a.read(), /bob.enc.json/);
});
test("unavailable repos, oversize data and default branches cannot create commits", async (t) => {
  const repo = github(t);
  for (const branch of ["main", "master", repo.primary]) {
    await assert.rejects(connectGithub({ ...config, branch }), /默认分支/);
  }
  repo.missing = true;
  await assert.rejects(connectGithub(config), /找不到/);
  repo.missing = false;
  const a = await connectGithub(config);
  repo.empty = true;
  await assert.rejects(a.read(), /初始化/);
  await assert.rejects(a.write({}, null), /初始化/);
  repo.empty = false;
  await assert.rejects(a.write("大".repeat(300000), null), /1 MB/);
  repo.primary = repo.branch;
  await assert.rejects(a.write({}, null), /默认分支/);
  assert.ok(repo.calls.every((c) => c.method === "GET"));
});

test("GitHub transport distinguishes expired tokens, quota and incomplete responses", async (t) => {
  let status;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(status === 403 ? "secondary rate limit" : "...", { status }),
  );
  for (status of [401, 403, 429, 502, 200]) {
    await assert.rejects(connectGithub(config), {
      status,
      retryable: status !== 401,
    });
  }
});
