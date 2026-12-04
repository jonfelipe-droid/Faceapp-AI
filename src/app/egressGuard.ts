/**
 * Guarda de saída de rede (defesa em profundidade, além da CSP).
 *
 * Achado de auditoria: a biblioteca @mediapipe/tasks-vision cria, sem opção pública de desativação,
 * uma sessão de telemetria que tenta enviar estatísticas de uso a cada 60 s para
 * https://odml.pa.googleapis.com/v1/log. A CSP do app já bloqueia o envio; esta guarda impede que a
 * requisição sequer seja tentada: qualquer fetch/XHR/beacon para outra origem é recusado localmente.
 * O logger da biblioteca recebe a falha e desliga o próprio temporizador.
 */
export interface BlockedEgress {
  host: string;
  at: number;
  via: 'fetch' | 'xhr' | 'beacon';
}

const blocked: BlockedEgress[] = [];

function isAllowed(raw: string): boolean {
  try {
    const u = new URL(raw, window.location.href);
    return u.origin === window.location.origin || u.protocol === 'blob:' || u.protocol === 'data:';
  } catch {
    return false;
  }
}

function record(raw: string, via: BlockedEgress['via']) {
  let host = raw;
  try {
    host = new URL(raw, window.location.href).host;
  } catch {
    /* mantém o texto original */
  }
  blocked.push({ host, at: Date.now(), via });
  console.info(`[FACEFORM] Envio externo bloqueado para proteger sua privacidade: ${host}`);
}

export function blockedEgress(): readonly BlockedEgress[] {
  return blocked;
}

export function installEgressGuard() {
  const w = window as unknown as { __faceformEgressGuard?: boolean };
  if (w.__faceformEgressGuard) return;
  w.__faceformEgressGuard = true;

  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isAllowed(url)) {
      record(url, 'fetch');
      return Promise.reject(new TypeError('Envio externo bloqueado pelo Aesthetic (processamento 100% local).'));
    }
    return origFetch(input, init);
  };

  const XHR = XMLHttpRequest.prototype;
  const origOpen = XHR.open;
  const origSend = XHR.send;
  XHR.open = function (this: XMLHttpRequest & { __ffBlocked?: boolean }, method: string, url: string | URL, ...rest: unknown[]) {
    const u = String(url);
    this.__ffBlocked = !isAllowed(u);
    if (this.__ffBlocked) record(u, 'xhr');
    return (origOpen as (...a: unknown[]) => void).call(this, method, this.__ffBlocked ? 'data:text/plain,' : url, ...rest);
  } as typeof XHR.open;
  XHR.send = function (this: XMLHttpRequest & { __ffBlocked?: boolean }, body?: Document | XMLHttpRequestBodyInit | null) {
    if (this.__ffBlocked) {
      setTimeout(() => this.dispatchEvent(new ProgressEvent('error')), 0);
      return;
    }
    return origSend.call(this, body);
  };

  if (navigator.sendBeacon) {
    const origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
      if (!isAllowed(String(url))) {
        record(String(url), 'beacon');
        return false;
      }
      return origBeacon(url, data);
    };
  }
}
