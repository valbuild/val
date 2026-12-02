/**
 * The browser's `FileReader`, as far as the Studio reads a file with it
 * (`readFileFromFile`: `readAsDataURL`, `result` and the `load` event). Node
 * has none. Like `XMLHttpRequest` (`xmlHttpRequest.ts`) it is the browser's,
 * not Val's: an edge the world stands in for.
 */
export function installFileReader(): () => void {
  const before = Object.getOwnPropertyDescriptor(globalThis, "FileReader");

  class WorldFileReader {
    result: string | null = null;
    private readonly listeners: Record<string, Array<() => void>> = {};

    addEventListener(type: string, listener: () => void) {
      (this.listeners[type] ??= []).push(listener);
    }
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then(
        (buffer) => {
          // As a browser writes it: the blob's type, or the generic one.
          const type = blob.type || "application/octet-stream";
          this.result = `data:${type};base64,${Buffer.from(buffer).toString("base64")}`;
          this.emit("load");
        },
        () => this.emit("error"),
      );
    }
    private emit(type: string) {
      for (const listener of this.listeners[type] ?? []) listener();
    }
  }

  Object.defineProperty(globalThis, "FileReader", {
    value: WorldFileReader,
    configurable: true,
    writable: true,
  });
  return () => {
    if (before) {
      Object.defineProperty(globalThis, "FileReader", before);
    } else {
      Reflect.deleteProperty(globalThis, "FileReader");
    }
  };
}
