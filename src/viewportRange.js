// Keep one screen behind for reversals. Only expand the leading side once
// the user has moved, and never fetch offscreen images in data saver mode.
export function viewportRange(
  rect,
  direction = 0,
  height = globalThis.innerHeight || 0,
  saveData = !!globalThis.navigator?.connection?.saveData,
) {
  const side =
    !rect || !height ? 0 : rect.bottom <= 0 ? -1 : rect.top >= height ? 1 : 0;
  const visible = !side;
  const ahead = !visible && side === direction;
  const distance = visible ? 0 : side < 0 ? -rect.bottom : rect.top - height;
  const near = visible || (!saveData && distance < height * (ahead ? 2 : 1));
  const priority = !near
    ? Infinity
    : visible
      ? 0
      : 1 + distance + (direction && !ahead ? 2 * height : 0);
  return { visible, ahead, distance, near, priority };
}
