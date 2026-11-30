import { useConfirm } from "@/hooks/common/useConfirm";
import { Action_set, type ActionType } from "@/store/slices/Action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { apiFetcher } from "@/lib/axios";
import { useEffect } from "react";
import { useNetworkStatus } from "./common/useNetworkStatus";

export function useAction() {
  const { openConfirmModal } = useConfirm();
  const { isOnline } = useNetworkStatus();
  const Action_list = useAppSelector((store) => store.Action).data;

  const dispatch = useAppDispatch();

  const get_Action_list_list_712daa = async (confirm: boolean = false) => {
    if (confirm) {
      const isConfirmed = await openConfirmModal();
      if (!isConfirmed) {
        return false;
      }
    }

    // 1. read the offline cache first (works without any connection)
    try {
      const cached = await apiFetcher.get("/api/sync", {
        params: { mode: "cache" },
      });
      const actions: ActionType[] = cached.data?.data?.Action ?? [];
      if (Array.isArray(actions) && actions.length > 0) {
        dispatch(Action_set(actions));
        return true;
      }
    } catch {
      // ignore and try a full sync below
    }

    // 2. no cache yet: try to pull from Django
    if (!isOnline) return false;

    try {
      const response = await apiFetcher.get("/api/sync");
      const actions: ActionType[] = response.data?.data?.Action ?? [];
      if (Array.isArray(actions) && actions.length > 0) {
        dispatch(Action_set(actions));
        return true;
      }
      return false;
    } catch (error) {
      console.error("Error fetching action data:", error);
      return false;
    }
  };

  useEffect(() => {
    get_Action_list_list_712daa();
  }, [isOnline]);

  return { Action_list, get_Action_list_list_712daa };
}
