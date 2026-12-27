// The configured API may have a reverse-proxy prefix. Apply the same transport
// rule to saved settings, invitations, same-origin requests and event streams.
export function teamEndpoint(root) {
  if (!root && !globalThis.location) return "";
  const url = URL.parse(root || globalThis.location?.origin);
  if (!url || !["http:", "https:"].includes(url.protocol))
    throw Error("请填写服务器网址");
  const local =
    url.hostname === "localhost" ||
    url.hostname === "[::1]" ||
    /^127(?:\.\d+){3}$/.test(url.hostname);
  if (url.protocol === "http:" && !local)
    throw Object.assign(Error("远程队伍服务器请使用 HTTPS 地址"), {
      code: "TEAM_HTTPS_REQUIRED",
    });
  return url.origin + url.pathname.replace(/\/+$/, "");
}

// A pasted invitation supplies the same fields as the app's ?join= link.
// Never navigate to the pasted page or use its origin as an implicit API.
export function teamInvitation(value) {
  const text = value.trim();
  if (isTeamRecovery(text)) throw Error("个人恢复链接或恢复码无效");
  if (!text.includes("://")) return { code: text };
  const url = URL.parse(text);
  const code = url?.searchParams.get("join")?.trim();
  if (!code || !["https:", "http:"].includes(url.protocol))
    throw Error("邀请码无效，请向队友确认");
  const server = url.searchParams.get("server");
  return { code, server: server ? teamEndpoint(server) : undefined };
}

// Server membership tokens are 32 random bytes encoded as unpadded base64url.
// Never pass a pasted credential through POST /join as an invitation code.
const memberToken = /^[A-Za-z0-9_-]{43}$/;
export function isTeamRecovery(value) {
  const text = value.trim();
  return (
    memberToken.test(text) ||
    new URLSearchParams(URL.parse(text)?.hash.slice(1)).has("recover")
  );
}

export function teamRecovery(value) {
  const text = value.trim();
  if (memberToken.test(text)) return { token: text };
  const url = URL.parse(text);
  const params = new URLSearchParams(url?.hash.slice(1));
  const token = params.get("recover") || "";
  const server = params.get("server")?.trim();
  if (
    !url ||
    !["https:", "http:"].includes(url.protocol) ||
    url.searchParams.has("join") ||
    !memberToken.test(token) ||
    !server ||
    params.getAll("server").length !== 1 ||
    params.getAll("recover").length !== 1
  )
    throw Error("个人恢复链接或恢复码无效");
  return { token, server: teamEndpoint(server) };
}

// Keep both the API and bearer in the fragment, outside HTTP requests and referrers.
export function recoveryLink(base, event, root, token) {
  if (!memberToken.test(token)) throw Error("个人恢复链接或恢复码无效");
  const url = new URL(teamEndpoint(base) + (base.endsWith("/") ? "/" : ""));
  url.searchParams.set("event", event);
  url.hash = new URLSearchParams({
    recover: token,
    server: teamEndpoint(root),
  });
  return url.href;
}

export function takeRecoveryLink() {
  if (!new URLSearchParams(location.hash.slice(1)).has("recover")) return "";
  const link = location.href;
  history.replaceState(history.state, "", location.pathname + location.search);
  return link;
}
