import { OFFLINE_CACHE_FILE, readJson, writeJson } from "./paths";

export interface OfflineCache {
  Action: any[];
  Car: any[];
  Mabda: any[];
  Activity: any[];
  last_tozin_id: number;
  syncedAt: string | null;
}

const EMPTY_CACHE: OfflineCache = {
  Action: [],
  Car: [],
  Mabda: [],
  Activity: [],
  last_tozin_id: 0,
  syncedAt: null,
};

export async function getOfflineCache(): Promise<OfflineCache> {
  const stored = await readJson<Partial<OfflineCache>>(OFFLINE_CACHE_FILE, {});
  return {
    ...EMPTY_CACHE,
    ...stored,
    Action: Array.isArray(stored.Action) ? stored.Action : [],
    Car: Array.isArray(stored.Car) ? stored.Car : [],
    Mabda: Array.isArray(stored.Mabda) ? stored.Mabda : [],
    Activity: Array.isArray(stored.Activity) ? stored.Activity : [],
  };
}

export async function saveOfflineCache(
  patch: Partial<OfflineCache>,
): Promise<OfflineCache> {
  const current = await getOfflineCache();
  const next: OfflineCache = {
    ...current,
    ...patch,
    syncedAt: new Date().toISOString(),
  };
  await writeJson(OFFLINE_CACHE_FILE, next);
  return next;
}
