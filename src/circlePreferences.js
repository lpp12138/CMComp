const key = "cmcomp.preference";

export function loadCirclePreferences() {
  try {
    return JSON.parse(localStorage[key]) || { learn: true };
  } catch {
    return { learn: true };
  }
}

export function saveCirclePreferences(preferences) {
  try {
    localStorage[key] = JSON.stringify(preferences);
    return true;
  } catch {
    return false;
  }
}
