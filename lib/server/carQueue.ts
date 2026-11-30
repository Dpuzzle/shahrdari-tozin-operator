import {
  CAR_QUEUE_FILE,
  LEGACY_CAR_QUEUE_FILE,
  appendCsvRows,
  csvEscape,
  dailyCsvPath,
  migrateLegacyQueue,
  readJson,
  withQueueLock,
  writeJson,
} from "./paths";
import { authHeaders, backendRequest } from "./backend";
import { setIdMapping } from "./idMap";
import { getSyncState, markAttempt, markConnected } from "./syncState";

const CSV_COLUMNS = [
  "id",
  "license_plate",
  "driver_name",
  "vehicle_type_name",
  "company_name",
  "created_at",
];

export interface CarQueueItem {
  id: string;
  payload: any;
  status: "pending" | "sent" | "failed";
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
}

export interface CarFlushResult {
  sent: number;
  failed: number;
  pending: number;
  sentIds: string[];
  cars: any[];
  createdCars: { id: string; car: any }[];
  online: boolean;
  lastConnectedAt: string | null;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function toCsvRow(request: any, createdAt: string): string {
  const payload = request?.payload ?? request;
  return [
    request?.id,
    payload?.license_plate,
    payload?.driver_name,
    payload?.vehicle_type_name,
    payload?.company_name,
    request?.createdAt ?? createdAt,
  ]
    .map(csvEscape)
    .join(",");
}

async function appendToDailyCsv(requests: any[]): Promise<void> {
  if (requests.length === 0) return;
  const createdAt = new Date().toISOString();
  const rows = requests.map((r) => toCsvRow(r, createdAt));
  await appendCsvRows(dailyCsvPath("car_requests"), CSV_COLUMNS, rows);
}

function normalizeItem(raw: any): CarQueueItem | null {
  if (!raw || typeof raw !== "object") return null;

  const isRequestItem =
    raw.payload !== undefined &&
    (raw.id !== undefined || raw.createdAt !== undefined);
  const payload = isRequestItem ? raw.payload : raw;
  if (!payload || typeof payload !== "object") return null;

  return {
    id: String(raw.id ?? generateId()),
    payload,
    status:
      raw.status === "sent"
        ? "sent"
        : raw.status === "failed"
          ? "failed"
          : "pending",
    attempts: Number(raw.attempts ?? 0),
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
    lastError: raw.lastError,
  };
}

export async function getCarQueue(): Promise<CarQueueItem[]> {
  await migrateLegacyQueue(LEGACY_CAR_QUEUE_FILE, CAR_QUEUE_FILE);
  const raw = await readJson<any[]>(CAR_QUEUE_FILE, []);
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeItem).filter((i): i is CarQueueItem => !!i);
}

async function writeQueue(items: CarQueueItem[]): Promise<void> {
  await writeJson(CAR_QUEUE_FILE, items);
}

export async function enqueue(payload: unknown): Promise<{
  added: number;
  total: number;
}> {
  return withQueueLock(async () => {
    const requests = Array.isArray(payload) ? payload : [payload];
    const items = await getCarQueue();

    const existingIds = new Set(items.map((i) => i.id));
    const existingPayloads = new Set(
      items.map((i) => JSON.stringify(i.payload)),
    );
    const added: CarQueueItem[] = [];

    for (const raw of requests) {
      const normalized = normalizeItem(raw);
      if (!normalized) continue;

      const payloadKey = JSON.stringify(normalized.payload);
      if (existingIds.has(normalized.id) || existingPayloads.has(payloadKey)) {
        continue;
      }

      existingIds.add(normalized.id);
      existingPayloads.add(payloadKey);
      added.push(normalized);
    }

    if (added.length > 0) {
      items.push(...added);
      await writeQueue(items);
      await appendToDailyCsv(added);
    }

    return { added: added.length, total: items.length };
  });
}

export async function flushQueue(
  authorization?: string | null,
): Promise<CarFlushResult> {
  return withQueueLock(async () => {
    const items = await getCarQueue();

    let sent = 0;
    let failed = 0;
    let online = false;
    const sentIds: string[] = [];
    const cars: any[] = [];
    const createdCars: { id: string; car: any }[] = [];
    const remaining: CarQueueItem[] = [];
    let networkDown = false;

    await markAttempt();

    for (const item of items) {
      if (item.status === "sent") continue;

      if (networkDown) {
        remaining.push(item);
        continue;
      }

      try {
        const res = await backendRequest({
          url: "car/create/",
          method: "POST",
          headers: authHeaders(authorization),
          data: item.payload,
        });

        item.attempts += 1;
        item.updatedAt = new Date().toISOString();

        if (res.status >= 200 && res.status < 300) {
          online = true;
          item.status = "sent";
          sent += 1;
          sentIds.push(item.id);

          const createdCar = res.data?.car;
          if (createdCar?.pk) {
            cars.push(createdCar);
            createdCars.push({ id: item.id, car: createdCar });
            await setIdMapping(item.id, Number(createdCar.pk));
            if (item.payload?.license_plate) {
              // Also map the temporary negative id that the client used.
              const tempId = Number(item.id);
              if (Number.isFinite(tempId) && tempId < 0) {
                await setIdMapping(tempId, Number(createdCar.pk));
              }
            }
          }
        } else if (
          res.status === 0 ||
          res.status === 401 ||
          res.status === 403 ||
          res.status === 429 ||
          res.status >= 500
        ) {
          item.status = "pending";
          item.lastError = `status ${res.status}`;
          remaining.push(item);
        } else {
          online = true;
          item.status = "failed";
          item.lastError = `status ${res.status}: ${JSON.stringify(res.data)}`;
          failed += 1;
          remaining.push(item);
        }
      } catch (err: any) {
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
      cars,
      createdCars,
      online,
      lastConnectedAt: state.lastConnectedAt,
    };
  });
}

export async function countPendingCars(): Promise<number> {
  const items = await getCarQueue();
  return items.filter((i) => i.status !== "sent").length;
}
