import { NextResponse } from "next/server";
import { requireClinicAdmin } from "@/lib/adminAuth";
import { getPaddle, isPaddleConfigured, openInvoices } from "@/lib/paddle";

/**
 * Sends a clinic admin to the PDF of their own clinic's open Paddle invoice
 * (it carries the bank-transfer details). The clinic is resolved from the
 * signed-in session, never from the request, so nobody can fetch another
 * clinic's invoice.
 */
export async function GET() {
  const { supabase, provider } = await requireClinicAdmin();
  if (!isPaddleConfigured()) return NextResponse.json({ error: "Billing not configured" }, { status: 404 });

  const { data: clinic } = await supabase
    .from("clinics")
    .select("paddle_customer_id")
    .eq("id", provider.clinic_id)
    .single();
  if (!clinic?.paddle_customer_id) return NextResponse.json({ error: "No invoice" }, { status: 404 });

  const [invoice] = await openInvoices(clinic.paddle_customer_id);
  if (!invoice) return NextResponse.json({ error: "No open invoice" }, { status: 404 });

  const pdf = await getPaddle().transactions.getInvoicePDF(invoice.id);
  return NextResponse.redirect(pdf.url);
}
