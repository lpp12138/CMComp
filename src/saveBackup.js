import { Capacitor, registerPlugin } from "@capacitor/core";

const files = registerPlugin("CMCompFiles");

export async function saveBackup(backup) {
  const name =
    "CMComp-personal-" + new Date().toISOString().slice(0, 10) + ".json";
  const text = JSON.stringify(backup);
  const mimeType = "application/json";
  if (Capacitor.isNativePlatform()) {
    const result = await files.save({ name, text, mimeType });
    if (result?.status === "saved" || result?.status === "cancelled")
      return result.status;
    throw Error("Unexpected file export result");
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: mimeType }));
  link.download = name;
  try {
    link.click();
    return "requested";
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
}
