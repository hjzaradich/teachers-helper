import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { compileFunction } from 'node:vm';
import type { SqlJsStatic } from 'sql.js';

/** One running copy of the SQLite program, with everything it keeps data in. */
export interface Sqlite {
  SQL: SqlJsStatic;
  /** What it holds data in: its own memory, and the arrays that its file is and was kept in. */
  memory(): ArrayBufferLike[];
  /** A copy of these bytes for the program to use as its file. It is part of `memory()`. */
  fileOf(bytes: Uint8Array): Uint8Array;
  /** For an array that goes to a caller. It is theirs, so `wipe` leaves it. */
  giveAway(bytes: Uint8Array): void;
  /** Overwrites all of `memory()` with zeros. The program cannot be used after it. */
  wipe(): void;
}

type Load = (module: { exports: unknown }, exports: unknown, require: unknown, filename: string, dirname: string, array: unknown) => void;
type Init = (config: object) => Promise<SqlJsStatic>;
interface Instance {
  exports: Record<string, unknown>;
}

// Part of Node, but not of its types.
const wasm = (
  globalThis as unknown as {
    WebAssembly: {
      compile(bytes: Uint8Array): Promise<object>;
      instantiate(program: object, imports: object): Promise<Instance>;
      Memory: new () => { readonly buffer: ArrayBuffer };
    };
  }
).WebAssembly;

let compiled: Promise<{ program: object; load: Load; path: string }> | undefined;

/** Done once. Another copy of the program then costs a few milliseconds. */
function compile() {
  compiled ??= (async () => {
    const path = require.resolve('sql.js/dist/sql-wasm.js');
    const parameters = ['module', 'exports', 'require', '__filename', '__dirname', 'Uint8Array'];
    // Both files are read here, so this also works from inside the packaged app.
    const load = compileFunction(readFileSync(path, 'utf8'), parameters, { filename: path }) as Load;
    return { program: await wasm.compile(readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))), load, path };
  })();
  return compiled;
}

/**
 * Starts a copy of its own. sql.js gives every caller the same one, through a variable of its script,
 * so the script is run again each time. It also keeps the database file in JavaScript arrays outside
 * the program's memory, a new one whenever the file grows, and shows neither. So it is given an
 * array constructor that notes what it makes.
 */
export async function startSqlite(): Promise<Sqlite> {
  const { program, load, path } = await compile();
  const buffers = new Set<ArrayBufferLike>();
  const noting = new Proxy(Uint8Array, {
    construct(target, args, newTarget) {
      const array = Reflect.construct(target, args, newTarget) as Uint8Array;
      // Anything else than a length makes a view of an array that is noted already, or a tiny one.
      if (typeof args[0] === 'number') buffers.add(array.buffer);
      return array;
    },
  });
  const script: { exports: unknown } = { exports: {} };
  load(script, script.exports, createRequire(path), path, dirname(path), noting);
  let memory: { readonly buffer: ArrayBuffer } | undefined;
  const SQL = await new Promise<SqlJsStatic>((resolve, reject) => {
    const instantiateWasm = (imports: object, started: (instance: Instance) => void) => {
      wasm
        .instantiate(program, imports)
        .then((instance) => {
          memory = Object.values(instance.exports).find((value) => value instanceof wasm.Memory);
          if (!memory) throw new Error('The memory of SQLite was not found');
          started(instance);
        })
        .catch(reject);
    };
    (script.exports as Init)({ instantiateWasm }).then(resolve, reject);
  });
  const all = () => (memory ? [memory.buffer, ...buffers] : []);
  return {
    SQL,
    memory: all,
    fileOf: (bytes) => {
      const file = new Uint8Array(bytes);
      buffers.add(file.buffer);
      // sql.js would take a slice, and that copy could not be found again. This one is made for it.
      return Object.assign(file, { slice: (start?: number, end?: number) => file.subarray(start, end) });
    },
    giveAway: (bytes) => void buffers.delete(bytes.buffer),
    wipe: () => {
      for (const buffer of all()) new Uint8Array(buffer).fill(0);
      buffers.clear();
      memory = undefined;
    },
  };
}
