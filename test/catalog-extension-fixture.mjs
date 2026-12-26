// Route the browser extension's catalog messages to this test's HTTP fixtures.
// No extension, real account or browser profile is needed.
export function mockCatalogExtension(page) {
  return page.addInitScript(() => {
    window.chrome ??= {};
    window.chrome.runtime ??= {};
    window.chrome.runtime.sendMessage = async (_, request) => {
      if (request.action === "status")
        return {
          enabled: true,
          directoryPages: true,
          chatReader: true,
          reusableMap: true,
          companies: true,
        };
      if (request.action !== "catalog")
        throw Error("Unexpected extension call");
      const response = await fetch("/api/agent/webcatalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request.input),
      });
      return response.json();
    };
  });
}
