import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { Car_set, Car_add, Car_update, CarType } from "@/store/slices/Car";
import { useEffect } from "react";
import toast from "react-hot-toast";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import {
  requestQueue_add,
  requestQueue_remove,
  requestQueue_updateStatus,
} from "@/store/slices/requestQueue";
import { apiFetcher } from "@/lib/axios";
import { setSystemStatus } from "@/store/slices/system";

export default function usePlaque() {
  const cars = useAppSelector((state) => state.Car.data);
  const selectedCar = useAppSelector((state) => state.temp.selectedCar);
  const pendingRequests = useAppSelector((state) => state.requestQueue.items);
  const dispatch = useAppDispatch();
  const { isOnline } = useNetworkStatus();

  useEffect(() => {
    fetchCarData();
  }, []);

  const fetchCarData = async () => {
    // Read the offline cache first. `useSync` refreshes it from Django.
    try {
      const cached = await apiFetcher.get("/api/sync", {
        params: { mode: "cache" },
      });
      const cachedCars: CarType[] = cached.data?.data?.Car ?? [];
      if (Array.isArray(cachedCars) && cachedCars.length > 0) {
        dispatch(Car_set(cachedCars));
        return;
      }
    } catch {
      // ignore
    }

    if (!isOnline) return;

    try {
      const response = await apiFetcher.get("/api/sync");
      const serverCars: CarType[] = response.data?.data?.Car ?? [];
      if (Array.isArray(serverCars)) {
        dispatch(Car_set(serverCars));
      }
    } catch {
      // stay with whatever is already in the store
    }
  };

  const createCar = async (data: {
    license_plate: string;
    driver_name: string;
    vehicle_type_name: string;
    company_name?: string;
    phone_number?: number;
  }): Promise<CarType | null> => {
    const tempId = -Date.now();
    const tempCar: CarType = {
      pk: tempId,
      driver: {
        id: 0,
        name: data.driver_name,
        phone_number: String(data.phone_number ?? ""),
      },
      license_plate: data.license_plate,
      license_plate_code: 0,
      type__name: data.vehicle_type_name,
      last_empty_weight: 0,
      contractor__name: data.company_name || "بدون پیمانکار",
      mabda: [],
      from_operator: true,
    };

    // Always keep the new vehicle locally first so it is never lost.
    dispatch(Car_add(tempCar));

    const requestId = `${tempId}`;
    const request = {
      id: requestId,
      car: tempCar,
      payload: data,
      createdAt: new Date().toISOString(),
      status: "pending" as const,
    };
    dispatch(requestQueue_add(request));

    try {
      // The API stores the request in `.queue/logs` and then tries to send it.
      const response = await apiFetcher.post("/api/car-requests", request);
      const body = response.data ?? {};
      const sentIds: string[] = Array.isArray(body.sentIds) ? body.sentIds : [];
      const wasSent = sentIds.includes(requestId);

      dispatch(
        setSystemStatus({
          isSystemOnline: body.online === true,
          lastConnectedAt: body.lastConnectedAt ?? undefined,
          pendingCar: body.pending ?? 0,
        }),
      );

      if (wasSent) {
        dispatch(requestQueue_remove(requestId));
        const created = body.createdCars?.find(
          (item: any) => item.id === requestId,
        )?.car;

        if (created) {
          dispatch(Car_update({ data: created as CarType, id: tempId }));
          toast.success("خودرو با موفقیت ثبت شد");
          return created as CarType;
        }
      } else {
        toast(
          "خودرو به صورت آفلاین ذخیره شد و با برقراری ارتباط ارسال می‌شود",
        );
      }
    } catch (error) {
      console.error("Error queueing car:", error);
      toast(
        "خودرو به صورت آفلاین ذخیره شد و با برقراری ارتباط ارسال می‌شود",
      );
    }

    return tempCar;
  };

  const flushPendingCars = async (): Promise<boolean> => {
    const pending = pendingRequests.filter((r) => r.status !== "sent");
    if (pending.length === 0) return false;

    try {
      const response = await apiFetcher.post("/api/car-requests", pending);
      const body = response.data ?? {};
      const sentIds = new Set<string>(
        Array.isArray(body.sentIds) ? body.sentIds : [],
      );

      for (const item of pending) {
        if (sentIds.has(item.id)) {
          dispatch(requestQueue_remove(item.id));
        } else {
          dispatch(
            requestQueue_updateStatus({
              id: item.id,
              status: "pending",
              lastError: "در انتظار برقراری ارتباط",
            }),
          );
        }
      }

      for (const created of body.createdCars ?? []) {
        const localId = Number(created.id);
        if (Number.isFinite(localId) && localId < 0) {
          dispatch(Car_update({ data: created.car as CarType, id: localId }));
        }
      }

      dispatch(
        setSystemStatus({
          isSystemOnline: body.online === true,
          lastConnectedAt: body.lastConnectedAt ?? undefined,
          pendingCar: body.pending ?? 0,
        }),
      );

      if (sentIds.size > 0) {
        toast.success(`${sentIds.size} خودرو با موفقیت ارسال شد`);
        await fetchCarData();
        return true;
      }

      return false;
    } catch (error: any) {
      for (const item of pending) {
        dispatch(
          requestQueue_updateStatus({
            id: item.id,
            status: "pending",
            lastError: error?.message ?? "Network error",
          }),
        );
      }
      return false;
    }
  };

  return {
    cars,
    selectedCar,
    createCar,
    fetchCarData,
    flushPendingCars,
    pendingRequests,
  };
}
