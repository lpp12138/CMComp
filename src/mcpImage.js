import { checkImageSize } from "./mcpImageSize.js";
import { sharedReads } from "./mcpRead.js";
import { publicImage, publicImageURL } from "../agent/publicImage.js";
import { desktop } from "./runtime.js";
import { verifyMenuPost } from "./mcpPost.js";

// Leave room for base64 expansion and evidence in the 256 KiB bridge reply.
const maxJPEG = 165 * 1024;

// Reserve a slot before fetching, so queued calls retain neither source
// bytes nor decoded bitmaps. Release only after the bitmap has closed.
const waiting = new Set();
let available = 2;

async function render(url, relay, signal) {
  if (available) available--;
  else
    await new Promise((resolve, reject) => {
      const start = () => {
        waiting.delete(start);
        signal.removeEventListener("abort", cancel);
        resolve();
      };
      const cancel = () => {
        waiting.delete(start);
        reject(signal.reason);
      };
      waiting.add(start);
      signal.addEventListener("abort", cancel, { once: true });
    });
  try {
    signal.throwIfAborted();
    return await preview(await publicImage(url, signal, relay), signal);
  } finally {
    if (waiting.size) waiting.values().next().value();
    else available++;
  }
}

// Share only the active anonymous download and JPEG conversion. Every caller
// still verifies its own post, and a cancellation only detaches that caller.
const images = sharedReads();
function sharedPreview(workspace, url, relay, signal) {
  return images(workspace, url, signal, (abort) => render(url, relay, abort));
}

function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

async function preview(blob, signal) {
  signal.throwIfAborted();
  await checkImageSize(blob);
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob);
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    let lastScale = 0;
    for (const edge of [1800, 1350, 960, 720, 480]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      if (scale === lastScale) continue;
      lastScale = scale;
      signal.throwIfAborted();
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.7]) {
        signal.throwIfAborted();
        const jpeg = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality),
        );
        // A very noisy photo may be many times the bridge budget. Skip
        // its second quality pass, but retain both passes for the last size.
        if (edge > 480 && scale < 1 && jpeg?.size > 2.5 * maxJPEG) break;
        if (jpeg?.type !== "image/jpeg" || !jpeg.size || jpeg.size > maxJPEG)
          continue;
        const bytes = new Uint8Array(await jpeg.arrayBuffer());
        signal.throwIfAborted();
        return {
          width: canvas.width,
          height: canvas.height,
          image: { type: "image", data: base64(bytes), mimeType: jpeg.type },
        };
      }
    }
    throw Error("size");
  } finally {
    bitmap.close();
  }
}

export async function readMenuImage({ url, index = 1 }, ctx, signal) {
  if (!Number.isInteger(index) || index < 1 || index > 4)
    throw Error("请选择 1 至 4 的图片序号");
  // Only the post reader selects CDN URLs. Never use local caches, uploads
  // or the connected account's fallback reader as a source of image data.
  const post = await verifyMenuPost({ url }, ctx, signal, { publicOnly: true });
  const base = {
    status: "unavailable",
    menuUrl: post.menuUrl ?? url.split(/[?#]/)[0],
    postVerified: post.postVerified,
    menuVerified: false,
    conflicts: post.conflicts,
    index,
    imageCount: post.images?.length ?? 0,
  };
  if (!post.postVerified) return { ...base, reason: post.reason };
  const imageUrl = post.images[index - 1];
  if (!publicImageURL(imageUrl))
    return { ...base, reason: "该序号没有可读取的公开配图" };
  const timeout = AbortSignal.timeout(18000);
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    // The local gateway can read public CDN responses without browser
    // CORS limitations. It validates the URL independently.
    const relay =
      desktop &&
      typeof window !== "undefined" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    const data = await sharedPreview(ctx.t, imageUrl, relay, abort);
    abort.throwIfAborted();
    return { ...base, status: post.status, imageUrl, ...data };
  } catch {
    signal?.throwIfAborted();
    return {
      ...base,
      imageUrl,
      reason: timeout.aborted
        ? "读取配图超时"
        : "无法读取或压缩公开配图，请打开原帖核对",
    };
  }
}
