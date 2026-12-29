export const progressLabels = {
  pending: "未购买",
  queued: "在排",
  bought: "已购买",
  other: "其他",
};

// Map badges follow item counts without overwriting a booth's manual status.
export function mapProgress(b) {
  const status = b.progress || "pending";
  if (
    b.hasItems &&
    b.remaining != null &&
    (status === "pending" || status === "bought")
  )
    return b.remaining > 0 ? "pending" : "bought";
  return status;
}

export function legacyProgress(items) {
  const missing = items
    .filter((i) => i.status === "soldout")
    .map((i) => i.name);
  if (missing.length)
    return { progress: "other", progressNote: "完售：" + missing.join("、") };
  const claimed = items.filter((i) => i.status === "claimed");
  if (claimed.length) {
    const buyers = new Set();
    for (const { buyerId } of claimed)
      if (typeof buyerId === "string" && buyerId.trim())
        buyers.add(buyerId.trim());
    return {
      progress: "queued",
      progressNote: "",
      ...(buyers.size ? { progressBy: [...buyers].sort().join("、") } : {}),
    };
  }
  return {
    progress:
      items.length && items.every((i) => i.status === "bought")
        ? "bought"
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
      const { name, status, buyerId } = i;
      grouped.get(i.boothId).push({ name, status, buyerId });
      if (i.status === "bought") i.purchased = legacyPurchased(i);
      delete i.status;
    }
    delete i.buyerId;
  }
  if (!grouped.size) return state;
  for (const b of state.booths) {
    if (!b.progress && grouped.has(b.id))
      Object.assign(b, legacyProgress(grouped.get(b.id)));
  }
  return state;
}
