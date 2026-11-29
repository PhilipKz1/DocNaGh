"use client";

import Script from "next/script";
import { useState } from "react";

type PaddleGlobal = {
  Environment: { set: (env: string) => void };
  Initialize: (opts: { token: string; eventCallback?: (e: { name?: string }) => void }) => void;
};

export function PaddleCheckout({
  nonce,
  token,
  environment,
}: {
  nonce?: string;
  token: string;
  environment: "sandbox" | "production";
}) {
  const [status, setStatus] = useState<"loading" | "open" | "paid" | "error">("loading");

  if (!token) {
    return <p className="text-sm text-red-600">Online payment isn&apos;t configured yet. Please pay by bank transfer using the details on your invoice.</p>;
  }

  return (
    <>
      <Script
        src="https://cdn.paddle.com/paddle/v2/paddle.js"
        nonce={nonce}
        strategy="afterInteractive"
        onLoad={() => {
          const Paddle = (window as unknown as { Paddle?: PaddleGlobal }).Paddle;
          if (!Paddle) return setStatus("error");
          if (environment === "sandbox") Paddle.Environment.set("sandbox");
          // With ?_ptxn= in the URL, Paddle.js opens checkout for that invoice automatically.
          Paddle.Initialize({
            token,
            eventCallback: (e) => {
              if (e.name === "checkout.loaded") setStatus("open");
              if (e.name === "checkout.completed") setStatus("paid");
            },
          });
        }}
        onError={() => setStatus("error")}
      />
      <p role="status" className="text-sm text-slate-600">
        {status === "loading" && "Opening secure checkout…"}
        {status === "open" && "Complete the payment in the secure Paddle checkout."}
        {status === "paid" && "Thank you — payment received. Your clinic's access will update within a minute."}
        {status === "error" && "The checkout couldn't load. Please use the bank transfer details on your invoice, or try again."}
      </p>
    </>
  );
}
