/** Número com vírgula decimal (padrão brasileiro) para TEXTO exibido. Dados exportados (JSON) seguem numéricos. */
export const dec = (v: number, digits: number): string => v.toFixed(digits).replace('.', ',');
