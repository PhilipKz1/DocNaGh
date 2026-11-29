"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { recordManualPayment, sendPaddleInvoice, updateBillingEmail } from "@/app/harbor/billingActions";

type Result = { error: string | null; message?: string };
const initial: Result = { error: null };

const inputClass =
  "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-600";
const buttonClass =
  "rounded-md bg-teal-600 text-white px-4 py-2 text-sm font-medium hover:bg-teal-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:opacity-50";

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass}>
      {pending ? pendingLabel : label}
    </button>
  );
}

function Feedback({ state }: { state: Result }) {
  if (state.error) return <p role="alert" className="text-sm text-red-600">{state.error}</p>;
  if (state.message) return <p role="status" className="text-sm text-green-700">{state.message}</p>;
  return null;
}

export function BillingEmailForm({ clinicId, billingEmail }: { clinicId: string; billingEmail: string | null }) {
  const [state, action] = useFormState(updateBillingEmail, initial);
  return (
    <form action={action} className="space-y-2 max-w-sm">
      <input type="hidden" name="clinicId" value={clinicId} />
      <label htmlFor="billingEmail" className="text-sm font-medium">Billing contact email</label>
      <div className="flex gap-2">
        <input id="billingEmail" name="billingEmail" type="email" required defaultValue={billingEmail ?? ""} className={inputClass} />
        <Submit label="Save" pendingLabel="Saving…" />
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function SendInvoiceButton({ clinicId, disabledReason }: { clinicId: string; disabledReason: string | null }) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<Result>(initial);
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending || disabledReason !== null}
        className={buttonClass}
        onClick={async () => {
          setPending(true);
          setState(await sendPaddleInvoice(clinicId));
          setPending(false);
        }}
      >
        {pending ? "Sending…" : "Send yearly invoice (Paddle)"}
      </button>
      {disabledReason && <p className="text-xs text-slate-500">{disabledReason}</p>}
      <Feedback state={state} />
    </div>
  );
}

export function RecordPaymentForm({ clinicId, defaultCurrency }: { clinicId: string; defaultCurrency: string }) {
  const [state, action] = useFormState(recordManualPayment, initial);
  return (
    <form action={action} className="grid max-w-md grid-cols-2 gap-3">
      <input type="hidden" name="clinicId" value={clinicId} />
      <div className="col-span-2 space-y-1">
        <label htmlFor="method" className="text-sm font-medium">Method</label>
        <select id="method" name="method" className={inputClass} defaultValue="momo">
          <option value="momo">MTN MoMo</option>
          <option value="bank_transfer">Bank transfer</option>
          <option value="other">Other</option>
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="amount" className="text-sm font-medium">Amount</label>
        <input id="amount" name="amount" type="number" step="0.01" min="0.01" required className={inputClass} />
      </div>
      <div className="space-y-1">
        <label htmlFor="currency" className="text-sm font-medium">Currency</label>
        <input id="currency" name="currency" required maxLength={3} defaultValue={defaultCurrency} className={inputClass} />
      </div>
      <div className="col-span-2 space-y-1">
        <label htmlFor="reference" className="text-sm font-medium">Transaction ID / reference</label>
        <input id="reference" name="reference" required maxLength={200} className={inputClass} />
      </div>
      <div className="space-y-1">
        <label htmlFor="months" className="text-sm font-medium">Months covered</label>
        <input id="months" name="months" type="number" min={1} max={36} defaultValue={12} className={inputClass} />
      </div>
      <p className="col-span-2 text-xs text-slate-500">
        Only for payments received outside Paddle (e.g. MTN MoMo), and only after confirming the money arrived. Paddle invoices sync automatically. Ghana VAT on payments outside Paddle is your responsibility.

      </p>
      <div className="col-span-2 space-y-2">
        <Submit label="Record payment" pendingLabel="Recording…" />
        <Feedback state={state} />
      </div>
    </form>
  );
}
