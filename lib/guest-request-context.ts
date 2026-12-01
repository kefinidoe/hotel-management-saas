import { NextResponse } from "next/server";

/** Optional compatibility headers bind first-party guest edits to the reviewed context. */
export function checkGuestRequestContext(req: Request, hotelId: string, userId: string) {
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== hotelId) || (expectedActor && expectedActor !== userId)) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh before updating this guest." }, { status: 409 });
  }
}
