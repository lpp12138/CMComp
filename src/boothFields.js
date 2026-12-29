// Share a single URL across snapshots of a personal cut. Once created, the
// URL owns the blob until the personal store revokes it on replacement.
export function mediaUrl(entry) {
  if (!entry) return "";
  if (entry.blob) {
    entry.url = URL.createObjectURL(entry.blob);
    entry.blob = undefined;
  }
  return entry.url || "";
}

const deferred = new WeakMap();
// Layout and the team lookup index only need to know whether a side exists.
export function hasThumbnail(booth, second = false) {
  const cuts = deferred.get(booth)?.cuts;
  if (!cuts || (second && cuts.length < 2))
    return !!(second ? booth.secondThumbnailUrl : booth.thumbnailUrl);
  const entry = cuts[second ? 1 : 0];
  return !!(entry?.blob || entry?.url);
}

export function withDeferredCuts(fields, cuts) {
  const booth = {
    ...fields,
    get thumbnailUrl() { return mediaUrl(cuts[0]); },
  };
  if (cuts.length > 1)
    Object.defineProperty(booth, "secondThumbnailUrl", {
      enumerable: true,
      configurable: true,
      get: () => mediaUrl(cuts[1]),
    });
  deferred.set(booth, { fields, cuts });
  return booth;
}

// Ordinary object spread invokes getters. Decorate the metadata first so
// adding sync state or purchase counts doesn't open every cut in the event.
export function mapBoothFields(booth, decorate) {
  const entry = deferred.get(booth);
  return entry
    ? withDeferredCuts(decorate(entry.fields), entry.cuts)
    : decorate(booth);
}

// Shared sheets can retain the official link without a separate webId.
export const officialId = (b) =>
  String(
    b.webId ||
      b.circleUrl?.match(
        /^https:\/\/webcatalog\.circle\.ms\/circle\/(\d+)\/?(?:[?#].*)?$/i,
      )?.[1] ||
      "",
  );
