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
  if (!text.includes("://")) return { code: text };
  const url = URL.parse(text);
  const code = url?.searchParams.get("join")?.trim();
  if (!code || !["https:", "http:"].includes(url.protocol))
    throw Error("邀请码无效，请向队友确认");
  const server = url.searchParams.get("server");
  return { code, server: server ? teamEndpoint(server) : undefined };
}
