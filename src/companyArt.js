import { locate } from "./layout.js";
import { basePath } from "./runtime.js";

// Resolve at display time so saved and shared booths follow the current app base.
export function withCompanyArt(b) {
  if (!/[0-9０-９]{3}/.test(b.space)) return b;
  const cell = locate(b);
  if (!cell?.corporate) return b;
  return {
    ...b,
    corporate: true,
    thumbnailUrl:
      b.thumbnailUrl || basePath + "companies/C109/" + cell.space + ".webp",
  };
}
