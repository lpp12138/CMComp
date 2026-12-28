// Read-only evidence. A publication can be found even when the user must
// still choose a page to save. Never feed this verdict into menuPatch.
import {
  assessMenus,
  conflictingMenu,
  evidence,
  exactMenu,
  menuRank,
} from "../agent/assess.js";
import { events } from "../agent/events.js";
import { statusLink } from "../agent/xMenus.js";
import { menuProfileLinks } from "./menuProfiles.js";
import { profile } from "./browserScan.js";

// A backlist item on the price list does not date the event. Keep the
// original caption and transcript intact for display and write checks.
export function menuText(value, event) {
  const text = typeof value === "string" ? value.normalize("NFKC") : "";
  if (!event || !/既刊|旧刊|舊刊/u.test(text)) return text;
  const main = text.replace(
    /(?:C(\d{2,3})\s*(?:既刊|旧刊|舊刊)|(?:既刊|旧刊|舊刊)\s*C(\d{2,3}))(?!\d)/giu,
    (match, a, b) => (Number(a || b) < Number(event.slice(1)) ? "" : match),
  );
  return evidence({ text: main }).labels.includes(event.slice(1)) ? main : text;
}

export function menuConflict(post, booth, event, checkEdition = true) {
  return [post.text, post.evidence].some((text) => {
    const { body, labels } = evidence({ text: menuText(text, event) });
    if (booth.day) {
      for (const [, month, day] of body.matchAll(
        /(?<!\d)(\d{1,2})[月/.](\d{1,2})(?!\d)/gu,
      )) {
        const index = events[event]?.dates.findIndex((d) =>
          d.endsWith("-" + month.padStart(2, "0") + "-" + day.padStart(2, "0")),
        );
        if (index >= 0 && index + 1 !== Number(booth.day)) return true;
      }
    }
    return (
      conflictingMenu({ text }, booth) ||
      (checkEdition && event && labels.some((n) => "C" + n !== event)) ||
      (booth.day &&
        [...body.matchAll(/\bDAY[\s-]*([123])\b/gi)].some(
          (m) => +m[1] !== +booth.day,
        ))
    );
  });
}

export function officialAccount(booth, site, author, did) {
  return menuProfileLinks(booth).some(({ href }) => {
    const url = URL.parse(href);
    const account = profile(href);
    return (
      account?.[0] === site &&
      !url.username &&
      !url.password &&
      !url.port &&
      (site === "x" ? /^\/\w+\/?$/ : /^\/profile\/[^/]+\/?$/).test(
        url.pathname,
      ) &&
      (account[1] === author || account[1] === did)
    );
  });
}

// Call only on a retrieved original, never on a web search excerpt.
function publishedMenu(post, booth, event, site, author) {
  if (!booth || !author || !officialAccount(booth, site, author, post.did))
    return false;
  const [row] = assessMenus(
    { booths: [booth], event },
    [{ candidates: [post] }],
    () => [site, author],
  );
  return row.candidates[0].confident;
}

export function menuFinding(post, booth, event, shared) {
  if (
    post.cachedAt ||
    post.verified === false ||
    !Array.isArray(post.images) ||
    (post.classification && post.images.length !== 1) ||
    !post.images[0] ||
    !post.menuUrl ||
    !event ||
    menuConflict(post, booth, event)
  )
    return;
  const link = URL.parse(post.menuUrl);
  if (
    !link ||
    link.username ||
    link.password ||
    link.port ||
    /\p{Cc}/u.test(post.menuUrl)
  )
    return;
  const ref = statusLink(post.menuUrl);
  if (
    !ref ||
    (post.handle && post.handle.toLowerCase() !== ref.handle) ||
    ref.handle === "i" ||
    shared?.has("x/" + ref.handle)
  )
    return;
  const image = URL.parse(post.images[0]);
  if (
    image?.origin !== "https://pbs.twimg.com" ||
    image.username ||
    image.password ||
    !/^\/media\/[\w.-]+$/.test(image.pathname)
  )
    return;
  const reading = menuText(post.evidence, event).replace(/^[*#\s]+/, "");
  post = { ...post, text: menuText(post.text, event) };
  const menu = /^MENU\b/i.test(reading);
  const rank = menuRank(post, booth, event);
  if (
    !rank ||
    /予告|準備中|作成中|未完成|撤回|中止|訂正|後日|お品書きではな|RT\s*@/iu.test(
      post.text,
    )
  )
    return;
  if (
    post.classification === "matches" &&
    menu &&
    (rank >= 3 || evidence({ text: reading }).labels.includes(event.slice(1)))
  )
    return "image";
  if (
    post.classification === "review" &&
    menu &&
    evidence({ text: reading }).labels.includes(event.slice(1)) &&
    officialAccount(booth, "x", ref.handle) &&
    !/前回/u.test(post.text)
  )
    return "image";
  if (!post.classification) {
    // A verified author post with an explicit booth can settle a name-based
    // or reader result independently of a second model's text-only vote.
    if (
      post.verified === true &&
      rank === 4 &&
      exactMenu(post, booth, event) &&
      officialAccount(booth, "x", ref.handle)
    )
      return "post";
    return;
  }
  if (post.classification !== "review" && post.classification !== "matches")
    return;
  // The author can identify an on-site single-title menu even if the
  // visual classifier calls it a cover. Require both price and book specs.
  if (
    !menu &&
    !(
      /(?:[¥￥]\s*[\d,]+|[\d,]+\s*円)/u.test(reading) &&
      /(?:\d+\s*(?:[pP]\b|ページ|页|頁)|[AB][456]\b)/u.test(reading)
    )
  )
    return;
  if (rank !== 4) return;
  if (publishedMenu(post, booth, event, "x", ref.handle)) return "post";
  // A newly discovered author may have no saved profile. Require the
  // original to identify both the circle and its specific desk.
  if (booth.name?.trim().length >= 2 && exactMenu(post, booth, event, reading))
    return "post";
}
