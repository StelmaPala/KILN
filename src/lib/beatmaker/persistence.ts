import type { BeatProject, BeatAsset } from './types.ts';
import { sanitizeBeatProject, beatAssetInfoSchema } from './project.ts';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Beatmaker storage is unavailable in this browser.')); return; }
    const request = indexedDB.open('kiln-beatmaker', 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open Beatmaker storage.'));
    request.onblocked = () => { blocked = true; reject(new Error('Close other Beatmaker tabs and retry the storage upgrade.')); };
    request.onsuccess = () => { if (blocked) request.result.close(); else { request.result.onversionchange = () => request.result.close(); resolve(request.result); } };
  });
}
async function transaction<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction, result: (value: T) => void, abort: (error: Error) => void) => void): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let value: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('Beatmaker storage transaction was aborted; changes were not saved.'));
      tx.onerror = () => { failure ??= tx.error; };
      try { run(tx, result => { value = result; }, error => { failure = error; tx.abort(); }); }
      catch (error) { failure = error; tx.abort(); }
    });
  } finally { db.close(); }
}
export async function listBeatProjects(): Promise<{ id: string; name: string; updatedAt: number }[]> {
  const rows = await transaction<unknown[]>(['projects'], 'readonly', (tx, done) => { const request = tx.objectStore('projects').getAll(); request.onsuccess = () => done(request.result); });
  return rows.map(row => { const p = sanitizeBeatProject(row); return { id: p.id, name: p.name, updatedAt: p.updatedAt }; }).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function loadBeatProject(id: string): Promise<BeatProject | undefined> {
  const row = await transaction<unknown>(['projects'], 'readonly', (tx, done) => { const request = tx.objectStore('projects').get(id); request.onsuccess = () => done(request.result); });
  return row === undefined ? undefined : sanitizeBeatProject(row);
}
function validateAsset(asset: BeatAsset): BeatAsset {
  const result = beatAssetInfoSchema.safeParse(asset);
  if (!result.success || !(asset.blob instanceof Blob)) throw new Error(`Cannot save audio asset ${asset?.id ?? '(unknown)'}: valid metadata and a Blob are required.`);
  return structuredClone(asset);
}
export async function saveBeatProject(project: BeatProject, assets: BeatAsset[] = []): Promise<void> {
  const validated = sanitizeBeatProject(project);
  const validatedAssets = assets.map(validateAsset);
  if (new Set(validatedAssets.map(a => a.id)).size !== validatedAssets.length) throw new Error('Duplicate audio asset IDs in save request.');
  for (const asset of validatedAssets) if (!Object.hasOwn(validated.assets, asset.id)) throw new Error(`Audio asset ${asset.id} is not registered in this project.`);
  return transaction<void>(['projects', 'assets'], 'readwrite', (tx, done, abort) => {
    const store = tx.objectStore('assets');
    for (const asset of validatedAssets) store.put(asset);
    for (const id of Object.keys(validated.assets)) {
      const request = store.get(id);
      request.onsuccess = () => { if (!request.result) abort(new Error(`Cannot save: audio asset ${id} is missing. Import the audio again before saving.`)); };
    }
    tx.objectStore('projects').put(validated);
    done(undefined);
  });
}
/** Assets are shared and deliberately retained when deleting a project. */
export async function deleteBeatProject(id: string): Promise<void> {
  return transaction<void>(['projects'], 'readwrite', (tx, done) => { tx.objectStore('projects').delete(id); done(undefined); });
}
export async function loadBeatAsset(id: string): Promise<BeatAsset | undefined> {
  const row = await transaction<BeatAsset | undefined>(['assets'], 'readonly', (tx, done) => { const request = tx.objectStore('assets').get(id); request.onsuccess = () => done(request.result); });
  return row === undefined ? undefined : validateAsset(row);
}
