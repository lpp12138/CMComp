export function loadMenuSeen(storageKey) {
  try {
    const entries = JSON.parse(
      localStorage.getItem(storageKey + ".seen") || "[]",
    );
    // Legacy booth IDs alone cannot establish which menu was read.
    return new Map(entries.filter(Array.isArray));
  } catch {
    return new Map();
  }
}

export function menuVersion(booth) {
  return JSON.stringify([
    booth.menuUrl || "",
    (booth.imageUrl?.startsWith("blob:") && booth.menuPhotoId) ||
      booth.imageUrl ||
      "",
  ]);
}

export function hasSeenMenu(seen, booth) {
  const version = seen.get(booth.id);
  return version !== undefined && version === menuVersion(booth);
}
