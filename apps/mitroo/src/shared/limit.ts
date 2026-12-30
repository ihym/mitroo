/** What a tool of the hosted mitroo answers once its free lookups are used up. */
export interface LimitReached {
  view: "limit";
  /** Whether this person's lookups ran out, or everyone's together. */
  reached: "person" | "everyone";
  lookups: number;
}
