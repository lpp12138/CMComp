// Catalog pages and map cuts share the workspace with deliberate additions.
// A Circle-imported note or menu by itself is not a personal selection.
export function inLibrary(b, hasItems = false) {
  return !!(
    b.marked ||
    b.personalEntry ||
    hasItems ||
    (b.note?.trim() && b.note.trim() !== b.circleNote?.trim()) ||
    (!b.catalog && !b.official)
  );
}

// Agent searches of a personal list must not include passively loaded pages.
export function listBooths({ booths, items }, isLocal) {
  if (!isLocal) return booths;
  const ordered = new Set(items.map((item) => item.boothId));
  return booths.filter(
    (b) => b.manualCatalog || inLibrary(b, ordered.has(b.id)),
  );
}
