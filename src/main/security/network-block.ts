import { app, type Session } from 'electron';

// Schemes that are answered on this machine.
const LOCAL_SCHEMES = new Set(['app:', 'devtools:', 'data:', 'blob:']);

/**
 * Stops the traffic that never passes through a session's requests: name look-ups, connections
 * opened ahead of time and WebRTC. Must be called before the app is ready.
 */
export function restrictChromiumNetworking(): void {
  // No name resolves and no outside address connects. This machine's own addresses are left alone.
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1');
  // A system proxy would resolve names itself, and finding one can mean asking the network.
  app.commandLine.appendSwitch('no-proxy-server');
  app.on('web-contents-created', (_event, contents) => {
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  });
}

/** Where pages come from during development. Null in a packaged app. */
export function devServerUrl(): URL | null {
  const url = process.env.ELECTRON_RENDERER_URL;
  return !app.isPackaged && url ? new URL(url) : null;
}

export function installNetworkBlock(session: Session): void {
  const devServer = devServerUrl();

  session.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    const fromDevServer =
      devServer !== null &&
      url.host === devServer.host &&
      // The second is the dev server's reload socket.
      [devServer.protocol, devServer.protocol.replace('http', 'ws')].includes(url.protocol);
    callback({ cancel: !LOCAL_SCHEMES.has(url.protocol) && !fromDevServer });
  });

  // Chromium's spell checker downloads its dictionary, out of reach of the block above. With no
  // languages it has nothing to download. This does nothing on a Mac, which uses its own spell checker.
  session.setSpellCheckerLanguages([]);
}
