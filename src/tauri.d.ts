export {};

declare global {
  interface Window {
    __TAURI__?: {
      core?: {
        invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
        convertFileSrc: (filePath: string, protocol?: string) => string;
      };
    };
  }
}
