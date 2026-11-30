import { ID_MAP_FILE, readJson, writeJson } from "./paths";

type IdMap = Record<string, number>;

async function getIdMap(): Promise<IdMap> {
  return readJson<IdMap>(ID_MAP_FILE, {});
}

/**
 * Remember the real Django id for a locally created (temporary, negative) id.
 * This lets activities created offline reference the vehicle that was also
 * created offline.
 */
export async function setIdMapping(
  localId: string | number,
  realId: number,
): Promise<void> {
  if (!Number.isFinite(Number(realId))) return;
  const map = await getIdMap();
  map[String(localId)] = Number(realId);
  await writeJson(ID_MAP_FILE, map);
}

export async function resolveId(
  localId: string | number,
): Promise<number | null> {
  const map = await getIdMap();
  const value = map[String(localId)];
  return typeof value === "number" ? value : null;
}

export async function resolveIdMap(): Promise<IdMap> {
  return getIdMap();
}
