import type { ActivityType } from "@/store/slices/Activity";
import type { CarType } from "@/store/slices/Car";

/**
 * Merge activities returned by Django with activities that only exist locally
 * (not sent yet). Local unsent rows win so the operator keeps seeing edits.
 */
export function mergeActivities(
  serverActivities: ActivityType[],
  localActivities: ActivityType[],
  cars: CarType[] = [],
): ActivityType[] {
  const carByPlate = new Map<string, CarType>();
  for (const car of cars) {
    if (car?.license_plate) carByPlate.set(car.license_plate, car);
  }

  const reconcileCar = (activity: ActivityType): ActivityType => {
    const car = activity?.Car;
    if (car && typeof car.pk === "number" && car.pk < 0) {
      const real = carByPlate.get(car.license_plate);
      if (real) return { ...activity, Car: real };
    }
    return activity;
  };

  const merged = new Map<number, ActivityType>();

  for (const activity of serverActivities || []) {
    const id = Number(activity?.tozin_id);
    if (!Number.isFinite(id)) continue;
    merged.set(id, { ...activity, server_accepted: true });
  }

  for (const activity of localActivities || []) {
    const id = Number(activity?.tozin_id);
    if (!Number.isFinite(id)) continue;

    const reconciled = reconcileCar(activity);
    const existing = merged.get(id);

    if (!reconciled.server_accepted || !existing) {
      merged.set(id, reconciled);
    }
  }

  return Array.from(merged.values()).sort(
    (a, b) => Number(b.tozin_id ?? 0) - Number(a.tozin_id ?? 0),
  );
}
