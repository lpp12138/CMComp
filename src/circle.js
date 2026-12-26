import { publicLink } from "./menuQueue.js";
import { companyId } from "./companyArt.js";
import Papa from "papaparse";
import { resolveSpace } from "./layout.js";
export const directory = "https://webcatalog.circle.ms/";
export const favorites = directory + "user/favorites";
export const lookupCircle = (q) =>
  directory + "circle/list?keyword=" + encodeURIComponent(q) + "&sort=2";
export const swatches = [
  "",
  "#ed4048",
  "#ff8e38",
  "#edc721",
  "#60bd4a",
  "#00afad",
  "#3891ef",
  "#5352cf",
  "#a349d5",
  "#ef65b2",
  "#981d35",
  "#a54a0b",
  "#957200",
  "#287236",
  "#00685f",
  "#195586",
  "#382983",
  "#6e248d",
  "#ad2867",
];
export function readFavorites(text, { allowEmpty = false } = {}) {
  const { data, errors } = Papa.parse(text.replace(/^\uFEFF/, ""), {
    delimiter: ",",
    skipEmptyLines: "greedy",
  });
  const [header, ...records] = data;
  if (
    errors.length ||
    header?.[0] !== "Header" ||
    header[1] !== "ComicMarketCD-ROMCatalog"
  )
    throw Error("请选择 Circle.ms 的收藏 CSV 原文件");
  if (header[2] !== "ComicMarket109")
    throw Error("当前地图对应 C109，文件场次为 " + header[2]);
  const rows = [],
    skipped = [];
  for (const r of records) {
    if (r[0] !== "Circle") continue;
    const day = { 火: 1, 水: 2, 木: 3 }[r[5]];
    const cell = resolveSpace(r[7] + r[8], day, r[6]);
    if (!day || !cell || !r[10] || !r[1]) {
      skipped.push(r[10] || r[1]);
      continue;
    }
    const link =
      /^https?:\/\//i.test(r[14]) && URL.canParse(r[14]) ? r[14] : "";
    // The Web export does not distinguish an a-only assignment from a full ab table.
    const side = r[21] === "1" ? "b" : "";
    rows.push({
      sourceId: "C109:" + r[1],
      rawRow: r,
      name: r[10],
      author: r[12],
      day,
      hall: cell.hall,
      space: cell.code + side,
      note: (r[17] || "").replace(/\r\n?/g, "\n"),
      color: Number.isInteger(+r[2]) && swatches[+r[2]] ? +r[2] : 0,
      marked: true,
      socialUrl: link,
      circleUrl: lookupCircle(r[10]),
      description: r[16],
      menuUrl: "",
      imageUrl: "",
    });
  }
  if (
    !rows.length &&
    !(allowEmpty && records.length === 0 && header.length >= 5)
  )
    throw Error("文件中没有能定位的 C109 收藏");
  return { rows, skipped };
}

// WebCatalog 109 uses a five-field header and 26 columns per Circle.
// Keep catalog IDs and metadata intact even if the buyer renamed a booth.
export function writeFavorites(booths) {
  const rows = booths
    .filter((b) => b.marked !== false && b.rawRow?.[0] === "Circle")
    .map((b) => {
      const row = [...b.rawRow];
      row[2] = String(b.color ?? row[2] ?? 0);
      if (b.circleNote != null)
        row[17] = b.circleNote.replace(/\r\n?|\n/g, "\r\n");
      return row;
    });
  if (!rows.length) throw Error("请先导入官方收藏 CSV");
  return (
    "Header,ComicMarketCD-ROMCatalog,ComicMarket109,UTF-8,Web 1.109.1\r\n" +
    Papa.unparse(rows, {
      quotes: (_, i) => (i >= 10 && i <= 17) || i === 20 || i >= 22,
    }) +
    "\r\n"
  );
}

export { publicLink };

export function shareFields(b) {
  const {
    name,
    day,
    hall,
    space,
    socialUrl,
    socialUrls,
    circleUrl,
    menuUrl,
    imageUrl,
    thumbnailUrl,
    secondThumbnailUrl,
  } = b;
  const boothId = companyId(b);
  // Existing Sheets templates require two nonempty location cells. Distinguish
  // an unplaced official ID from a printed number until Circle supplies it.

  return {
    name,
    day,
    ...(boothId || b.corporate ? { corporate: true } : {}),
    ...(boothId ? { boothId } : {}),
    hall: !hall && boothId ? "企業" : hall,
    space: !space && boothId ? "Circle.ms #" + boothId : space,
    socialUrl: publicLink(socialUrl) ? socialUrl : "",
    ...(Array.isArray(socialUrls) && socialUrls.length
      ? { socialUrls: socialUrls.filter(publicLink) }
      : {}),
    circleUrl: boothId
      ? directory + "booth/" + boothId
      : publicLink(circleUrl)
        ? circleUrl
        : "",
    menuUrl: publicLink(menuUrl) ? menuUrl : "",
    imageUrl: publicLink(imageUrl) ? imageUrl : "",
    ...(publicLink(thumbnailUrl) ? { thumbnailUrl } : {}),
    ...(publicLink(secondThumbnailUrl) ? { secondThumbnailUrl } : {}),
    marked: true,
  };
}
