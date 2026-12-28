import { socialTimeout } from "./socialTimeout.js";
// Only fetch the numeric Pixiv author chosen from a verified circle profile.
// Keep arbitrary URLs, credentials, free text and other fields out of this API.
const maxBytes = 512 * 1024;

function authorId(value) {
  if (Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== "string" || !/^[1-9]\d{0,14}$/.test(value))
    throw Error("无效的 Pixiv 作者 ID");
  return value;
}

async function profileJSON(response, signal) {
  if (response.status !== 200) {
    await response.body?.cancel();
    throw Object.assign(Error("Pixiv HTTP " + response.status), {
      status: response.status,
    });
  }
  const type = response.headers.get("content-type") || "";
  if (!response.body || !/^application\/json(?:\s*;|$)/i.test(type)) {
    await response.body?.cancel();
    throw Error("Pixiv 资料格式错误");
  }
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body.cancel();
    throw Error("Pixiv 资料过大");
  }
  // Also cap the decoded stream: compressed and chunked responses can have
  // Content-Length values much smaller than the actual document.
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "",
    size = 0;
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    size += chunk.byteLength;
    if (size > maxBytes) throw Error("Pixiv 资料过大");
    text += decoder.decode(chunk, { stream: true });
  }
  signal.throwIfAborted();
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw Error("Pixiv 资料格式错误");
  }
}

function profileLinks(body) {
  const links = [];
  const twitter = body.social?.twitter?.url;
  const match =
    typeof twitter === "string" &&
    twitter.match(
      /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/([a-z0-9_]{1,15})\/?(?:[?#][^\s]*)?$/i,
    );
  const handle = match?.[1];
  if (
    handle &&
    !/^(?:home|i|messages|intent|share|search|login|settings|explore|notifications|compose|hashtag)$/i.test(
      handle,
    )
  )
    links.push("https://x.com/" + handle);

  // A bio can mention collaborators. Never create a Skeb URL just because
  // the author has an X account with the same name.
  const skeb = body.social?.skeb?.url;
  const structured =
    typeof skeb === "string" &&
    skeb.match(
      /^https?:\/\/(?:www\.)?skeb\.jp\/@([a-z0-9_]{1,15})\/?(?:[?#][^\s]*)?$/i,
    );
  if (structured) links.push("https://skeb.jp/@" + structured[1]);
  else if (links.length && typeof body.comment === "string") {
    // Japanese bios often put the label or a request status right against
    // the URL. An ASCII colon inside a redirect is not a standalone label.
    const urls = body.comment.matchAll(
      /(?:^|[\s<（(「」『』【】：、。→◆]|▶[\uFE0E\uFE0F]?)(?:(?:skeb|スケブ):)?https?:\/\/(?:www\.)?skeb\.jp\/@([a-z0-9_]{1,15})\/?(?=$|[\s>（）()「」『』【】：、。！？,!?，#ぁ-んァ-ヶ一-龯]|\.(?:$|\s))/gi,
    );
    for (const [, user] of urls) {
      if (user.toLowerCase() !== handle.toLowerCase()) continue;
      links.push("https://skeb.jp/@" + user);
      break;
    }
  }
  return { links };
}

export async function publicProfile(
  { pixivId, timeoutSeconds },
  signal,
  fetchImpl = fetch,
) {
  const id = authorId(pixivId);
  const timeout = AbortSignal.timeout(
    (socialTimeout(timeoutSeconds) || 8) * 1000,
  );
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
  abort.throwIfAborted();
  const response = await fetchImpl(
    "https://www.pixiv.net/ajax/user/" + id + "?full=1",
    {
      method: "GET",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: abort,
    },
  );
  const data = await profileJSON(response, abort);
  if (data?.error !== false || authorId(data.body?.userId) !== id)
    throw Error("无法核对 Pixiv 作者");
  return profileLinks(data.body);
}
