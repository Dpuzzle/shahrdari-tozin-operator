import {
  ACTIVITY_QUEUE_FILE,
  LEGACY_ACTIVITY_QUEUE_FILE,
  appendCsvRows,
  csvEscape,
  dailyCsvPath,
  migrateLegacyQueue,
  readJson,
  withQueueLock,
  writeJson,
} from "./paths";
import { authHeaders, backendRequest } from "./backend";
import { getOfflineCache } from "./cache";
import { resolveId } from "./idMap";
import { getSyncState, markAttempt, markConnected } from "./syncState";

const CSV_COLUMNS = [
  "tozin_id",
  "id",
  "vehicle_id",
  "vehicle_plate",
  "vehicle_driver",
  "weighing_type_id",
  "weighing_type_name",
  "work_type_id",
  "Empty",
  "Full",
  "Empty_baskol_date",
  "Full_baskol_date",
  "Last_empty_baskol_date",
  "address",
  "Field_Data",
  "sent_at",
];

export interface ActivityQueueItem {
  id: string;
  tozin_id: number;
  payload: any;
  status: "pending" | "sent" | "failed";
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
}

export interface FlushResult {
  sent: number;
  failed: number;
  pending: number;
  sentIds: number[];
  online: boolean;
  response?: any;
  lastConnectedAt: string | null;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function toCsvRow(activity: any, createdAt: string): string {
  return [
    activity?.tozin_id ?? activity?.id,
    activity?.id,
    activity?.vehicle_id ?? activity?.Car?.pk,
    activity?.vehicle_plate ?? activity?.Car?.license_plate,
    activity?.vehicle_driver ??
      activity?.Car?.driver?.name ??
      activity?.Car?.driver,
    activity?.weighing_type_id ?? activity?.Action?.pk,
    activity?.weighing_type_name ?? activity?.Action?.name,
    activity?.work_type_id,
    activity?.Empty,
    activity?.Full,
    activity?.Empty_baskol_date,
    activity?.Full_baskol_date,
    activity?.Last_empty_baskol_date,
    activity?.address,
    activity?.Field_Data,
    createdAt,
  ]
    .map(csvEscape)
    .join(",");
}

async function appendToDailyCsv(payloads: unknown[]): Promise<void> {
  if (payloads.length === 0) return;
  const createdAt = new Date().toISOString();
  const rows = payloads.map((p) => toCsvRow(p, createdAt));
  await appendCsvRows(dailyCsvPath("activity"), CSV_COLUMNS, rows);
}

function normalizeItem(raw: any): ActivityQueueItem | null {
  if (!raw || typeof raw !== "object") return null;
  const payload = raw.payload ?? raw;
  const tozinId = Number(
    raw.tozin_id ?? payload?.tozin_id ?? payload?.id ?? NaN,
  );
  if (!Number.isFinite(tozinId)) return null;

  return {
    id: String(raw.id ?? generateId()),
    tozin_id: tozinId,
    payload,
    status: raw.status === "sent" ? "sent" : raw.status === "failed" ? "failed" : "pending",
    attempts: Number(raw.attempts ?? 0),
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    lastError: raw.lastError,
  };
}

export async function getActivityQueue(): Promise<ActivityQueueItem[]> {
  await migrateLegacyQueue(LEGACY_ACTIVITY_QUEUE_FILE, ACTIVITY_QUEUE_FILE);
  const raw = await readJson<any[]>(ACTIVITY_QUEUE_FILE, []);
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeItem).filter((i): i is ActivityQueueItem => !!i);
}

async function writeQueue(items: ActivityQueueItem[]): Promise<void> {
  await writeJson(ACTIVITY_QUEUE_FILE, items);
}

/**
 * Persist activities on disk. The queue and the CSV log both live in
 * `.queue/logs`, so data survives a browser restart and is available offline.
 */
export async function enqueue(payload: unknown): Promise<{
  added: number;
  updated: number;
  total: number;
}> {
  return withQueueLock(async () => {
    const payloads = Array.isArray(payload) ? payload : [payload];
    const items = await getActivityQueue();

    const byTozinId = new Map<number, ActivityQueueItem>();
    for (const item of items) byTozinId.set(Number(item.tozin_id), item);

    const added: ActivityQueueItem[] = [];
    const changed: ActivityQueueItem[] = [];

    for (const p of payloads) {
      if (!p || typeof p !== "object") continue;
      const tozinId = Number((p as any).tozin_id ?? (p as any).id);
      if (!Number.isFinite(tozinId)) continue;

      const existing = byTozinId.get(tozinId);
      if (existing) {
        // The operator updated an activity that is still queued (for example
        // adding the full weight while offline). Keep the newest payload and
        // make sure it is retried.
        if (JSON.stringify(existing.payload) !== JSON.stringify(p)) {
          existing.payload = p;
          existing.status = "pending";
          existing.updatedAt = new Date().toISOString();
          changed.push(existing);
        }
        continue;
      }

      const now = new Date().toISOString();
      const item: ActivityQueueItem = {
        id: generateId(),
        tozin_id: tozinId,
        payload: p,
        status: "pending",
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };
      byTozinId.set(tozinId, item);
      added.push(item);
    }

    if (added.length > 0) {
      items.push(...added);
    }

    if (added.length > 0 || changed.length > 0) {
      await writeQueue(items);
      await appendToDailyCsv([...added, ...changed].map((i) => i.payload));
    }

    return {
      added: added.length,
      updated: changed.length,
      total: items.length,
    };
  });
}

async function remapVehicle(payload: any): Promise<any> {
  const raw = Number(payload?.vehicle_id ?? payload?.Car?.pk);
  if (!Number.isFinite(raw) || raw >= 0) return payload;

  let realId = await resolveId(raw);
  if (!realId) {
    const cache = await getOfflineCache();
    const plate = payload?.Car?.license_plate ?? payload?.vehicle_plate;
    const match = cache.Car.find(
      (c: any) => c?.license_plate && c.license_plate === plate,
    );
    if (match) realId = Number(match.pk);
  }

  if (!realId) return payload;

  return {
    ...payload,
    vehicle_id: realId,
    Car: payload?.Car ? { ...payload.Car, pk: realId } : payload?.Car,
  };
}

function getVehicleId(payload: any): number {
  return Number(payload?.vehicle_id ?? payload?.Car?.pk);
}

/**
 * Try to send every pending activity to Django. Network failures leave the
 * item in the queue (pending) so it is retried on the next connection.
 */
export async function flushQueue(
  authorization?: string | null,
): Promise<FlushResult> {
  return withQueueLock(async () => {
    const items = await getActivityQueue();

    let sent = 0;
    let failed = 0;
    let online = false;
    const sentIds: number[] = [];
    const combinedWeighing: any[] = [];
    const remaining: ActivityQueueItem[] = [];
    let networkDown = false;

    await markAttempt();

    for (const item of items) {
      if (item.status === "sent") continue;

      if (networkDown) {
        remaining.push(item);
        continue;
      }

      const payload = await remapVehicle(item.payload);
      item.payload = payload;

      const vehicleId = getVehicleId(payload);
      if (Number.isFinite(vehicleId) && vehicleId < 0) {
        // The vehicle was created offline and has not reached the server yet.
        // Keep the activity queued instead of sending an invalid id.
        item.status = "pending";
        item.lastError = "در انتظار ارسال خودروی مرتبط";
        item.updatedAt = new Date().toISOString();
        remaining.push(item);
        continue;
      }

      try {
        const res = await backendRequest({
          url: "activity/",
          method: "POST",
          headers: authHeaders(authorization),
          data: [payload],
        });

        item.attempts += 1;
        item.updatedAt = new Date().toISOString();

        if (res.status >= 200 && res.status < 300) {
          online = true;
          item.status = "sent";
          sent += 1;
          sentIds.push(item.tozin_id);
          if (Array.isArray(res.data?.Weighing)) {
            combinedWeighing.push(...res.data.Weighing);
          } else if (res.data) {
            combinedWeighing.push(res.data);
          }
        } else if (
          res.status === 0 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 429 ||
          res.status >= 500
        ) {
          // Transient/auth/server error: keep it for the next attempt.
          item.status = "pending";
          item.lastError = `status ${res.status}`;
          remaining.push(item);
        } else {
          // Validation error (4xx): retrying will not help, keep it visible.
          online = true;
          item.status = "failed";
          item.lastError = `status ${res.status}: ${JSON.stringify(res.data)}`;
          failed += 1;
          remaining.push(item);
        }
      } catch (err: any) {
        // Network error: stay offline, keep the item pending.
        networkDown = true;
        item.status = "pending";
        item.lastError = err?.message ?? String(err);
        item.updatedAt = new Date().toISOString();
        remaining.push(item);
      }
    }

    await writeQueue(remaining);

    if (online) await markConnected();
    const state = await getSyncState();

    return {
      sent,
      failed,
      pending: remaining.filter((i) => i.status === "pending").length,
      sentIds,
      online,
      response: combinedWeighing.length
        ? { Weighing: combinedWeighing }
        : undefined,
      lastConnectedAt: state.lastConnectedAt,
    };
  });
}

export async function countPendingActivities(): Promise<number> {
  const items = await getActivityQueue();
  return items.filter((i) => i.status !== "sent").length;
}

export async function getPendingActivityIds(): Promise<number[]> {
  const items = await getActivityQueue();
  return items.filter((i) => i.status !== "sent").map((i) => i.tozin_id);
}
