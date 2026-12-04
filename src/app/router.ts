import { useEffect, useState } from 'react';

export type Route =
  | 'meu-rosto' | 'analise' | 'proporcoes' | 'harmonizacao' | 'simulador' | 'future-face' | 'relatorio' | 'privacidade' | 'como-funciona'
  // entrada (antes da primeira captura)
  | 'inicio' | 'perfil' | 'consentimento'
  // transição real entre a captura e o diagnóstico
  | 'analisando';
export const ROUTES: Route[] = ['meu-rosto', 'analise', 'proporcoes', 'harmonizacao', 'simulador', 'future-face', 'relatorio', 'privacidade', 'como-funciona', 'inicio', 'perfil', 'consentimento', 'analisando'];

function parse(): Route {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return (ROUTES as string[]).includes(h) ? (h as Route) : 'meu-rosto';
}

export function useRoute(): Route {
  const [r, setR] = useState<Route>(parse);
  useEffect(() => {
    const on = () => {
      setR(parse());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function go(r: Route) {
  window.location.hash = `#/${r}`;
}
