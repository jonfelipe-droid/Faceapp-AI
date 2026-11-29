/**
 * O runtime WASM do MediaPipe escreve logs informativos (ex.: "INFO: Created TensorFlow Lite XNNPACK
 * delegate for CPU.") via console.error. Para não poluir o console com falsos erros, apenas mensagens
 * informativas desse formato são rebaixadas para console.info. Erros reais continuam como erro.
 */
export function installConsoleFilter() {
  const orig = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && /^INFO: /.test(args[0])) {
      console.info('[mediapipe]', ...args);
      return;
    }
    orig(...args);
  };
}
