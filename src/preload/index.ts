import { contextBridge } from 'electron';

// window.th is the only way a page reaches the main process. It has no calls yet.
contextBridge.exposeInMainWorld('th', {});
