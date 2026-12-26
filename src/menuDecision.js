import { statusLink } from "../agent/xMenus.js";

export function samePost(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const id = statusLink(a)?.id;
  return !!id && id === statusLink(b)?.id;
}

export function menuPatch(b, candidates) {
  if (!b || b.imageUrl) return;
  const matches = candidates.filter(
    (p) => p.verified !== false && p.confident && p.menuUrl,
  );
  if (matches.length !== 1) return;
  const post = matches[0];
  const imageUrl = post.images[0];
  if (b.menuUrl && (!samePost(b.menuUrl, post.menuUrl) || !imageUrl)) return;
  return {
    id: b.id,
    menuUrl: b.menuUrl || post.menuUrl,
    ...(imageUrl ? { imageUrl } : {}),
  };
}
