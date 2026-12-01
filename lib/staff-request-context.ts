import { NextResponse } from "next/server";

/** First-party forms bind a staff mutation to the context in which it was reviewed. */
export function checkStaffRequestContext(req: Request, hotelId: string, userId: string) {
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== hotelId) || (expectedActor && expectedActor !== userId)) {
    return NextResponse.json({ error: "The active hotel or user changed. Refresh before managing staff." }, { status: 409 });
  }
}
