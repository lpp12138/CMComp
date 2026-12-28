import { normalize, resolveSpace } from "./layout.js";

// Official company IDs recur every day. Keep these separate from circle IDs,
// even for imported company cards with legacy sourceId or webId fields.
export function purchaseKeys(b, identity) {
  const keys = [];
  if (b.corporate) {
    if (b.boothId) keys.push("c" + b.day + ":" + b.boothId);
  } else {
    if (b.webId) keys.push("w" + b.webId);
    if (b.sourceId) keys.push("s" + b.sourceId);
  }
  if (b.space) {
    const desk = resolveSpace(b.space, b.day);
    // Uppercase and lowercase Latin blocks are different halls. Fold only
    // the side suffix, including spaces not covered by the current map.
    const space = desk
      ? desk.code + desk.side
      : normalize(b.space).replace(
          /(\d)(ab|a|b)$/i,
          (_, n, side) => n + side.toLowerCase(),
        );
    if (space)
      keys.push((b.corporate ? "company:" : "") + identity({ ...b, space }));
  }
  return keys;
}
