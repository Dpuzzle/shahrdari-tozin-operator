import { useConfirm } from "@/hooks/common/useConfirm";
import {
  Activity_set,
  Activity_set_base,
  Activity_update,
  type ActivityType,
} from "@/store/slices/Activity";
import { type CarType } from "@/store/slices/Car";
import { type ActionType } from "@/store/slices/Action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { store } from "@/store/store";
import { apiFetcher } from "@/lib/axios";
import { mergeActivities } from "@/lib/activity";
import { setSystemStatus } from "@/store/slices/system";
import { useEffect } from "react";
import toast from "react-hot-toast";

interface CsvActivityRow {
  tozin_id?: string;
  id?: string;
  vehicle_id?: string;
  vehicle_plate?: string;
  vehicle_driver?: string;
  weighing_type_id?: string;
  weighing_type_name?: string;
  work_type_id?: string;
  Empty?: string;
  Full?: string;
  Empty_baskol_date?: string;
  Full_baskol_date?: string;
  Last_empty_baskol_date?: string;
  address?: string;
  Field_Data?: string;
  created_at?: string;
  sent_at?: string;
}

function mapCsvRowToActivity(row: CsvActivityRow): ActivityType {
  const vehicleId = Number(row.vehicle_id) || 0;
  const weighingTypeId = Number(row.weighing_type_id) || 0;
  const workTypeId = Number(row.work_type_id) || 0;
  const empty = row.Empty ? Number(row.Empty) : null;
  const full = row.Full ? Number(row.Full) : null;

  const car: CarType = {
    pk: vehicleId,
    driver: { id: 0, name: row.vehicle_driver ?? "", phone_number: "" },
    license_plate: row.vehicle_plate ?? "",
    license_plate_code: 0,
    type__name: "",
    last_empty_weight: 0,
    contractor__name: "",
    mabda: [],
  };

  const action: ActionType = {
    pk: weighingTypeId,
    name: row.weighing_type_name ?? "",
    type: "empty",
    exports: [],
    uploads: [],
    works: [],
    Field: [],
  };

  return {
    tozin_id: Number(row.tozin_id) || 0,
    Empty: empty,
    Full: full,
    Empty_baskol_date: row.Empty_baskol_date || undefined,
    Full_baskol_date: row.Full_baskol_date || undefined,
    Last_empty_baskol_date: row.Last_empty_baskol_date || undefined,
    Car: car,
    Action: action,
    work_type_id: workTypeId,
    work_type: { id: workTypeId, name: "" },
    address: row.address ?? "",
    server_accepted: true,
  };
}

export function useActivity(mode: undefined | "silent" | "normal" = "normal") {
  const { openConfirmModal } = useConfirm();
  const Activity_data = useAppSelector((store) => store.Activity).data;
  const dispatch = useAppDispatch();

  const get_activity_list = async (confirm: boolean = false) => {
    // check for confirm when this function is opened
    if (confirm) {
      const isConfirmed = await openConfirmModal();
      if (!isConfirmed) {
        return false;
      }
    }

    try {
      // 1. cached data pulled from Django (refreshed by useSync when online)
      const syncResponse = await apiFetcher.get("/api/sync", {
        params: { mode: "cache" },
      });
      const body = syncResponse.data ?? {};
      const serverActivities: ActivityType[] = Array.isArray(
        body?.data?.Activity,
      )
        ? body.data.Activity
        : [];
      const cars: CarType[] = Array.isArray(body?.data?.Car)
        ? body.data.Car
        : [];
      const pendingIds = new Set<number>(
        Array.isArray(body?.pending?.activityIds)
          ? body.pending.activityIds.map(Number)
          : [],
      );

      // 2. local CSV log (works even when the cache is empty)
      let csvActivities: ActivityType[] = [];
      try {
        const csvResponse = await apiFetcher.get("/api/activity/logs");
        const rows: CsvActivityRow[] = csvResponse.data?.data ?? [];
        csvActivities = rows.map((row) => {
          const activity = mapCsvRowToActivity(row);
          const id = Number(activity.tozin_id);
          return {
            ...activity,
            server_accepted: !pendingIds.has(id),
          };
        });
      } catch {
        csvActivities = [];
      }

      const localUnsent = Activity_data.filter((a) => !a.server_accepted);
      const acceptedCsv = csvActivities.filter((a) => a.server_accepted);
      const pendingCsv = csvActivities.filter((a) => !a.server_accepted);

      const merged = mergeActivities(
        [...serverActivities, ...acceptedCsv],
        [...localUnsent, ...pendingCsv],
        cars,
      );

      dispatch(Activity_set(merged));
      dispatch(
        setSystemStatus({
          pendingActivity: body?.pending?.activity ?? pendingIds.size,
          pendingCar: body?.pending?.car ?? 0,
        }),
      );

      return true;
    } catch (error) {
      console.error("Error in activity data handling:", error);
      toast.error("خطا در دریافت اطلاعات");
      return false;
    }
  };

  const setActivity = async (data: ActivityType) => {
    dispatch(Activity_update({ data, pk: data.tozin_id }));
  };

  const sendActivityData = async () => {
    const current = store.getState().Activity.data;
    const unsentActivities = current.filter((a) => !a.server_accepted);

    if (unsentActivities.length === 0) return;

    const data = unsentActivities.map((a) => ({
      ...a,
      id: a.tozin_id,
      address: a.address,
      vehicle_id: a.Car?.pk,
      weighing_type_id: a.Action?.pk,
    }));

    try {
      const response = await apiFetcher.post("/api/activity", data);
      const body = response.data ?? {};
      const sentIds = new Set<number>(
        Array.isArray(body.sentIds) ? body.sentIds.map(Number) : [],
      );

      if (sentIds.size > 0) {
        const latest = store.getState().Activity.data;
        dispatch(
          Activity_set(
            latest.map((a) =>
              typeof a.tozin_id === "number" && sentIds.has(a.tozin_id)
                ? { ...a, server_accepted: true }
                : a,
            ),
          ),
        );

        // Keep the local counter in sync immediately so the next weighing
        // gets a number higher than everything already sent.
        const currentBase = store.getState().Activity.last_tozin_id || 0;
        dispatch(
          Activity_set_base(
            Math.max(currentBase, ...Array.from(sentIds)),
          ),
        );
      }

      dispatch(
        setSystemStatus({
          isSystemOnline: body.online === true,
          lastConnectedAt: body.lastConnectedAt ?? undefined,
          pendingActivity: body.pending ?? 0,
        }),
      );

      if (body.online === true && sentIds.size > 0) {
        toast.success("اطلاعات با موفقیت به سرور ارسال شد");
      } else {
        toast("اطلاعات به صورت آفلاین ذخیره شد و در اولین فرصت ارسال می‌شود");
      }
    } catch (error) {
      console.error("Error sending activity data:", error);
      toast("اطلاعات به صورت آفلاین ذخیره شد و در اولین فرصت ارسال می‌شود");
    }
  };

  useEffect(() => {
    // Fetch data when hook is initialized
    if (mode !== "silent") {
      get_activity_list();
    }
  }, []);

  return {
    Activity_data,
    get_activity_list,
    setActivity,
    sendActivityData,
  };
}
