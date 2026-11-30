import { SYNC_STATE_FILE, readJson, writeJson } from "./paths";

export interface SyncState {
  /** Last time a request successfully reached the Django server. */
  lastConnectedAt: string | null;
  /** Last time a full data pull completed successfully. */
  lastSyncedAt: string | null;
  /** Last time we tried to reach the server (successful or not). */
  lastAttemptAt: string | null;
}

const DEFAULT_STATE: SyncState = {
  lastConnectedAt: null,
  lastSyncedAt: null,
  lastAttemptAt: null,
};

export async function getSyncState(): Promise<SyncState> {
  const stored = await readJson<Partial<SyncState>>(SYNC_STATE_FILE, {});
  return { ...DEFAULT_STATE, ...stored };
}

export async function updateSyncState(
  patch: Partial<SyncState>,
): Promise<SyncState> {
  const current = await getSyncState();
  const next = { ...current, ...patch };
  await writeJson(SYNC_STATE_FILE, next);
  return next;
}

export async function markConnected(): Promise<SyncState> {
  const now = new Date().toISOString();
  return updateSyncState({ lastConnectedAt: now, lastAttemptAt: now });
}

export async function markAttempt(): Promise<SyncState> {
  return updateSyncState({ lastAttemptAt: new Date().toISOString() });
}

export async function markSynced(): Promise<SyncState> {
  const now = new Date().toISOString();
  return updateSyncState({
    lastConnectedAt: now,
    lastSyncedAt: now,
    lastAttemptAt: now,
  });
}
