const KEY = 'lowend.appearance.reducedMotion';

export function readReducedMotion(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function setReducedMotion(enabled: boolean): void {
  document.documentElement.toggleAttribute('data-reduced-motion', enabled);
  try {
    window.localStorage.setItem(KEY, String(enabled));
  } catch {
    // The current window still honors the preference.
  }
}
