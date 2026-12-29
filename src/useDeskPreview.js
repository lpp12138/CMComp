import { useLayoutEffect, useMemo, useState } from "react";
import { locate, matchesSide } from "./layout.js";
import { deskSlots } from "./deskSlots.js";

function sameSlot(b, slot) {
  return b.id === slot.id && b.hall === slot.hall && b.space === slot.space;
}

export function retainChecklist(visible, slots, catalog) {
  const missing = slots.filter(
    (slot) => !visible.some((b) => b.id === slot.id),
  );
  if (!missing.length) return visible;
  const retained = catalog.filter((b) =>
    missing.some((slot) => sameSlot(b, slot)),
  );
  const index = (b) => slots.findIndex(({ id }) => id === b.id);
  return [...visible, ...retained].sort((a, b) => index(a) - index(b));
}

export function useDeskPreview({
  target,
  marked,
  catalog,
  criteria,
  filtering,
}) {
  // Keep the open checklist available for undo when its last item changes
  // the filter result. Retain only identities at the same desk and side.
  const [review, setReview] = useState(null);
  const matches = useMemo(() => {
    if (!target?.code) return [];
    const group = marked.get(target.code) || [];
    const atTarget =
      target.purchaseId == null
        ? group
        : group.filter((b) => b.id === target.purchaseId);
    const halves = target.side && deskSlots(atTarget);
    const visible = halves
      ? [halves[target.side === "b" ? 1 : 0]].filter(Boolean)
      : atTarget;
    if (
      !criteria ||
      !catalog ||
      review?.target !== target ||
      review.criteria !== criteria
    )
      return visible;
    return retainChecklist(visible, review.slots, catalog);
  }, [target, marked, catalog, criteria, review]);
  useLayoutEffect(() => {
    if (!criteria || !catalog || !matches.length) {
      if (review) setReview(null);
      return;
    }
    if (
      review?.target === target &&
      review.criteria === criteria &&
      review.slots.length === matches.length &&
      matches.every((b, i) => sameSlot(b, review.slots[i]))
    )
      return;
    const slots = matches.map(({ id, hall, space }) => ({ id, hall, space }));
    setReview({ target, criteria, slots });
  }, [catalog, target, criteria, matches, review]);
  // A hidden booth is not an empty space. Let the visitor reveal it before
  // offering to create another booth at the same address.
  const hiddenDesk = useMemo(
    () =>
      filtering &&
      !matches.length &&
      target?.code &&
      catalog?.some((b) => {
        const address = locate(b);
        return (
          address?.code === target.code &&
          matchesSide(target.side, address.side)
        );
      }),
    [filtering, matches, target, catalog],
  );
  return { matches, hiddenDesk };
}
