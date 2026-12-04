// Tipos mínimos do pdfmake 0.3 (a biblioteca não publica tipos próprios). Só o que o app usa.
declare module 'pdfmake' {
  interface PdfOutputDocument {
    getBlob(): Promise<Blob>;
    getBuffer(): Promise<Uint8Array>;
  }
  type FontFamily = { normal: string; bold: string; italics: string; bolditalics: string };
  interface PdfMakeStatic {
    addFonts(fonts: Record<string, FontFamily>): void;
    setUrlAccessPolicy(cb: (url: string) => boolean): void;
    setLocalAccessPolicy?(cb: (path: string) => boolean): void;
    createPdf(def: Record<string, unknown>): PdfOutputDocument;
  }
  const pdfMake: PdfMakeStatic;
  export default pdfMake;
}
