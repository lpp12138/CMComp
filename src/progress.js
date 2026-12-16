export const progressLabels = {
  pending: "未购买",
  queued: "在排",
  bought: "已购买",
  other: "其他",
};
export function legacyProgress(items) {
  const missing = items
    .filter((i) => i.status === "soldout")
    .map((i) => i.name);
  if (missing.length)
    return { progress: "other", progressNote: "完售：" + missing.join("、") };
  return {
    progress:
      items.length && items.every((i) => i.status === "bought")
        ? "bought"
        : items.some((i) => i.status === "claimed")
          ? "queued"
          : "pending",
    progressNote: "",
  };
}
export function legacyPurchased(item) {
  return (
    item.purchased ?? (item.status === "bought" ? item.quantity : undefined)
  );
}
export function migrateProgress(state) {
  const grouped = new Map();
  for (const i of state.items) {
    if ("status" in i) {
      if (!grouped.has(i.boothId)) grouped.set(i.boothId, []);
      grouped.get(i.boothId).push({ name: i.name, status: i.status });
      if (i.status === "bought") i.purchased = legacyPurchased(i);
      delete i.status;
    }
    delete i.buyerId;
  }
  for (const b of state.booths) {
    if (!b.progress && grouped.has(b.id))
      Object.assign(b, legacyProgress(grouped.get(b.id)));
  }
  return state;
}
