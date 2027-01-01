import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { EVENT_CHANNELS, INVOKE_CHANNELS, type IpcReply, type ThBridge } from '../shared/ipc-contract';

function assertKnown(channels: object, channel: string): void {
  if (!Object.hasOwn(channels, channel)) throw new Error('Unknown channel');
}

// Every part of a screen that shows data listens for changes, so ten is soon too few. Far more than this would be a leak.
ipcRenderer.setMaxListeners(50);

// window.th is the only way a page reaches the main process.
const bridge: ThBridge = {
  async invoke(channel, req) {
    assertKnown(INVOKE_CHANNELS, channel);
    const reply: IpcReply<never> = await ipcRenderer.invoke(channel, req);
    if (!reply.ok) throw new Error(reply.message);
    return reply.value;
  },
  on(channel, cb) {
    assertKnown(EVENT_CHANNELS, channel);
    // The event itself stays here: it would give the page more than the payload.
    const listener = (_event: IpcRendererEvent, payload: Parameters<typeof cb>[0]) => cb(payload);
    ipcRenderer.on(channel, listener);
    return () => void ipcRenderer.off(channel, listener);
  },
  pathsOf: (files) => files.map((file) => webUtils.getPathForFile(file)),
};

contextBridge.exposeInMainWorld('th', bridge);
