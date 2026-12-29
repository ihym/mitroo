// Keeps one caller of the hosted mitroo from using up its free quotas or
// reading the register out. Counts live in memory: a new instance starts
// afresh, which is close enough, and no address is ever stored.

const MINUTE = 60_000;

/** Whether this caller may go on, for at most `perMinute` calls each. */
export function createRateLimit(
  perMinute: number,
  now: () => number = Date.now,
): (caller: string) => boolean {
  let minute = 0;
  let calls = new Map<string, number>();
  return (caller) => {
    const current = Math.floor(now() / MINUTE);
    if (current !== minute) {
      minute = current;
      calls = new Map();
    }
    const count = (calls.get(caller) ?? 0) + 1;
    calls.set(caller, count);
    return count <= perMinute;
  };
}
