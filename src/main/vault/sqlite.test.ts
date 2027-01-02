import { expect, it, vi } from 'vitest';
import { startSqlite } from './sqlite';

const used = (buffers: ArrayBufferLike[]) => buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);

it('can start after a first try that failed', async () => {
  vi.resetModules();
  const fresh = await import('./sqlite');
  const { WebAssembly: program } = globalThis as unknown as { WebAssembly: { compile(bytes: Uint8Array): Promise<object> } };
  vi.spyOn(program, 'compile').mockRejectedValueOnce(new Error('no memory'));
  await expect(fresh.startSqlite()).rejects.toThrow('no memory');
  expect((await fresh.startSqlite()).SQL.Database).toBeDefined();
});

it('clears and lets go of each array that the file has outgrown, and loses nothing by it', async () => {
  const { SQL, memory, fileOf } = await startSqlite();
  const first = new SQL.Database(); first.run('CREATE TABLE t(x)'); first.run("INSERT INTO t VALUES ('the first')");
  const file = fileOf(first.export()); const { buffer } = file;
  const db = new SQL.Database(file);
  for (let i = 0; i < 300; i++) db.run('INSERT INTO t VALUES (hex(randomblob(4000)))');
  expect(new Uint8Array(buffer).every((byte) => byte === 0)).toBe(true);
  const [, ...files] = memory(); const size = db.export().length;
  expect(size).toBeGreaterThan(2_000_000); expect(used(files)).toBeLessThan(3.5 * size);
  expect(files).not.toContain(buffer);
  db.run('DELETE FROM t WHERE rowid > 1'); db.run('VACUUM');       // the file shrinks
  expect(db.exec('SELECT x FROM t')[0]!.values).toEqual([['the first']]);
  expect(db.exec('PRAGMA integrity_check')[0]!.values).toEqual([['ok']]);
});
