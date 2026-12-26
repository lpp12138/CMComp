import React, { useEffect, useMemo, useState } from "react";
import { directoryNeighbors } from "./directoryNeighbors.js";
import { tr } from "./i18n.js";

export function DirectoryNeighbors({
  order,
  selected,
  booths,
  feed,
  online,
  cached,
  onOpen,
}) {
  const [pending, request] = useState(false);
  const page =
    (online || cached) &&
    order.url &&
    feed.url === order.url &&
    feed.day === order.day &&
    feed.applied === order.query
      ? feed.rows
      : null;
  const { ids, matches, previous, next } = useMemo(
    () => directoryNeighbors(order.ids, selected, booths, page),
    [order, selected, booths, page],
  );
  const more = matches && (online ? feed.more : feed.hasMoreCached());
  const loading =
    online &&
    !feed.cachedNext &&
    (feed.busy || feed.paging || feed.waiting || !!feed.until);
  useEffect(() => {
    if (!pending) return;
    if (next) onOpen(next, ids);
    if (next || !loading || !matches) request(false);
  }, [pending, next, ids, loading, matches, onOpen]);
  return (
    <div className="sectiontitle directory-neighbors">
      <button
        type="button"
        disabled={!previous || pending}
        onClick={() => onOpen(previous, ids)}
      >
        {tr("上一家")}
      </button>
      <small aria-live="polite">
        {pending ? tr("正在加载下一屏…") : ids.indexOf(selected) + 1}
      </small>
      <button
        type="button"
        disabled={pending || (!next && (!more || loading))}
        onClick={() => {
          if (next) return onOpen(next, ids);
          request(true);
          if (online) feed.next();
          else feed.revealMoreCached();
        }}
      >
        {tr("下一家")}
      </button>
    </div>
  );
}
