/**
 * Backward-compatible alias for the canonical tenant subscription endpoint.
 * All authentication, billing recovery access, lifecycle state, and invoice
 * history come directly from `/api/subscription`.
 */
export { dynamic, GET } from "@/app/api/subscription/route";
