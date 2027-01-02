import { protocol, type Protocol } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const APP_ORIGIN = 'app://bundle/';

const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

// A printed page needs nothing but itself.
const PRINT_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

// A script or style sheet served without its type is refused by the page.
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

// Must be called before the app is ready.
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** The file that an app://bundle/ address names, or null if it is not a file inside `rendererDir`. */
export function resolveBundleFile(rendererDir: string, url: string): string | null {
  if (!url.startsWith(APP_ORIGIN)) return null;
  let pathname: string;
  try {
    // Decoded first, so that an encoded "../" is seen by the check below.
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0')) return null;
  const file = path.join(rendererDir, pathname);
  const inside = path.relative(rendererDir, file);
  const outside = inside === '' || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside);
  return outside ? null : file;
}

// Pages waiting to be printed, by address.
const printPages = new Map<string, string>();

/** Gives a page an address that answers once. Call `remove` when done, in case it was never asked for. */
export function addPrintPage(page: string): { url: string; remove(): void } {
  const url = `${APP_ORIGIN}print/${randomUUID()}`;
  printPages.set(url, page);
  return { url, remove: () => void printPages.delete(url) };
}

/** `windows` is the protocol of the session that the windows use. */
export function serveAppBundle(windows: Protocol, rendererDir: string): void {
  windows.handle('app', async (request) => {
    const page = printPages.get(request.url);
    if (page !== undefined) {
      printPages.delete(request.url);
      return new Response(page, {
        headers: { 'Content-Security-Policy': PRINT_POLICY, 'Content-Type': CONTENT_TYPES['.html'] },
      });
    }
    const headers = { 'Content-Security-Policy': CONTENT_SECURITY_POLICY };
    const file = resolveBundleFile(rendererDir, request.url);
    const body = file && (await readFile(file).catch(() => null));
    if (!file || !body) return new Response('Not found', { status: 404, headers });
    const type = CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream';
    return new Response(new Uint8Array(body), { headers: { ...headers, 'Content-Type': type } });
  });
}
