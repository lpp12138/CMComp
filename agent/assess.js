const editions =
  /(?<![a-z0-9東东西南])(?:cm?|comic\s*market|コミ(?:ケ|ックマーケット))\s*(\d{2,3})(?![\dab])/gi;
const officialImage = { x: "pbs.twimg.com", bsky: "cdn.bsky.app" };

function assess(post, edition, site, shared) {
  const body = post.text.normalize("NFKC").replace(/https?:\/\/\S+/g, " ");
  const labels = [...body.matchAll(editions)].map((m) => m[1]);
  let reason = "";
  if (!edition || !labels.includes(edition)) reason = "未确认当前届次";
  else if (labels.some((n) => n !== edition)) reason = "同时提及其他届次";
  else if (!/(?:お?品(?:書き?|がき)|お?しながき|価格表)/u.test(body))
    reason = "未明确标明品书或价格表";
  else if (
    /予定|予告|準備中|作成中|未完成|仮版|後日|これから|まだ|間に合|後ほど|過去|前回|去年|中止|撤回|誤り|間違|訂正|訂正版|修正|お詫び|委託|ありません|ではな|出せ|遅れ|RT\s*@/iu.test(
      body,
    )
  )
    reason = "可能是预告、旧版或更正";
  else if (shared) reason = "同一账号关联多个摊位";
  else if (post.images.length !== 1)
    reason = post.images.length ? "多张图片，请选择品书" : "未找到配图";
  else {
    const image = URL.parse(post.images[0]);
    if (image?.protocol !== "https:" || image.hostname !== officialImage[site])
      reason = "配图来源需核对";
  }
  return {
    ...post,
    confident: !reason,
    reason: reason || "当前届次 · 账号原帖 · 单张品书",
  };
}

export function assessMenus({ booths, event }, results, profile) {
  const edition = String(event)
    .normalize("NFKC")
    .trim()
    .match(
      /^(?:cm?|comic\s*market|コミケ|コミックマーケット)?\s*(\d{2,3})$/i,
    )?.[1];
  const accounts = new Map();
  for (const b of booths) {
    const key = profile(b.socialUrl)?.join("/");
    if (key) accounts.set(key, (accounts.get(key) || 0) + 1);
  }
  return results.map(({ id, status, candidates = [] }, i) => {
    const b = booths[i];
    const ref = profile(b.socialUrl);
    if (status === "browser")
      status = !b.socialUrl
        ? "missing"
        : ref?.[0] === "x"
          ? "x-login"
          : "unsupported";
    const posts = candidates.map((p) =>
      conflictingMenu(p, b)
        ? { ...p, confident: false, reason: "参展日期或摊位不符，请手动核对" }
        : assess(p, edition, ref[0], accounts.get(ref.join("/")) > 1),
    );
    // An earlier publication should not win over a correction, teaser or new version.
    const current = posts.filter((p) => p.reason !== "未确认当前届次");
    if (current.length > 1)
      for (const p of current)
        if (p.confident) {
          p.confident = false;
          p.reason = "本届有多条相关原帖，请核对版本";
        }
    return {
      id,
      status: status || (posts.length ? "ready" : "empty"),
      candidates: posts,
    };
  });
}

const compact = (s) => (s || "").normalize("NFKC").replace(/[\sー‐‑–−-]/gu, "");
const desk = (b) =>
  compact(b.space).match(/([A-Za-zぁ-んァ-ヶ])0*(\d{1,3})(ab|a|b)?$/u);

export function conflictingMenu(post, booth) {
  const text = (post.text || "")
    .normalize("NFKC")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(editions, " ");
  for (const [, day] of text.matchAll(/(?:第?([123一二三])日目|初日)/gu)) {
    const n = day ? Number(day) || " 一二三".indexOf(day) : 1;
    if (booth.day && n !== Number(booth.day)) return true;
  }
  const hall = compact(booth.hall)
    .replace(/東/g, "东")
    .match(/([东西南])(\d+)?/u);
  for (const [, wing, number] of text
    .replace(/東/g, "东")
    .matchAll(/([东西南])\s*(\d+)?(?=ホール|館|馆|\s|[A-Za-zァ-ヶ「」]|$)/gu)) {
    if (hall && (hall[1] !== wing || (number && hall[2] && number !== hall[2])))
      return true;
  }
  const target = desk(booth);
  if (!target) return false;
  const [, block, num, side] = target;
  for (const [, letter, no, suffix] of text.matchAll(
    /(?<![A-Za-z])([A-Za-zぁ-んァ-ヶ])[\sー‐‑–−-]*0*(\d{1,2})(ab|a|b)?(?![0-9a-z])/gu,
  )) {
    if (letter === block && Number(no) !== Number(num)) return true;
    if (
      Number(no) === Number(num) &&
      (letter.toLowerCase() === block.toLowerCase() || suffix) &&
      (letter !== block || (side && suffix && !suffix.includes(side)))
    )
      return true;
  }
  return false;
}

// A bracketed booth code and the common "クｰ53ab" notation identify
// the same desk. Keep the numeric boundary (ク5 must not match ク53).
export function exactMenu(post, booth, event) {
  const edition = /^C(\d{2,3})$/i.exec(event)?.[1];
  const name = compact(booth.name).toLowerCase();
  const space = desk(booth);
  const text = compact(post.text.replace(/https?:\/\/\S+/g, " "));
  if (
    !edition ||
    !name ||
    !space ||
    !text.toLowerCase().includes(name) ||
    conflictingMenu(post, booth)
  )
    return false;
  const [, block, num, side] = space;
  const suffix =
    side === "a" ? "a(?:b)?" : side === "b" ? "a?b" : side || "(?:ab|a|b)?";
  if (!new RegExp(block + "0*" + num + suffix + "(?![0-9ab])", "u").test(text))
    return false;
  // Check the same edition, correction and source rules as for single photos.
  const check = assess(
    { ...post, images: post.images.slice(0, 1) },
    edition,
    "x",
    false,
  );
  return check.confident || check.reason === "未找到配图";
}
