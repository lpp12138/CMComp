import { registerPlugin } from "@capacitor/core";
import { mobileCatalog } from "./mobileCatalog.js";

const session = registerPlugin("CircleSession");
export const runCatalog = (input, signal) =>
  mobileCatalog(input, signal, session);

export const openSocial = (url) => session.openSocial({ url });
