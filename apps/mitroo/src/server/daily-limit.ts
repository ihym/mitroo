// The hosted mitroo's free allowance, counted in tool calls. Whoever reaches it
// is told so in the chat, since most clients show an HTTP 429 as a broken
// connection.

import { BlockList } from "node:net";
import type { LimitReached } from "../shared/limit";
import { createRateLimit, PER_DAY, type SharedCount } from "./rate-limit";

/**
 * About 100 companies looked at closely. At 100 lookups someone was refused on
 * each of the first two days (checked 31/12/2026), and an office can share one
 * address. A quarter of what everyone has, so one caller cannot use it all.
 */
const LOOKUPS_PER_PERSON = 500;
/**
 * Vercel's free 4 CPU hours a month are about 60,000 calls at the 0.2 s each
 * takes, or half as many when the widget loads every time (measured 30/12/2026).
 */
const LOOKUPS_FOR_EVERYONE = 2_000;
/** Longer than any id ChatGPT sends, so that a made-up one stays small. */
const MAX_SUBJECT_LENGTH = 200;

/**
 * Where Anthropic calls connectors from, for everyone on claude.ai and Claude
 * Desktop: https://platform.claude.com/docs/en/api/ip-addresses (30/12/2026).
 */
const claude = new BlockList();
claude.addSubnet("160.79.104.0", 21);
claude.addSubnet("153.61.208.0", 20);

const RUN_IT_YOURSELF = "https://potm.dev/mitroo#run-it-yourself";

export interface Asking {
  address: string;
  /** The request's `_meta`. */
  meta?: Record<string, unknown>;
}

/** Counts a lookup, and says which limit it is over, if any. */
export function createDailyLimit({
  shared,
  now,
  perPerson = LOOKUPS_PER_PERSON,
  forEveryone = LOOKUPS_FOR_EVERYONE,
}: {
  shared?: SharedCount;
  now?: () => number;
  perPerson?: number;
  forEveryone?: number;
}): (asking: Asking) => Promise<LimitReached | null> {
  const mayAsk = createRateLimit({
    name: "person",
    limit: perPerson,
    period: PER_DAY,
    shared,
    now,
  });
  const mayAnswer = createRateLimit({
    name: "everyone",
    limit: forEveryone,
    period: PER_DAY,
    shared,
    now,
  });
  return async (asking) => {
    const person = personOf(asking);
    if (person !== null && !(await mayAsk(person))) {
      return { view: "limit", reached: "person", lookups: perPerson };
    }
    if (!(await mayAnswer("all"))) {
      return { view: "limit", reached: "everyone", lookups: forEveryone };
    }
    return null;
  };
}

/** What tells this person apart from others, or null when nothing does. */
function personOf({ address, meta }: Asking): string | null {
  // ChatGPT's own anonymous id for a person, sent for rate limits:
  // https://developers.openai.com/apps-sdk/reference
  const subject = meta?.["openai/subject"];
  if (typeof subject === "string" && subject) {
    return `chatgpt:${subject.slice(0, MAX_SUBJECT_LENGTH)}`;
  }
  return claude.check(address) ? null : address;
}

export function describeLimit({ reached, lookups }: LimitReached): string {
  return [
    reached === "person"
      ? `This person has used today's ${lookups} free mitroo lookups.`
      : `Today's free mitroo lookups, ${lookups.toLocaleString("en")} for everyone together, are used up.`,
    "They start again at midnight, Greek time.",
    `Running mitroo on one's own computer with a free GEMI key has no daily limit: ${RUN_IT_YOURSELF}`,
    "Tell the person this, and do not call mitroo again today.",
  ].join(" ");
}
