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

let paddleIps: { cidrs: string[]; fetchedAt: number } | null = null;

/** Paddle's published webhook source ranges (per environment), cached for an hour. */
async function paddleWebhookCidrs(): Promise<string[]> {
  if (paddleIps && Date.now() - paddleIps.fetchedAt < 60 * 60 * 1000) return paddleIps.cidrs;
  const { ipv4Cidrs } = await getPaddle().ipAddresses.get();
  paddleIps = { cidrs: ipv4Cidrs, fetchedAt: Date.now() };
  return ipv4Cidrs;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export function ipInCidrs(ip: string, cidrs: string[]): boolean {
  const addr = ipv4ToInt(ip);
  if (addr === null) return false;
  return cidrs.some((cidr) => {
    const [base, bitsStr] = cidr.split("/");
    const baseInt = ipv4ToInt(base);
    const bits = Number(bitsStr ?? 32);
    if (baseInt === null || !(bits >= 0 && bits <= 32)) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (addr & mask) === (baseInt & mask);
  });
}

/**
 * Defense in depth on top of signature verification: the webhook only
 * accepts requests from Paddle's published IPs. On Vercel, x-real-ip is set
 * by the platform from the connecting address (clients can't spoof it).
 * If Paddle's IP list can't be fetched we fail closed; Paddle retries.
 */
export async function isFromPaddle(request: Request): Promise<boolean> {
  const ip = request.headers.get("x-real-ip") ?? "";
  try {
    return ipInCidrs(ip, await paddleWebhookCidrs());
  } catch (err) {
    console.error("[paddle] could not load Paddle IP ranges", err);
    return false;
  }
}
