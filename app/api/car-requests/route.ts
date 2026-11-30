import { NextRequest, NextResponse } from "next/server";
import { enqueue, flushQueue } from "@/lib/server/carQueue";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const authorization = req.headers.get("authorization");

    // 1. persist the request in `.queue/logs` first (works fully offline)
    const queued = await enqueue(payload);

    // 2. send every pending request that can be sent now
    const result = await flushQueue(authorization);

    return NextResponse.json(
      { detail: "Car request stored offline", queued: queued.added, ...result },
      { status: 200 },
    );
  } catch (error: any) {
    globalThis.console.error("Car queue error:", error);
    return NextResponse.json(
      { error: error?.message ?? "unknown error", offline: true },
      { status: 500 },
    );
  }
}
