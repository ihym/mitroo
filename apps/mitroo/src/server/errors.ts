import { SourceHttpError } from "@mitroo/sources/http";

/** A short reason for the widget and the model; never includes the GEMI key. */
export function describeError(error: unknown): string {
  if (error instanceof SourceHttpError) {
    return error.status === 429
      ? `${error.source} is getting too many requests to answer right now`
      : `${error.source} answered HTTP ${error.status}`;
  }
  return error instanceof Error ? error.message : String(error);
}
