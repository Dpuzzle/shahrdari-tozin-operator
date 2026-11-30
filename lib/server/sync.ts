import {
  countPendingActivities,
  flushQueue as flushActivityQueue,
  getPendingActivityIds,
} from "./activityQueue";
import { countPendingCars, flushQueue as flushCarQueue } from "./carQueue";
import { pingBackend } from "./backend";
import { getSyncState } from "./syncState";

export interface FlushAllResult {
  online: boolean;
  lastConnectedAt: string | null;
  activity: Awaited<ReturnType<typeof flushActivityQueue>>;
  car: Awaited<ReturnType<typeof flushCarQueue>>;
  pending: {
    activity: number;
    car: number;
    activityIds: number[];
  };
}

/**
 * Send everything that was stored offline. Vehicles are sent before
 * activities so an activity created for an offline vehicle can be remapped to
 * the real Django id.
 */
export async function flushAll(
  authorization?: string | null,
): Promise<FlushAllResult> {
  const car = await flushCarQueue(authorization);
  const activity = await flushActivityQueue(authorization);

  const [pendingActivity, pendingCar, activityIds] = await Promise.all([
    countPendingActivities(),
    countPendingCars(),
    getPendingActivityIds(),
  ]);

  const attempted =
    car.sent +
    car.failed +
    activity.sent +
    activity.failed +
    pendingCar +
    pendingActivity;

  // If the queues were empty there was nothing to send, so probe the server
  // instead of reporting "offline" simply because no request was made.
  const online =
    attempted > 0
      ? car.online || activity.online
      : await pingBackend(authorization);

  const finalState = await getSyncState();

  return {
    online,
    lastConnectedAt: finalState.lastConnectedAt,
    activity,
    car,
    pending: {
      activity: pendingActivity,
      car: pendingCar,
      activityIds,
    },
  };
}
