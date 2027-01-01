import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { resolveBundleFile } from './app-protocol';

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
