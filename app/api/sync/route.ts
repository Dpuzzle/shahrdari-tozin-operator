import { NextRequest, NextResponse } from "next/server";
import { getOfflineCache } from "@/lib/server/cache";
import { pingBackend } from "@/lib/server/backend";
import { pullFromServer } from "@/lib/server/pull";
import { flushAll } from "@/lib/server/sync";
import {
  countPendingActivities,
  getPendingActivityIds,
} from "@/lib/server/activityQueue";
import { countPendingCars } from "@/lib/server/carQueue";
import { getSyncState, markAttempt, markConnected } from "@/lib/server/syncState";

export const dynamic = "force-dynamic";

async function buildStatus() {
  const [state, pendingActivity, pendingCar, activityIds] = await Promise.all([
    getSyncState(),
    countPendingActivities(),
    countPendingCars(),
    getPendingActivityIds(),
  ]);

  return {
    lastConnectedAt: state.lastConnectedAt,
    lastSyncedAt: state.lastSyncedAt,
    lastAttemptAt: state.lastAttemptAt,
    pending: {
      activity: pendingActivity,
      car: pendingCar,
      activityIds,
    },
  };
}

export async function GET(req: NextRequest) {
  const authorization = req.headers.get("authorization");
  const mode = req.nextUrl.searchParams.get("mode") || "full";

  if (mode === "cache") {
    const [data, status] = await Promise.all([getOfflineCache(), buildStatus()]);
    return NextResponse.json({
      online: null,
      source: "cache",
      ...status,
      data,
    });
  }

  if (mode === "status") {
    await markAttempt();
    const online = await pingBackend(authorization);
    if (online) await markConnected();
    const status = await buildStatus();
    return NextResponse.json({ online, source: online ? "server" : "cache", ...status });
  }

  try {
    const data = await pullFromServer(authorization);
    const status = await buildStatus();

    if (!data) {
      const cached = await getOfflineCache();
      return NextResponse.json({
        online: false,
        source: "cache",
        ...status,
        data: cached,
      });
    }

    return NextResponse.json({
      online: true,
      source: "server",
      ...status,
      data,
    });
  } catch (error: any) {
    const cached = await getOfflineCache();
    const status = await buildStatus();
    return NextResponse.json({
      online: false,
      source: "cache",
      error: error?.message ?? "unknown error",
      ...status,
      data: cached,
    });
  }
}

export async function POST(req: NextRequest) {
  const authorization = req.headers.get("authorization");

  try {
    const result = await flushAll(authorization);
    const status = await buildStatus();
    return NextResponse.json({ ...result, ...status }, { status: 200 });
  } catch (error: any) {
    const status = await buildStatus();
    return NextResponse.json(
      {
        online: false,
        error: error?.message ?? "unknown error",
        ...status,
      },
      { status: 200 },
    );
  }
}
