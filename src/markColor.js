import { swatches } from "./circle.js";

export function markColor(booth, layers) {
  return (
    (layers.colors && swatches[booth.color]) ||
    (layers.team && booth.team ? "#058384" : "#695ddf")
  );
}

// Keep the original swatch even for yellow and other light favorites.
export function markInk(color) {
  const [r, g, b] = color
    .slice(1)
    .match(/../g)
    .map((v) => (parseInt(v, 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#101828" : "#fff";
}
