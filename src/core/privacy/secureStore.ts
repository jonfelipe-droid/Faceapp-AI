/**
 * Armazenamento local cifrado (somente com consentimento explícito).
 * - AES-GCM 256 com chave NÃO EXTRAÍVEL gerada no dispositivo e guardada no IndexedDB
 *   (o valor da chave não pode ser lido por script, apenas usado para cifrar/decifrar).
 * - Nada é enviado para fora do dispositivo.
 * - wipeAll() apaga o banco inteiro, inclusive a chave (dados antigos ficam irrecuperáveis).
 */
const DB_NAME = 'faceform-secure';
const DB_VERSION = 1;
const DATA = 'data';
const KEYS = 'keys';

function idb(): IDBFactory {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB indisponível neste navegador');
  return indexedDB;
}

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = idb().open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA);
      if (!db.objectStoreNames.contains(KEYS)) db.createObjectStore(KEYS);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((res, rej) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

async function masterKey(): Promise<CryptoKey> {
  const existing = await tx<CryptoKey | undefined>(KEYS, 'readonly', (s) => s.get('master'));
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await tx(KEYS, 'readwrite', (s) => s.put(key, 'master'));
  return key;
}

export interface Sealed {
  iv: Uint8Array;
  ct: ArrayBuffer;
}

export async function seal(bytes: Uint8Array): Promise<Sealed> {
  const key = await masterKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, bytes as BufferSource);
  return { iv, ct };
}

export async function unseal(s: Sealed): Promise<Uint8Array> {
  const key = await masterKey();
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv as BufferSource }, key, s.ct));
}

export async function putSecure(id: string, value: unknown): Promise<void> {
  const sealed = await seal(new TextEncoder().encode(JSON.stringify(value)));
  await tx(DATA, 'readwrite', (s) => s.put(sealed, id));
}

export async function putSecureBytes(id: string, bytes: Uint8Array): Promise<void> {
  const sealed = await seal(bytes);
  await tx(DATA, 'readwrite', (s) => s.put(sealed, id));
}

export async function getSecure<T>(id: string): Promise<T | null> {
  const v = await tx<Sealed | undefined>(DATA, 'readonly', (s) => s.get(id));
  if (!v) return null;
  return JSON.parse(new TextDecoder().decode(await unseal(v))) as T;
}

export async function getSecureBytes(id: string): Promise<Uint8Array | null> {
  const v = await tx<Sealed | undefined>(DATA, 'readonly', (s) => s.get(id));
  if (!v) return null;
  return unseal(v);
}

export async function deleteSecure(id: string): Promise<void> {
  await tx(DATA, 'readwrite', (s) => s.delete(id));
}

export async function listSecure(): Promise<string[]> {
  return (await tx<IDBValidKey[]>(DATA, 'readonly', (s) => s.getAllKeys())).map(String);
}

/** Lê o registro bruto (cifrado) — usado para comprovar em testes que nada fica em texto claro. */
export async function rawRecord(id: string): Promise<unknown> {
  return tx(DATA, 'readonly', (s) => s.get(id));
}

export function wipeAll(): Promise<void> {
  return new Promise((res, rej) => {
    const r = idb().deleteDatabase(DB_NAME);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
    r.onblocked = () => res();
  });
}
