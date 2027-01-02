import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Protocol } from 'electron';
import { addPrintPage, resolveBundleFile, serveAppBundle } from './app-protocol';

const protocol = vi.hoisted(() => ({ handle: vi.fn<(scheme: string, answer: (r: Request) => Promise<Response>) => void>() }));
vi.mock('electron', () => ({ protocol: {} }));

const root = path.resolve('renderer');

describe('resolveBundleFile', () => {
  it('finds files inside the renderer folder', () => {
    expect(resolveBundleFile(root, 'app://bundle/index.html')).toBe(path.join(root, 'index.html'));
    expect(resolveBundleFile(root, 'app://bundle/assets/a%20b.js?v=1#x')).toBe(path.join(root, 'assets', 'a b.js'));
  });

  it.each([
    'app://bundle/..%2fmain/index.js',
    'app://bundle/%2e%2e%2f%2e%2e%2fpackage.json',
    'app://bundle/assets/..%2f..%2f..%2fetc/passwd',
    'app://bundle/..%2frenderer-other/x',
    'app://bundle/%2fetc%2f..%2f..%2fetc/passwd',
    'app://bundle/',
    'app://bundle/%zz',
    'app://bundle/index.html%00.png',
    'app://elsewhere/index.html',
  ])('refuses %s', (url) => {
    expect(resolveBundleFile(root, url)).toBeNull();
  });
});

describe('print pages', () => {
  const get = (url: string) => protocol.handle.mock.calls[0][1]({ url } as Request);
  beforeEach(() => serveAppBundle(protocol as unknown as Protocol, root));

  it('serves a print page once and under its own policy', async () => {
    const { url } = addPrintPage('<p>Café</p>');
    expect(url).toMatch(/^app:\/\/bundle\/print\/[\w-]{36}$/);
    const first = await get(url);
    expect(await first.text()).toBe('<p>Café</p>');
    expect(first.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(first.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    );
    expect((await get(url)).status).toBe(404);
  });

  it('forgets a page that was never asked for', async () => {
    const page = addPrintPage('<p>x</p>');
    page.remove();
    expect((await get(page.url)).status).toBe(404);
  });
});
