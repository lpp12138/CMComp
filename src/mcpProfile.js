import { c109, resolveSpace } from "./layout.js";
import { publicLink } from "./mcpLinks.js";
import { catalogLinks, catalogText } from "./mcpCatalog.js";

export async function getCatalogProfile({ webId, day, space }, ctx, signal) {
  signal?.throwIfAborted();
  const { event, id } = ctx.t;
  if (
    !ctx.isLocal ||
    !c109(event) ||
    ctx.capabilities?.catalog === false ||
    !ctx.profileForChat
  )
    throw Error("请在支持当前届次的个人版连接 Circle.ms 后重试");
  const point = resolveSpace(space, day);
  if (
    !/^[1-9]\d{0,19}$/.test(webId) ||
    ![1, 2, 3].includes(day) ||
    !point ||
    point.corporate
  )
    throw Error("请使用官网目录同一条社团结果的 webId、day 和完整 space");

  // discoveryProfile verifies the live webId, day, desk and requested side.
  // Do not enrich missing fields from a local booth or a previous lookup.
  const row = { webId, day, space: point.code + point.side };
  const detail = await ctx.profileForChat(row, signal);
  signal?.throwIfAborted();
  if (event !== ctx.t.event || id !== ctx.t.id) throw Error("当前清单已切换");
  const fields = {};
  for (const key of ["author", "genre", "description"]) {
    const value = catalogText(detail?.[key], key === "description" ? 600 : 100);
    if (value) fields[key] = value;
  }
  const links = catalogLinks(detail?.socialUrls, 8);
  if (links.length) fields.socialUrls = links;
  const menuUrl = publicLink(detail?.menuUrl);
  if (menuUrl) fields.menuUrl = menuUrl;
  if (!Object.keys(fields).length)
    return {
      status: "unconfirmed",
      event,
      requested: row,
      message:
        "未取得与该 ID、日期和摊位一致的公开资料，请重新查目录。不能据此认定缺席或未发布品书。",
    };
  return {
    status: "ready",
    event,
    ...row,
    hall: point.hall,
    circleUrl: "https://webcatalog.circle.ms/circle/" + webId,
    ...fields,
    menuVerified: false,
  };
}
