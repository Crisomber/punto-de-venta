// Modulos que wrangler empaqueta segun su extension (ver scripts/empaquetar-estaticos.mjs).
declare module '*.txt' {
  const texto: string;
  export default texto;
}

declare module '*.bin' {
  const datos: ArrayBuffer;
  export default datos;
}
