import { NextResponse } from "next/server";
import { withLogging } from "@/lib/with-logging";

export const GET = withLogging(async () =>
  NextResponse.json({ status: "ok", timestamp: new Date().toISOString() }),
);
