import { useMenuImage } from "./menuCache.js";
import React, { useState, useRef } from "react";
import { swatches } from "./circle.js";

export function Art({ b, menu = false }) {
  const [broken, hide] = useState(() => new Set());
  const cut =
    b.thumbnailUrl && (!menu || !b.imageUrl || broken.has(b.imageUrl));
  const ref = useRef(null);
  const poster = useMenuImage(!cut ? b.imageUrl : undefined, ref);
  const urls = (
    cut ? [b.thumbnailUrl, b.secondThumbnailUrl] : [b.imageUrl]
  ).filter((u) => u && !broken.has(u));
  return (
    <span
      ref={ref}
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
              src={cut ? src : poster}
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
