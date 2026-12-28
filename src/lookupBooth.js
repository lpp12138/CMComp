import { matchesSide, resolveSpace } from "./layout.js";

// Keep the official cards intact, but only count the requested desk and
// half when deciding whether to check the printed list or another day.
export function hasPlacement(rows, { day, code, side }) {
  return rows.some((row) => {
    if (Number(row.day) !== day) return false;
    const seat = resolveSpace(row.space, day);
    if (seat?.code !== code) return false;
    if (side && side !== "ab" && !seat.side) return false;
    return matchesSide(side, seat.side);
  });
}

export class UnavailableBlock extends Error {}

// A tile can succeed for just one half. Check the printed list once before
// reporting that the requested side has no circle.
export async function lookupBooth(target, request, signal) {
  const { day, block, code, side } = target;
  async function read(tiles) {
    const result = await request(
      "webcatalog",
      {
        action: "mapCuts",
        day,
        block,
        spaces: [code],
        lookup: true,
        ...(tiles ? { tiles: true } : {}),
      },
      signal,
    );
    signal.throwIfAborted();
    if (result.status === "login")
      throw Error(result.message || "请连接 Circle.ms 后重试");
    if (result.status === "wrongEvent")
      throw Error("官网当前届次与个人库不一致");
    if (result.status === "empty") return { rows: [] };
    if (result.status === "unavailable")
      throw new UnavailableBlock(
        result.message || "无法读取官网，请确认目录已加载",
      );
    if (result.status !== "ready" || !Array.isArray(result.rows))
      throw Error(result.message || "无法读取官网，请确认目录已加载");
    return {
      rows: result.rows,
      preview: result.rows.some((row) => row.mapPreview),
    };
  }
  const { rows, preview } = await read(true);
  if (
    !preview ||
    [...(side || "ab")].every((s) => hasPlacement(rows, { day, code, side: s }))
  )
    return rows;
  const merged = new Map(rows.map((row) => [row.webId, row]));
  for (const row of (await read(false)).rows) merged.set(row.webId, row);
  return [...merged.values()];
}
