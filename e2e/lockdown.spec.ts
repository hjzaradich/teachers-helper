import { createSocket } from 'node:dgram';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { completeFirstRun, expect, openCapture, test } from './fixtures';

// A server on this machine that allows any page to read it. Without the block both requests reach it,
// so this test fails until the block exists. (Checked on Electron 45.8.3 before hand-over.)
test('a request to a server is blocked, from the page and from the main process', async ({ launchApp }) => {
  let hits = 0;
  const server = createServer((_req, res) => {
    hits += 1;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end('ok');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    const { app, page } = await launchApp();
    const fromPage = await page.evaluate((u) => fetch(u).then(() => 'reached', () => 'blocked'), url);
    const fromMain = await app.evaluate(({ net }, u) => net.fetch(u).then(() => 'reached', () => 'blocked'), url);
    expect([fromPage, fromMain, hits]).toEqual(['blocked', 'blocked', 0]);
  } finally {
    server.close();
  }
});

test('the page comes from the app bundle and inline scripts do not run', async ({ launchApp }) => {
  const { page } = await launchApp();
  expect(page.url()).toMatch(/^app:\/\/bundle\//);
  const ran = await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__inline = 1';
    document.head.appendChild(s);
    return (window as unknown as { __inline?: number }).__inline ?? null;
  });
  expect(ran).toBeNull();
});

test('web links open outside the app and other links go nowhere', async ({ launchApp }) => {
  const { app, page } = await launchApp();
  const before = page.url();
  for (const href of ['https://example.com/', 'file:///etc/hosts', 'javascript:void(0)']) {
    await page.evaluate((h) => { const a = document.createElement('a'); a.href = h; a.textContent = 'x'; document.body.appendChild(a); a.click(); a.remove(); }, href);
  }
  expect(page.url()).toBe(before);
  await expect
    .poll(() => app.evaluate(() => (globalThis as any).__thTest.openExternalCalls))
    .toEqual(['https://example.com/']);
});

test('no link or script opens a second window', async ({ launchApp }) => {
  const { app, page } = await launchApp();
  await page.evaluate(() => {
    for (const url of ['mailto:someone@example.com', 'file:///etc/hosts', 'app://bundle/index.html']) {
      window.open(url);
    }
  });
  await expect
    .poll(() => app.evaluate(() => (globalThis as any).__thTest.openExternalCalls))
    .toEqual(['mailto:someone@example.com']);
  expect(app.windows()).toHaveLength(1);
});

// Chromium has traffic of its own (spell-check dictionaries, names looked up ahead of time) that never
// reaches the request block. Its network log records all of it.
test('nothing is fetched or looked up outside this machine', async ({ launchApp, userDataDir }) => {
  const logFile = path.join(userDataDir, 'net-log.json');
  const { app, page } = await launchApp({ args: [`--log-net-log=${logFile}`] });
  await page.evaluate(() => {
    for (const rel of ['dns-prefetch', 'preconnect']) {
      const link = document.createElement('link');
      link.rel = rel;
      link.href = `https://${rel}.invalid/`;
      document.head.appendChild(link);
    }
  });
  await page.waitForTimeout(2000);
  await app.close(); // the log is complete only after a clean quit

  const log = await readFile(logFile, 'utf8');
  const addresses = [...log.matchAll(/"(?:url|host|hostname)": ?"([^"]*)"/g)].map((match) => match[1]);
  // "~notfound" is what every outside name is turned into.
  const local = /^(app|data|blob|devtools):|~notfound|localhost|127\.0\.0\.1/;
  expect(log).toContain('"events"');
  expect([...new Set(addresses.filter((address) => !local.test(address)))]).toEqual([]);
});

// WebRTC sends its packets past both the request block and the name rule.
test('a page cannot send WebRTC packets', async ({ launchApp }) => {
  let packets = 0;
  const server = createSocket('udp4');
  server.on('message', () => (packets += 1));
  await new Promise<void>((done) => server.bind(0, '127.0.0.1', done));
  try {
    const { page } = await launchApp();
    await page.evaluate(async (port) => {
      const connection = new RTCPeerConnection({ iceServers: [{ urls: `stun:127.0.0.1:${port}` }] });
      connection.createDataChannel('x');
      await connection.setLocalDescription(await connection.createOffer());
    }, server.address().port);
    await page.waitForTimeout(2000);
    expect(packets).toBe(0);
  } finally {
    server.close();
  }
});

test('the page reaches the main process only through invoke and on, for known channels, and can ask where a file is', async ({ launchApp }) => {
  const { page } = await launchApp();
  const seen = await page.evaluate(async () => {
    const { th } = window as any;
    const refused = (step: () => unknown) => Promise.resolve().then(step).then(() => 'accepted', (error) => error.message);
    return {
      keys: Object.keys(th).sort(),
      status: await th.invoke('vault:status'),
      refusals: [
        await refused(() => th.invoke('vault:nope')),
        await refused(() => th.invoke('toString')),
        await refused(() => th.on('vault:nope', () => {})),
      ],
    };
  });
  expect(seen).toEqual({ keys: ['invoke', 'on', 'pathsOf'], status: { state: 'none', recoveryCodeBroken: false, unfinishedChange: false }, refusals: Array(3).fill('Unknown channel') });
});

// Electron grants a page whatever it asks for unless told otherwise.
test('a page is given no permissions', async ({ launchApp }) => {
  const { page } = await launchApp();
  const answers = await page.evaluate(async () => ({
    notifications: await Notification.requestPermission(),
    microphone: (await navigator.permissions.query({ name: 'microphone' })).state,
    location: (await navigator.permissions.query({ name: 'geolocation' })).state,
  }));
  expect(answers).toEqual({ notifications: 'denied', microphone: 'denied', location: 'denied' });
});

test('what a page holds stays in memory when memory runs short', async ({ launchApp, userDataDir }) => {
  const { app, page } = await launchApp();
  await page.evaluate(() => {
    // A picture of student work in the window is such a Blob.
    const piece = 'zq-made-up-student-zq '.repeat(50_000);
    Object.assign(window, { kept: Array.from({ length: 60 }, (_, n) => new Blob([`${n}${piece}`])) });
  });
  await app.evaluate(async ({ BrowserWindow }) => {
    const { debugger: devTools } = BrowserWindow.getAllWindows()[0]!.webContents;
    devTools.attach();
    for (let n = 0; n < 3; n++) {
      await devTools.sendCommand('Memory.simulatePressureNotification', { level: 'moderate' });
      await new Promise((done) => setTimeout(done, 300));
    }
  });
  const written: string[] = [];
  for (const entry of await readdir(userDataDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    if ((await readFile(file).catch(() => Buffer.alloc(0))).includes('zq-made-up-student-zq')) written.push(path.relative(userDataDir, file));
  }
  expect(written).toEqual([]);
});

test('both windows share one session, which is kept in memory', async ({ launchApp }) => {
  const ctx = await launchApp();
  await completeFirstRun(ctx, 'correct horse');
  await openCapture(ctx.app);
  const seen = await ctx.app.evaluate(({ BrowserWindow }) => {
    const sessions = BrowserWindow.getAllWindows().map((win) => win.webContents.session);
    return { windows: sessions.length, different: new Set(sessions).size, onDisk: sessions.some((each) => each.isPersistent()) };
  });
  expect(seen).toEqual({ windows: 2, different: 1, onDisk: false });
});
