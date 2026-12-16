import { normalize } from "./layout.js";

// Saved records can predate the corporate flag. Keep user-provided images only.
export function withCompanyArt(b) {
  if (b.corporate) return b;
  const corporate =
    /^corp-[123]-\d{3,4}$/.test(b.id) ||
    (/^[西南](?:34|3|4)(?:馆|館|ホール)?$/.test(normalize(b.hall)) &&
      /^\d{3,4}$/.test(normalize(b.space)));
  return corporate ? { ...b, corporate: true } : b;
}
