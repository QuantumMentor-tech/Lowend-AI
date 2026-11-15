/** Property name of the preload bridge on window. Single source of truth. */
export const BRIDGE_NAME = 'lowend' as const;

declare global {
  interface Window {
    lowend?: import('./types').LowendApi;
  }
}
