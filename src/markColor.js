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
    .map((v) => {
      const x = parseInt(v, 16) / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Keep the usual navy or white when it reaches 4.5:1. Midtones need black.
  if (luminance >= 0.217) return "#101828";
  return 1.05 / (luminance + 0.05) >= 4.5 ? "#fff" : "#000000";
}
