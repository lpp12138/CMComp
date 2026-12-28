const prefix = "cmcomp.reader.preferences.";

export function readerPreferences() {
  try {
    return {
      resume: localStorage.getItem(prefix + "resume") !== "off",
      preload: localStorage.getItem(prefix + "preload") !== "off",
      fillCuts: localStorage.getItem(prefix + "fillCuts") !== "off",
    };
  } catch {
    return { resume: true, preload: true, fillCuts: true, failed: true };
  }
}

export function setReaderPreference(name, enabled) {
  if (enabled) localStorage.removeItem(prefix + name);
  else localStorage.setItem(prefix + name, "off");
}
