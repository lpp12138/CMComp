import React, { useState } from "react";
import { swatches } from "./circle.js";

export function Art({ b, menu = false }) {
  const [broken, hide] = useState(() => new Set());
  const cut =
    b.thumbnailUrl && (!menu || !b.imageUrl || broken.has(b.imageUrl));
  const urls = (
    cut ? [b.thumbnailUrl, b.secondThumbnailUrl] : [b.imageUrl]
  ).filter((u) => u && !broken.has(u));
  return (
    <span
      className={"art" + (urls.length === 2 ? " double-cut" : "")}
      style={
        !urls.length && swatches[b.color]
          ? {
              backgroundColor: `color-mix(in srgb, ${swatches[b.color]} 19%, white)`,
            }
          : undefined
      }
    >
      {urls.length
        ? urls.map((src, i) => (
            <img
              key={src + i}
              src={src}
              alt={i ? "" : b.name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => hide((prev) => new Set(prev).add(src))}
            />
          ))
        : Array.from(b.name)[0]}
    </span>
  );
}
