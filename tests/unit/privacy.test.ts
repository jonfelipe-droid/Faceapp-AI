import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { getSecure, getSecureBytes, listSecure, putSecure, putSecureBytes, rawRecord, wipeAll } from '../../src/core/privacy/secureStore';

describe('armazenamento local cifrado', () => {
  it('cifra e decifra dados e bytes', async () => {
    await putSecure('meta', { nome: 'teste', n: 3 });
    expect(await getSecure('meta')).toEqual({ nome: 'teste', n: 3 });
    const bytes = new Uint8Array([1, 2, 3, 250]);
    await putSecureBytes('img', bytes);
    expect(Array.from((await getSecureBytes('img'))!)).toEqual([1, 2, 3, 250]);
  });
  it('o registro gravado não contém o texto em claro', async () => {
    await putSecure('segredo', { rosto: 'landmarks-sensiveis-123' });
    const raw = (await rawRecord('segredo')) as { iv: Uint8Array; ct: ArrayBuffer };
    expect(raw.iv.length).toBe(12);
    const txt = new TextDecoder('latin1').decode(new Uint8Array(raw.ct));
    expect(txt).not.toContain('landmarks-sensiveis-123');
  });
  it('exclusão total apaga dados e a chave', async () => {
    await putSecure('x', 1);
    await wipeAll();
    expect(await listSecure()).toEqual([]);
    expect(await getSecure('x')).toBeNull();
  });
});
