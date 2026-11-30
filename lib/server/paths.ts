import { promises as fs } from "fs";
import path from "path";

export const QUEUE_DIR = path.join(process.cwd(), ".queue");
export const LOGS_DIR = path.join(QUEUE_DIR, "logs");

export const ACTIVITY_QUEUE_FILE = path.join(LOGS_DIR, "activity_queue.json");
export const CAR_QUEUE_FILE = path.join(LOGS_DIR, "car_requests_queue.json");
export const OFFLINE_CACHE_FILE = path.join(LOGS_DIR, "offline_data.json");
export const SYNC_STATE_FILE = path.join(LOGS_DIR, "sync_state.json");
export const ID_MAP_FILE = path.join(LOGS_DIR, "id_map.json");

// Older versions stored the queue next to the logs folder. Keep reading them so
// pending data is not lost after an upgrade.
export const LEGACY_ACTIVITY_QUEUE_FILE = path.join(
  QUEUE_DIR,
  "activity_queue.json",
);
export const LEGACY_CAR_QUEUE_FILE = path.join(
  QUEUE_DIR,
  "car_requests_queue.json",
);

export async function ensureLogsDir(): Promise<void> {
  await fs.mkdir(LOGS_DIR, { recursive: true });
}

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function writeJson(file: string, data: unknown): Promise<void> {
  await ensureLogsDir();
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf-8");
  await fs.rename(tmp, file);
}

/**
 * Move a legacy queue file into `.queue/logs` the first time it is read.
 */
export async function migrateLegacyQueue(
  legacyFile: string,
  targetFile: string,
): Promise<void> {
  try {
    await fs.access(targetFile);
    return;
  } catch {
    // target does not exist yet
  }

  try {
    const raw = await fs.readFile(legacyFile, "utf-8");
    await ensureLogsDir();
    await fs.writeFile(targetFile, raw, "utf-8");
  } catch {
    // nothing to migrate
  }
}

export function dailyCsvPath(prefix: string, date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return path.join(LOGS_DIR, `${prefix}_${y}-${m}-${d}.csv`);
}

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = typeof value === "object" ? JSON.stringify(value) : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

export async function appendCsvRows(
  file: string,
  columns: string[],
  rows: string[],
): Promise<void> {
  if (rows.length === 0) return;
  await ensureLogsDir();

  const body = `${rows.join("\n")}\n`;

  try {
    await fs.access(file);
    await fs.appendFile(file, body, "utf-8");
    return;
  } catch {
    // file does not exist yet
  }

  const header = columns.map(csvEscape).join(",");
  await fs.writeFile(file, `${header}\n${body}`, "utf-8");
}

/**
 * Serialize read-modify-write operations on the queue files. Next.js may run
 * several requests concurrently; without this, two enqueues could overwrite
 * each other and lose offline data.
 */
let queueLock: Promise<unknown> = Promise.resolve();

export function withQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queueLock.then(fn, fn);
  queueLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
