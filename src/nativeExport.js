import { Capacitor, registerPlugin } from "@capacitor/core";

export const files = registerPlugin("CMCompFiles");
export const nativeExport = Capacitor.isNativePlatform();

const types = {
  pdf: "application/pdf",
  png: "image/png",
  zip: "application/zip",
  html: "text/html",
  csv: "text/csv",
};
const chunkSize = 192 * 1024;

function encode(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export async function exportFile(file, action, onProgress, signal) {
  const { name, size } = file;
  const ext = name.slice(name.lastIndexOf(".") + 1);
  if (
    !nativeExport ||
    !["save", "share"].includes(action) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,126}$/.test(name) ||
    !name.includes(".") ||
    name.includes("..") ||
    !Object.hasOwn(types, ext) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 2147483647
  )
    throw Error("Invalid native export");

  signal?.throwIfAborted();
  const { id } = await files.beginExport({ name, mimeType: types[ext], size });
  if (typeof id !== "string" || !id) throw Error("Missing native export ID");
  try {
    // Wait for each write so the bridge only retains one base64 chunk.
    for (let offset = 0; offset < size; offset += chunkSize) {
      signal?.throwIfAborted();
      const end = Math.min(offset + chunkSize, size);
      const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
      if (bytes.length !== end - offset) throw Error("Incomplete export data");
      await files.appendExport({ id, offset, base64: encode(bytes) });
      onProgress?.(end, size);
    }
    signal?.throwIfAborted();
    const { status } = await files.finishExport({ id, action });
    if (
      status === "cancelled" ||
      (action === "save"
        ? status === "saved"
        : status === "shared" || status === "presented")
    )
      return status;
    throw Error("Unexpected native export result");
  } catch (error) {
    // finishExport may already have released the native session.
    await files.discardExport({ id }).catch(() => {});
    throw error;
  }
}
