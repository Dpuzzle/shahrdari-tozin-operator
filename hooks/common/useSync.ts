"use client";

import { useCallback, useEffect, useRef } from "react";
import { useAppDispatch } from "@/store/hooks";
import { store } from "@/store/store";
import { apiFetcher } from "@/lib/axios";
import { Action_set } from "@/store/slices/Action";
import { Car_set } from "@/store/slices/Car";
import { Activity_set, Activity_set_base } from "@/store/slices/Activity";
import {
  setSyncing,
  setSystemOnline,
  setSystemStatus,
} from "@/store/slices/system";
import { mergeActivities } from "@/lib/activity";

interface SyncResponse {
  online: boolean | null;
  source?: string;
  lastConnectedAt?: string | null;
  lastSyncedAt?: string | null;
  pending?: {
    activity?: number;
    car?: number;
    activityIds?: number[];
  };
  data?: {
    Action?: any[];
    Car?: any[];
    Mabda?: any[];
    Activity?: any[];
    last_tozin_id?: number;
  };
}

export function useSync() {
  const dispatch = useAppDispatch();
  const syncingRef = useRef(false);

  const applyData = useCallback(
    (body: SyncResponse) => {
      const data = body?.data;
      if (!data) return;

      if (Array.isArray(data.Action) && data.Action.length > 0) {
        dispatch(Action_set(data.Action));
      }

      if (Array.isArray(data.Car) && data.Car.length > 0) {
        dispatch(Car_set(data.Car));
      }

      if (Array.isArray(data.Activity)) {
        const local = store.getState().Activity.data;
        const cars = Array.isArray(data.Car) ? data.Car : store.getState().Car.data;
        dispatch(Activity_set(mergeActivities(data.Activity, local, cars)));
      }

      if (typeof data.last_tozin_id === "number") {
        const current = store.getState().Activity.last_tozin_id || 0;
        dispatch(Activity_set_base(Math.max(current, data.last_tozin_id)));
      }
    },
    [dispatch],
  );

  const applyStatus = useCallback(
    (body: SyncResponse) => {
      dispatch(
        setSystemStatus({
          isSystemOnline: body.online === true,
          lastConnectedAt: body.lastConnectedAt ?? null,
          lastSyncedAt: body.lastSyncedAt ?? null,
          pendingActivity: body.pending?.activity ?? 0,
          pendingCar: body.pending?.car ?? 0,
        }),
      );
    },
    [dispatch],
  );

  /** Pull the full catalogue from Django (or the local cache when offline). */
  const syncAll = useCallback(async () => {
    if (syncingRef.current) return null;
    syncingRef.current = true;
    dispatch(setSyncing(true));

    try {
      const res = await apiFetcher.get<SyncResponse>("/api/sync");
      const body = res.data;
      applyData(body);
      applyStatus(body);
      return body;
    } catch (error) {
      dispatch(setSystemOnline(false));
      return null;
    } finally {
      syncingRef.current = false;
      dispatch(setSyncing(false));
    }
  }, [applyData, applyStatus, dispatch]);

  /** Cheap connectivity check, used by the periodic poll. */
  const checkStatus = useCallback(async () => {
    try {
      const res = await apiFetcher.get<SyncResponse>("/api/sync", {
        params: { mode: "status" },
      });
      applyStatus(res.data);
      return res.data;
    } catch {
      dispatch(setSystemOnline(false));
      return null;
    }
  }, [applyStatus, dispatch]);

  /** Send everything stored in `.queue/logs` to Django. */
  const flushQueues = useCallback(async () => {
    try {
      const res = await apiFetcher.post<SyncResponse>("/api/sync");
      applyStatus(res.data);
      return res.data;
    } catch {
      dispatch(setSystemOnline(false));
      return null;
    }
  }, [applyStatus, dispatch]);

  useEffect(() => {
    let mounted = true;

    (async () => {
      await flushQueues();
      if (mounted) await syncAll();
    })();

    const statusInterval = setInterval(() => {
      checkStatus();
    }, 20_000);

    const syncInterval = setInterval(() => {
      syncAll();
    }, 5 * 60_000);

    const handleOnline = () => {
      flushQueues().then(() => syncAll());
    };
    const handleOffline = () => {
      dispatch(setSystemOnline(false));
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      mounted = false;
      clearInterval(statusInterval);
      clearInterval(syncInterval);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { syncAll, checkStatus, flushQueues };
}
