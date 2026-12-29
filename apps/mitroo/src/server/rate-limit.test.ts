import { expect, it } from "vite-plus/test";
import { createRateLimit } from "./rate-limit";

it("limits each caller on their own, until the minute is over", () => {
  let now = 0;
  const mayCall = createRateLimit(2, () => now);
  expect([mayCall("a"), mayCall("a"), mayCall("a")]).toEqual([
    true,
    true,
    false,
  ]);
  expect(mayCall("b")).toBe(true);
  now = 60_000;
  expect(mayCall("a")).toBe(true);
});
