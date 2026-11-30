import { authHeaders, backendRequest } from "./backend";
import { getOfflineCache, saveOfflineCache, type OfflineCache } from "./cache";
import { markAttempt, markSynced } from "./syncState";

function isOk(status: number): boolean {
  return status >= 200 && status < 300;
}

/**
 * Pull the catalogues the operator needs to work offline from Django and write
 * them to `.queue/logs/offline_data.json`.
 *
 * Returns the fresh cache on success, or `null` when the server could not be
 * reached (the caller should then use the cached copy).
 */
export async function pullFromServer(
  authorization?: string | null,
): Promise<OfflineCache | null> {
  await markAttempt();
  const headers = authHeaders(authorization);

  const [actionsRes, carsRes, activityRes, mabdaRes] = await Promise.all([
    backendRequest({ url: "Action/712daa/", method: "GET", headers, timeout: 30_000 }),
    backendRequest({ url: "cars/", method: "GET", headers, timeout: 30_000 }),
    backendRequest({ url: "activity/?all=1", method: "GET", headers, timeout: 30_000 }),
    backendRequest({ url: "mabda/", method: "GET", headers, timeout: 30_000 }),
  ]);

  if (!isOk(actionsRes.status) || !isOk(carsRes.status)) {
    return null;
  }

  const actions = Array.isArray(actionsRes.data?.Action)
    ? actionsRes.data.Action
    : [];
  const cars = Array.isArray(carsRes.data)
    ? carsRes.data
    : Array.isArray(carsRes.data?.Car)
      ? carsRes.data.Car
      : [];
  const activities = isOk(activityRes.status)
    ? Array.isArray(activityRes.data?.Weighing)
      ? activityRes.data.Weighing
      : []
    : [];
  const mabda = isOk(mabdaRes.status)
    ? Array.isArray(mabdaRes.data)
      ? mabdaRes.data
      : Array.isArray(mabdaRes.data?.Mabda)
        ? mabdaRes.data.Mabda
        : []
    : [];

  const lastTozinId = isOk(activityRes.status)
    ? Number(activityRes.data?.last_tozin_id ?? 0)
    : 0;

  const patch: Partial<OfflineCache> = {
    Action: actions,
    Car: cars,
  };

  // Do not wipe a previously cached list when one endpoint fails.
  if (isOk(activityRes.status)) {
    patch.Activity = activities;
    patch.last_tozin_id = Number.isFinite(lastTozinId) ? lastTozinId : 0;
  }
  if (isOk(mabdaRes.status)) {
    patch.Mabda = mabda;
  }

  const cache = await saveOfflineCache(patch);

  await markSynced();
  return cache;
}

export async function getCachedData(): Promise<OfflineCache> {
  return getOfflineCache();
}
