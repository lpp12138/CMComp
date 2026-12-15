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
