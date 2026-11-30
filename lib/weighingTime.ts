import type { ActivityType } from "@/store/slices/Activity";

type DateLike = string | Date | null | undefined;

export function toDate(value: DateLike): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Local date-time string in the same shape the operator has always sent to
 * Django (`YYYY-MM-DDTHH:mm:ss`). Keeping it local avoids the browser
 * converting the value to UTC before it is stored.
 */
export function toLocalDateTimeString(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatTime(value: DateLike): string {
  const date = toDate(value);
  if (!date) return "-";
  return date.toLocaleTimeString("fa-IR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateTime(value: DateLike): string {
  const date = toDate(value);
  if (!date) return "-";
  return date.toLocaleString("fa-IR");
}

type WeighingTimes = Pick<
  ActivityType,
  "Empty_baskol_date" | "Full_baskol_date"
>;

/**
 * A vehicle can be weighed empty-first or full-first, so entry/exit is the
 * earlier/later of the two weighing timestamps rather than "empty/full".
 */
export function getEntryExit(activity?: WeighingTimes | null): {
  entry: Date | null;
  exit: Date | null;
} {
  const empty = toDate(activity?.Empty_baskol_date);
  const full = toDate(activity?.Full_baskol_date);

  if (empty && full) {
    return empty.getTime() <= full.getTime()
      ? { entry: empty, exit: full }
      : { entry: full, exit: empty };
  }

  if (empty) return { entry: empty, exit: null };
  if (full) return { entry: full, exit: null };
  return { entry: null, exit: null };
}

export function getStationDurationMs(
  activity?: WeighingTimes | null,
): number | null {
  const { entry, exit } = getEntryExit(activity);
  if (!entry || !exit) return null;
  return Math.max(0, exit.getTime() - entry.getTime());
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "-";

  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const fa = (value: number) => value.toLocaleString("fa-IR");

  if (hours > 0 && minutes > 0) {
    return `${fa(hours)} ساعت و ${fa(minutes)} دقیقه`;
  }
  if (hours > 0) return `${fa(hours)} ساعت`;
  if (minutes > 0) return `${fa(minutes)} دقیقه`;
  return "کمتر از یک دقیقه";
}

/**
 * The actual time the empty weight was measured. For records created before
 * `Last_empty_baskol_date` existed, the empty weighing date is the best
 * available fallback.
 */
export function getEmptyMeasurementDate(activity: ActivityType): string | null {
  return activity.Last_empty_baskol_date ?? activity.Empty_baskol_date ?? null;
}

export function findLastEmptyMeasurementDate(
  activities: ActivityType[],
  carPk?: number | null,
  excludeTozinId?: number | null,
): string | null {
  if (!carPk) return null;

  let latestValue: string | null = null;
  let latestTime = Number.NEGATIVE_INFINITY;

  for (const activity of activities) {
    if (activity.Car?.pk !== carPk) continue;
    if (
      excludeTozinId !== undefined &&
      excludeTozinId !== null &&
      activity.tozin_id === excludeTozinId
    ) {
      continue;
    }
    if (activity.Empty === null || activity.Empty === undefined) continue;

    const value = getEmptyMeasurementDate(activity);
    const date = toDate(value);
    if (!date) continue;

    if (date.getTime() > latestTime) {
      latestTime = date.getTime();
      latestValue = value;
    }
  }

  return latestValue;
}
