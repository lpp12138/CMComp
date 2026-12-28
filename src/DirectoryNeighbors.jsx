import React, { useEffect, useMemo, useState } from "react";
import { directoryBooths, directorySequence, neighborsAt } from "./directoryNeighbors.js";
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
  const byId = useMemo(() => directoryBooths(booths), [booths]);
  const sequence = useMemo(
    () => directorySequence(order.ids, page),
    [order.ids, page],
  );
  const { ids, matches, index, previous, next } = neighborsAt(sequence, selected, byId);
  const more = matches && (online ? feed.more : feed.hasMoreCached());
  const loading =
    online &&
    !feed.cachedNext &&
    (feed.busy || feed.paging || feed.waiting || !!feed.until);
  const canQueue = feed.catchingUp && !feed.nextQueued && !feed.until;
  const progress = pending && !feed.until && feed.restoreProgress;
  const retry = online && matches && !next && feed.retryNext && !feed.cachedNext;
  useEffect(() => {
    if (!pending) return;
    if (next) onOpen(next, ids);
    if (next || (!loading && !feed.nextQueued) || !matches) request(false);
  }, [pending, next, ids, loading, feed.nextQueued, matches, onOpen]);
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
        {progress
          ? tr("正在恢复官网目录") + " " + progress.current + " / " + progress.total
          : pending ? tr("正在加载下一屏…") : index + 1}
      </small>
      <button
        type="button"
        disabled={pending || (!next && (!more || (loading && !canQueue)))}
        onClick={() => {
          if (next) return onOpen(next, ids);
          request(true);
          if (online) feed.next();
          else feed.revealMoreCached();
        }}
      >
        {retry ? tr("重试") : tr("下一家")}
      </button>
    </div>
  );
}
