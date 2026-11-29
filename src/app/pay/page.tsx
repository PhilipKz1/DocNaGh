import type { Metadata } from "next";
import { headers } from "next/headers";
import { PaddleCheckout } from "./PaddleCheckout";

export const metadata: Metadata = {
  title: "Pay invoice — MedSwyft",
  robots: { index: false, follow: false },
};

/**
 * Paddle's "default payment link". Invoice emails link here with
 * ?_ptxn=<transaction id>; Paddle.js then opens its own checkout overlay,
 * so card details are entered only on Paddle's iframe, never on our page.
 * Payment confirmation reaches us through the webhook, not this page.
 */
export default async function PayPage() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Pay your MedSwyft invoice</h1>
      <PaddleCheckout
        nonce={nonce}
        token={process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN ?? ""}
        environment={process.env.NEXT_PUBLIC_PADDLE_ENVIRONMENT === "production" ? "production" : "sandbox"}
      />
    </main>
  );
}
