import manifest from "../extension/manifest.json" with { type: "json" };

export function extensionManifest({ CMCOMP_PAGES_URL, GITHUB_REPOSITORY }) {
  const [owner, repo] = GITHUB_REPOSITORY?.split("/") || [];
  const site =
    CMCOMP_PAGES_URL?.trim() ||
    (owner && repo ? `https://${owner}.github.io/${repo}/` : "");
  const result = structuredClone(manifest);
  if (site) {
    const url = new URL(site);
    if (url.protocol !== "https:" || url.port || url.pathname.includes("*"))
      throw Error("CMCOMP_PAGES_URL 请填写 HTTPS 站点地址和部署路径");
    const base = url.pathname.replace(/\/+$/, "");
    result.externally_connectable.matches.push(url.origin + base + "/*");
    result.host_permissions.push(url.origin + "/*");
  }
  return result;
}
