// Android calls dispatchEvent in the WebView. Only the root lets it return true.
export function bindAndroidBack(host, navigate) {
  function back(event) {
    const doc = host.document;
    const dialog =
      doc.querySelector("dialog.native-output[open]") ||
      doc.activeElement?.closest("dialog[open]") ||
      doc.querySelector("dialog.mr-zoom[open], dialog.link-preview[open]") ||
      doc.querySelector("dialog[open]");
    if (dialog) {
      event.preventDefault();
      // Preserve the form's busy lock and discard confirmation, even on older WebViews.
      if (dialog.requestClose) dialog.requestClose();
      else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true })))
        dialog.close();
      return;
    }
    const chat = doc.querySelector(".ac-panel:not([hidden])");
    if (chat) {
      event.preventDefault();
      chat.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      return;
    }
    const close =
      doc.querySelector(".map-shell .atlas-header > button") ||
      doc.querySelector(".map-shell .cv-info > button") ||
      doc.querySelector(".map-shell.expanded .cv-expand");
    if (close) {
      event.preventDefault();
      close.click();
    } else if (navigate()) event.preventDefault();
  }
  host.addEventListener("cmcomp-back", back);
  return () => host.removeEventListener("cmcomp-back", back);
}
