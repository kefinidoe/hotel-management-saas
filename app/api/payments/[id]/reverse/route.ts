import { NextResponse } from "next/server";

// Reversals are no longer offered. Keep this tombstone so stale clients cannot
// accidentally create ledger entries; historical reversals remain readable.
export async function POST(_request: Request, _context: { params: Promise<{ id: string }> }) {
  return NextResponse.json({ error: "Payment reversals are no longer available." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
