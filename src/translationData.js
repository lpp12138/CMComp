// Node, development and single-file consumers keep synchronous access to every
// language. The Vite app build substitutes per-language loaders.
export { default as messages } from "./messages.json" with { type: "json" };
export const loaders = [];
