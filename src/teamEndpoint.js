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
