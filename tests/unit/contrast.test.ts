/**
 * Contraste WCAG das duas zonas de cor (Aesthetic Signature A + C), lido do próprio global.css:
 * todo texto (principal, secundário, apagado, destaques e estados) precisa de ≥ 4,5:1 sobre todas as
 * superfícies da zona, e a tinta do botão principal sobre o seu degradê também.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/ui/styles/global.css'), 'utf8');

function block(selectorStart: string): Record<string, string> {
  const i = css.indexOf(selectorStart);
  expect(i, `bloco ${selectorStart}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2].toLowerCase();
  return out;
}

function lum(hex: string): number {
  const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const ZONES = { clara: ":root,\n[data-zone='light']", técnica: "[data-zone='tech']" };
const TEXT = ['text', 'text-2', 'muted', 'accent', 'accent-2', 'ok', 'warn', 'bad', 'info', 'violet'];
const SURFACES = ['bg', 'bg-2', 'panel', 'panel-2'];

describe('contraste das zonas de cor (WCAG AA)', () => {
  for (const [name, sel] of Object.entries(ZONES)) {
    const t = block(sel);
    it(`zona ${name}: todos os tokens de texto ≥ 4,5:1 sobre todas as superfícies`, () => {
      for (const k of TEXT) for (const s of SURFACES) {
        expect(t[k], `--${k}`).toBeDefined();
        expect(ratio(t[k], t[s]), `--${k} sobre --${s}`).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`zona ${name}: tinta do botão principal ≥ 4,5:1 sobre as duas pontas do degradê`, () => {
      for (const s of ['btn-primary-from', 'btn-primary-to']) expect(ratio(t['btn-primary-ink'], t[s]), s).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('a zona técnica é escura (azul profundo) e a clara é clara', () => {
    expect(lum(block(ZONES.técnica).bg)).toBeLessThan(0.03);
    expect(lum(block(ZONES.clara).bg)).toBeGreaterThan(0.8);
  });
});
