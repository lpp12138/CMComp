import { mobileCatalog } from "./mobileCatalog.js";

// WebView2 routes both native catalog views through the main window. A
// delayed response from one view must never complete the other's request.
export function windowsSession(webview, timeout = 70000) {
  return {
    async cancel({ slot, requestId }) {
      webview.postMessage({ slot, id: requestId, input: { action: "cancel" } });
    },
    async run(request) {
      if (!webview) throw Error("请连接 Circle.ms 后重试");
      const id = request.requestId ?? crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup();
          reject(Error("请连接 Circle.ms 后重试"));
        }, request.input?.connectionSeconds
          ? request.input.connectionSeconds * 1000 + 10000
          : timeout);
        function cleanup() {
          clearTimeout(timer);
          webview.removeEventListener("message", receive);
        }
        function receive({ data }) {
          if (data?.id !== id) return;
          cleanup();
          if (data.error) reject(Error(data.error));
          else resolve({ result: data.result });
        }
        webview.addEventListener("message", receive);
        try {
          webview.postMessage({ ...request, id });
        } catch (error) {
          cleanup();
          reject(error);
        }
      });
    },
  };
}

const session = windowsSession(globalThis.chrome?.webview);
export const runCatalog = (input, signal) =>
  mobileCatalog(input, signal, session);
