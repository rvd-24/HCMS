// Choices for a clinic's details, used when registering and when editing.
const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"];
const SLOT_MINUTES = [15, 20, 30, 45, 60];

/** The clinic's present value stays on offer, even if it isn't one of the usual choices. */
export const timezoneOptions = (current: string) => [...new Set([...TIMEZONES, current])].map((z) => ({ value: z, label: z }));
export const slotOptions = (current: number) =>
  [...new Set([...SLOT_MINUTES, current])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: `${m} minutes` }));

/** Where this browser is. Chrome still calls Kolkata by its old name. */
export const localTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Asia/Calcutta", "Asia/Kolkata") || "Asia/Kolkata";
