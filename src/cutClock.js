// Use the same epoch across tabs sharing the personal IndexedDB. Some
// WebViews round performance.now(), even for successive asynchronous calls.
let last = 0;
export function cutClock() {
  last = Math.max(performance.timeOrigin + performance.now(), last + 0.001);
  return last;
}
