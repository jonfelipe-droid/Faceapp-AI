// @vitest-environment jsdom
/**
 * Preferência de comunicação: só linguagem e ilustrações. Garantias verificadas:
 *  - nenhum módulo de cálculo (src/core) importa a preferência ou as telas de entrada;
 *  - leitura/gravação/remoção locais funcionam e valores inválidos são ignorados;
 *  - o roteiro da entrada tem a ordem aprovada e aceita uma etapa futura sem mudar o resto.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearVoice, readVoice, voiceText, writeVoice } from '../../src/app/voice';
import { ONBOARDING_FLOW, nextStep, prevStep } from '../../src/app/onboarding';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe('preferência de comunicação', () => {
  beforeEach(() => localStorage.clear());

  it('nenhum módulo de cálculo (src/core) usa a preferência — ela nunca altera análises ou simulações', () => {
    const core = files(resolve(__dirname, '../../src/core'));
    expect(core.length).toBeGreaterThan(30);
    for (const f of core) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/app\/voice|Onboarding|voiceText|readVoice/);
    }
  });

  it('grava, lê e apaga localmente; ignora valores inválidos', () => {
    expect(readVoice()).toBeNull();
    writeVoice('feminino');
    expect(readVoice()).toBe('feminino');
    localStorage.setItem('faceform.voice.v1', 'qualquer');
    expect(readVoice()).toBeNull();
    writeVoice('neutro');
    clearVoice();
    expect(readVoice()).toBeNull();
  });

  it('escolhe a forma do texto; sem preferência usa a neutra', () => {
    const forms = { f: 'bem-vinda', m: 'bem-vindo', n: 'boas-vindas' };
    expect(voiceText('feminino', forms)).toBe('bem-vinda');
    expect(voiceText('masculino', forms)).toBe('bem-vindo');
    expect(voiceText('neutro', forms)).toBe('boas-vindas');
    expect(voiceText(null, forms)).toBe('boas-vindas');
  });
});

describe('roteiro da entrada', () => {
  it('apresentação → personalização → consentimento (consentimento é a última etapa antes da captura)', () => {
    expect(ONBOARDING_FLOW).toEqual(['inicio', 'perfil', 'consentimento']);
    expect(nextStep('inicio')).toBe('perfil');
    expect(nextStep('perfil')).toBe('consentimento');
    expect(nextStep('consentimento')).toBeNull();
    expect(prevStep('consentimento')).toBe('perfil');
    expect(prevStep('inicio')).toBeNull();
  });
  it('o espaço para uma etapa futura de plano está documentado e não há cobrança implementada', () => {
    const src = readFileSync(resolve(__dirname, '../../src/app/onboarding.ts'), 'utf8');
    expect(src).toMatch(/\(futuro\) 'plano'/);
    const all = files(resolve(__dirname, '../../src')).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(all).not.toMatch(/stripe|mercadopago|pagseguro|checkout\(/i);
  });
});
