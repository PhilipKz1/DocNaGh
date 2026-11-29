import "server-only";
import { Environment, Paddle } from "@paddle/paddle-node-sdk";

let client: Paddle | null = null;

/**
 * Server-only Paddle client. Paddle is our merchant of record: it is the
 * legal seller to the clinic, so it calculates, collects and remits Ghana
 * VAT/levies. Use a server-side API key scoped to customers, addresses,
 * transactions (read/write) and subscriptions (read). Never NEXT_PUBLIC_.
 */
export function getPaddle(): Paddle {
  const key = process.env.PADDLE_API_KEY;
  if (!key) throw new Error("PADDLE_API_KEY is not set");
  client ??= new Paddle(key, {
    environment: process.env.PADDLE_ENVIRONMENT === "production" ? Environment.production : Environment.sandbox,
  });
  return client;
}

export function isPaddleConfigured(): boolean {
  return Boolean(process.env.PADDLE_API_KEY && process.env.PADDLE_PRICE_ID);
}

/** Paddle amounts are strings in the currency's minor unit (e.g. cents). */
export function minorUnits(amount: string | null | undefined): number {
  const n = Number(amount ?? 0);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** Transactions for a customer that are issued but unpaid. */
export async function openInvoices(customerId: string) {
  const collection = getPaddle().transactions.list({
    customerId: [customerId],
    status: ["billed", "past_due"],
  });
  return collection.next();
}
