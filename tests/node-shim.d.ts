// A tiny stand-in for the few Node.js APIs the tests use, so the project does not need the
// full @types/node package just for a few test files. Add to this only if another test needs more.

declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string, encoding: 'utf8' | 'latin1'): string;
  export function statSync(path: string): { isDirectory(): boolean };
}

declare module 'node:zlib' {
  export function inflateSync(data: Uint8Array): Uint8Array;
}

declare module 'node:path' {
  export function join(...parts: string[]): string;
}

declare const process: { cwd(): string };
