/**
 * The two `sh-syntax` files the module shim imports by path (see
 * `vite.aliases.ts`): they are outside the package's `exports`, so its own
 * declarations do not reach them. Only what the shim calls is declared.
 */
declare module "@sh-syntax/sync-processor" {
  /** A synchronous processor over a compiled WASM module. */
  export const getProcessor: (wasm: WebAssembly.Module) => unknown;
}
declare module "@sh-syntax/sync-api" {
  /** Binds `parse`/`print` to a processor; also registers the Go runtime. */
  export const createProcessorAPI: (processor: unknown) => {
    parse: (text: string, options?: object) => unknown;
  };
}
