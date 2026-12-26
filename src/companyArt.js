import { corporatePlans, groupForHall, normalize } from "./layout.js";

// Sheet and server records can have new local IDs. Only the official booth
// path (not a circle ID or the printed desk number) identifies a map target.
export function companyId(b) {
  const match = String(b.circleUrl || "").match(
    /^https:\/\/webcatalog\.circle\.ms\/booth\/(\d+)\/?(?:[?#].*)?$/i,
  );
  return (
    match?.[1] ||
    /^corp-[123]-ms-(\d+)$/.exec(b.id)?.[1] ||
    (b.corporate && /^\d+$/.test(b.boothId) ? String(b.boothId) : "")
  );
}

export function withCompanyArt(b) {
  const boothId = companyId(b);
  if (boothId) {
    if (b.corporate && b.boothId === boothId) return b;
    return { ...b, corporate: true, boothId };
  }
  if (b.corporate) return b;
  const corporate =
    /^corp-[123]-\d{3,4}$/.test(b.id) ||
    (/^[西南](?:34|3|4)(?:馆|館|ホール)?$/.test(normalize(b.hall)) &&
      /^\d{3,4}$/.test(normalize(b.space)));
  return corporate ? { ...b, corporate: true } : b;
}

export function companyMapUrl(b) {
  const id = companyId(b);
  if (id) return "https://webcatalog.circle.ms/map?boothId=" + id + "&hall=c1";
  // A floor reference is useful without a verified position, but it must
  // never be presented as a pinpoint for a particular desk.
  const group = groupForHall(normalize(b.hall).replace(/馆|館|ホール/g, ""));
  return (
    corporatePlans[group]?.source || corporatePlans.w34.source.split("#")[0]
  );
}
