// What the connected client can do, and talking to the person through it:
// progress, widgets, and asking them to pick one of several matches.

import { getUiCapability } from "@modelcontextprotocol/ext-apps/server";
import {
  acceptedContent,
  CLIENT_CAPABILITIES_META_KEY,
  inputRequired,
  type CallToolResult,
  type ClientCapabilities,
  type InputRequiredResult,
  type McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { z } from "zod";

/** How long a 2025 client may take to pick an option. */
const PICK_TIMEOUT_MS = 10 * 60_000;

/**
 * What the client declared it supports: on every request for 2026-07-28
 * clients, once at the start of the connection for older ones. A stateless
 * HTTP server never sees the latter, so it can be unknown.
 */
function clientCapabilities(
  server: McpServer,
  ctx: ServerContext,
): ClientCapabilities | undefined {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  return (
    (envelope?.[CLIENT_CAPABILITIES_META_KEY] as
      | ClientCapabilities
      | undefined) ?? server.server.getClientCapabilities()
  );
}

export function canElicit(server: McpServer, ctx: ServerContext): boolean {
  return clientCapabilities(server, ctx)?.elicitation !== undefined;
}

/**
 * Drops the widget's data for a host known not to render widgets, which may
 * otherwise hand that JSON to the model; the text carries the answer. An
 * unknown host keeps it, since most hosts that reach us statelessly render
 * widgets.
 */
export function forHost(
  server: McpServer,
  ctx: ServerContext,
  result: CallToolResult,
): CallToolResult {
  const capabilities = clientCapabilities(server, ctx);
  if (!capabilities || getUiCapability(capabilities)) return result;
  return { content: result.content, isError: result.isError };
}

/**
 * Reports progress when the client asked for it: each call sends the next
 * step with a message, so the client can show the lookup advancing (and, if
 * it resets its timeout on progress, keep waiting). Steps only ever go up, as
 * the protocol requires, whichever part of the call reports them.
 */
export function progress(
  ctx: ServerContext,
): ((message: string) => void) | undefined {
  const progressToken = ctx.mcpReq._meta?.progressToken;
  if (progressToken === undefined) return undefined;
  let step = 0;
  return (message) => {
    void ctx.mcpReq
      .notify({
        method: "notifications/progress",
        params: { progressToken, progress: ++step, message },
      })
      .catch(() => {});
  };
}

export interface Waiting {
  report?: (message: string) => void;
  /** How often a 2025 client waiting for the person hears progress. */
  heartbeatMs: number;
}

export type Picked =
  | { value: string }
  /** A 2026-07-28 client: return this, and the client calls again with the answer. */
  | { ask: InputRequiredResult }
  | { declined: true }
  /** The client cannot show a form; hand the choice back as text. */
  | { cannotAsk: true };

/**
 * Asks the person to pick one of `choices` through an elicitation form.
 *
 * - 2026-07-28 clients get the question as the result, answer it, and call
 *   again, so nothing stays open while the person thinks.
 * - 2025 clients on stdio get a real request while the call stays open, with
 *   progress heartbeats for clients that reset their timeout on progress.
 * - Anything else, or an answer that is not one of the choices, comes back
 *   as `declined` or `cannotAsk`, never a hung call.
 */
export async function pickOne(
  server: McpServer,
  ctx: ServerContext,
  {
    field,
    label,
    question,
    choices,
    waiting,
  }: {
    /** The form field, and the key the answer comes back under. */
    field: string;
    label: string;
    question: string;
    choices: { value: string; title: string }[];
    waiting: Waiting;
  },
): Promise<Picked> {
  const schema = z.object({ [field]: z.string() });
  // The answer comes from the client, so accept only one of the choices.
  const pick = (content: unknown): Picked => {
    const value = schema.safeParse(content).data?.[field]?.trim();
    return choices.some((choice) => choice.value === value) && value
      ? { value }
      : { declined: true };
  };

  // A 2026-07-28 client calling again with the person's answer.
  if (ctx.mcpReq.inputResponses?.[field] !== undefined) {
    return pick(acceptedContent(ctx.mcpReq.inputResponses, field, schema));
  }
  if (!canElicit(server, ctx)) return { cannotAsk: true };

  const request = {
    message: question,
    requestedSchema: {
      type: "object" as const,
      properties: {
        [field]: {
          type: "string" as const,
          title: label,
          oneOf: choices.map((choice) => ({
            const: choice.value,
            title: choice.title,
          })),
        },
      },
      required: [field],
    },
  };
  if (ctx.mcpReq.envelope) {
    return {
      ask: inputRequired({
        inputRequests: { [field]: inputRequired.elicit(request) },
      }),
    };
  }
  // The SDK's shim for inputRequired cannot send heartbeats, so 2025
  // clients get the request directly.
  const answer = await whileWaiting(
    waiting,
    `Waiting for the person to pick a ${label.toLowerCase()}`,
    () =>
      ctx.mcpReq.elicitInput(
        { mode: "form", ...request },
        { timeout: PICK_TIMEOUT_MS },
      ),
  ).catch(() => undefined);
  return answer?.action === "accept"
    ? pick(answer.content)
    : { declined: true };
}

/** Runs `wait`, reporting progress every `heartbeatMs` until it settles. */
async function whileWaiting<T>(
  { report, heartbeatMs }: Waiting,
  message: string,
  wait: () => Promise<T>,
): Promise<T> {
  if (!report) return wait();
  const timer = setInterval(() => report(message), heartbeatMs);
  try {
    return await wait();
  } finally {
    clearInterval(timer);
  }
}
