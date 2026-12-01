import { proposedAdjustmentHistory, proposedAdjustmentPost } from "@/lib/closed-folio-adjustment-handler";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  return proposedAdjustmentHistory(req, context);
}
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  return proposedAdjustmentPost(req, context);
}
