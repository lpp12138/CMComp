// An unset preference preserves each reader's original deadline.
export const socialTimeouts = [3, 5, 8, 15, 30, 45];
export const socialTimeout = (seconds) =>
  socialTimeouts.includes(seconds) ? seconds : 0;
