import { usePreview } from "./ImagePreview.jsx";
import { tr } from "./i18n.js";
import { useMenuImage } from "./menuCache.js";
import React, { useState, useRef } from "react";
import { swatches } from "./circle.js";

export function Art({
  b,
  menu = false,
  standalone = false,
  details = false,
  releaseDistant = false,
}) {
  const preview = usePreview();
  const [broken, hide] = useState(() => new Set());
  // A virtual row may receive a replacement and later return to an earlier
  // URL. Keep errors only while that source belongs to the current card.
  if (broken.size) {
    const current = [b.thumbnailUrl, b.secondThumbnailUrl, b.imageUrl];
    const failures = [...broken].filter((url) => current.includes(url));
    if (failures.length !== broken.size) hide(new Set(failures));
  }
  const cut =
    b.thumbnailUrl && (!menu || !b.imageUrl || broken.has(b.imageUrl));
  const ref = useRef(null);

  const urls = (
    cut ? [b.thumbnailUrl, b.secondThumbnailUrl] : [b.imageUrl]
  ).filter((u) => u && !broken.has(u));
  const first = useMenuImage(urls[0], ref, !cut, { releaseDistant });
  const second = useMenuImage(urls[1], ref, false, { releaseDistant, side: 1 });
  const cutLabel = b.corporate ? "企业头图" : "社团头图";
  const zoomLabel = b.corporate ? "放大企业头图" : "放大社团头图";
  const opensDetails = !standalone && (details || cut);
  const label =
    tr(opensDetails ? "查看摊位详情" : cut ? zoomLabel : "放大品书") +
    " · " +
    b.name;
  function open(e) {
    e.stopPropagation();
    const index = Number(e.target.dataset.side) || 0;
    preview(b, urls, index, cut ? cutLabel : "品书原图");
  }
  const Tag = standalone && urls.length ? "button" : "span";
  return (
    <Tag
      {...(Tag === "button"
        ? { type: "button", onClick: open, "aria-label": label }
        : {})}
      ref={ref}
      className={
        "art" +
        (opensDetails ? " art-details" : "") +
        (urls.length === 2 ? " double-cut" : "")
      }
      style={
        !urls.length && swatches[b.color]
          ? {
              backgroundColor: `color-mix(in srgb, ${swatches[b.color]} 19%, white)`,
            }
          : undefined
      }
    >
      {urls.length ? (
        urls.map((src, i) => (
          <img
            key={standalone && cut && b.id ? b.id + ":" + i : src + i}
            title={label}
            data-side={i}
            onClick={standalone || opensDetails ? undefined : open}
            src={i ? second : first}
            alt={i ? "" : b.name}
            loading={
              releaseDistant && /^(?:https?|blob):/i.test(src) ? "eager" : "lazy"
            }
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => hide((prev) => new Set(prev).add(src))}
          />
        ))
      ) : broken.size ? (
        <span className="cut-error">{tr("加载失败")}</span>
      ) : (
        Array.from(b.name)[0]
      )}
      <span className="directory-cut-status" />
    </Tag>
  );
}
