import assert from "node:assert/strict";

// Focus may open search history and rerender the controlled field. Complete
// that gesture before sending input, as a user does with a touch keyboard.
export async function fillSearch(input, query, { touch = false } = {}) {
  if (touch) await input.tap();
  else await input.click();
  await input.fill(query);
  assert.equal(await input.inputValue(), query);
}

export async function searchMapByTouch(page, query) {
  await fillSearch(page.locator(".cv-find input"), query, { touch: true });
  await page.locator(".cv-find button").tap();
}
