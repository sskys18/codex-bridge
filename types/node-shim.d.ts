declare const process: any;
declare const Buffer: any;

declare namespace NodeJS {
  type Timeout = any;
}

declare module "node:http" {
  export function createServer(handler: (req: any, res: any) => void | Promise<void>): any;
}

declare module "node:child_process" {
  export type ChildProcessWithoutNullStreams = any;
  export function spawn(command: string, args?: string[], options?: any): ChildProcessWithoutNullStreams;
}

declare module "node:readline" {
  export function createInterface(options: any): any;
}

declare module "node:fs/promises" {
  export function mkdir(path: string, options?: any): Promise<any>;
  export function readFile(path: string, encoding?: any): Promise<any>;
  export function writeFile(path: string, data: any, encoding?: any): Promise<any>;
  export function rm(path: string, options?: any): Promise<any>;
}

declare module "node:path" {
  export function dirname(path: string): string;
}

declare module "node:crypto" {
  export function randomUUID(): string;
}

declare module "node:test" {
  const test: (name: string, fn: (t?: any) => any | Promise<any>) => any;
  export default test;
}

declare module "node:assert/strict" {
  const assert: any;
  export default assert;
}
