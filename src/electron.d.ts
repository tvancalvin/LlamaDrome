import type { ElectronBridge } from './types';

declare global {
  interface Window {
    winamp?: ElectronBridge;
  }
}

export {};
