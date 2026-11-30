import { NextRequest, NextResponse } from "next/server";
import { enqueue, flushQueue } from "@/lib/server/activityQueue";
import { flushQueue as flushCarQueue } from "@/lib/server/carQueue";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const authorization = req.headers.get("authorization");
    const list = Array.isArray(payload) ? payload : [payload];

    const serialized = list
      .filter((p: any) => p && typeof p === "object")
      .map((p: any) => ({
        ...p,
        tozin_id: Number(p.tozin_id ?? p.id),
        vehicle_plate: p?.Car?.license_plate ?? p.vehicle_plate,
        vehicle_id: p?.Car?.pk ?? p.vehicle_id,
        weighing_type_id: p?.Action?.pk ?? p.weighing_type_id,
        weighing_type_name:
          p?.work_type?.name ?? p?.Action?.name ?? p?.name ?? "",
      }))
      .filter((p: any) => Number.isFinite(p.tozin_id));

    // 1. persist the activity in `.queue/logs` first (works fully offline)
    const queued = await enqueue(serialized);

    // 2. vehicles created offline must reach Django before their activities
    const carResult = await flushCarQueue(authorization);

    // 3. send every pending activity that can be sent now
    const result = await flushQueue(authorization);

    return NextResponse.json(
      {
        detail: "Activity stored offline",
        queued: queued.added,
        updated: queued.updated,
        ...result,
        carSent: carResult.sent,
        carCars: carResult.cars,
      },
      { status: 200 },
    );
  } catch (error: any) {
    globalThis.console.error("Activity queue error:", error);
    return NextResponse.json(
      { error: error?.message ?? "unknown error", offline: true },
      { status: 500 },
    );
  }
}
