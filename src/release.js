export const releasePage = "https://github.com/lpp12138/CMComp/releases";
export const currentTag = releaseNumber(globalThis.cmcompReleaseTag)
  ? globalThis.cmcompReleaseTag
  : import.meta.env?.VITE_RELEASE_TAG;
export const checkInterval = 24 * 60 * 60 * 1000;

export function releaseNumber(tag) {
  if (typeof tag !== "string" || !/^release-[1-9]\d*$/.test(tag)) return null;
  const n = Number(tag.slice(8));
  return Number.isSafeInteger(n) ? n : null;
}

export function hasUpdate(current, latest) {
  const installed = releaseNumber(current);
  return installed !== null && releaseNumber(latest) > installed;
}

export async function latestRelease() {
  const response = await fetch(
    "https://api.github.com/repos/lpp12138/CMComp/releases/latest",
    {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error("GitHub HTTP " + response.status);
  const { tag_name, draft, prerelease } = await response.json();
  if (draft || prerelease || !releaseNumber(tag_name))
    throw new Error("Unexpected release");
  return tag_name;
}
