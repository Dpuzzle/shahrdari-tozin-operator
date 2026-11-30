import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

export interface SystemStatusPatch {
  isSystemOnline?: boolean;
  lastConnectedAt?: string | null;
  lastSyncedAt?: string | null;
  lastCheckedAt?: string | null;
  pendingActivity?: number;
  pendingCar?: number;
  isSyncing?: boolean;
}

interface SystemState {
  isSystemOnline: boolean;
  lastConnectedAt: string | null;
  lastSyncedAt: string | null;
  lastCheckedAt: string | null;
  pendingActivity: number;
  pendingCar: number;
  isSyncing: boolean;
}

const initialState: SystemState = {
  isSystemOnline: false,
  lastConnectedAt: null,
  lastSyncedAt: null,
  lastCheckedAt: null,
  pendingActivity: 0,
  pendingCar: 0,
  isSyncing: false,
};

const system = createSlice({
  name: "system",
  initialState,
  reducers: {
    setSystemOnline: (state, action: PayloadAction<boolean>) => ({
      ...state,
      isSystemOnline: action.payload,
      lastCheckedAt: new Date().toISOString(),
    }),
    setSystemStatus: (state, action: PayloadAction<SystemStatusPatch>) => ({
      ...state,
      ...action.payload,
      lastCheckedAt: new Date().toISOString(),
    }),
    setSyncing: (state, action: PayloadAction<boolean>) => ({
      ...state,
      isSyncing: action.payload,
    }),
  },
});

export default system.reducer;
export const { setSystemOnline, setSystemStatus, setSyncing } = system.actions;
