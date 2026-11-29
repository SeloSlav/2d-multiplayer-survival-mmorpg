// Remember explicit renderer choices through authentication redirects in this tab.
const SESSION_KEY = 'broth:world-presentation-choice-v2';
const PREFERENCE_KEY = 'broth:world-renderer-preference';
export type WorldRenderer = 'webgpu' | 'legacy';
type RendererStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** A URL can override the saved renderer for this tab. */
export function resolveWorldRenderer(search: string, session?: RendererStorage, preferences?: RendererStorage): WorldRenderer {
  const requested = new URLSearchParams(search).get('worldRenderer');
  if (requested === 'webgpu' || requested === 'legacy') {
    try { session?.setItem(SESSION_KEY, requested); } catch { /* Session storage can be unavailable. */ }
    return requested;
  }
  try {
    const override = session?.getItem(SESSION_KEY);
    if (override === 'webgpu' || override === 'legacy') return override;
  } catch { /* Fall through to the browser preference. */ }
  try { return preferences?.getItem(PREFERENCE_KEY) === 'webgpu' ? 'webgpu' : 'legacy'; }
  catch { return 'legacy'; }
}

function browserStorage(kind: 'sessionStorage' | 'localStorage'): Storage | undefined {
  try { return window[kind]; } catch { return undefined; }
}

// Resolve at startup so another tab cannot switch a running renderer or its loaded assets.
let activeRenderer: WorldRenderer = typeof window === 'undefined' ? 'legacy'
  : resolveWorldRenderer(window.location.search, browserStorage('sessionStorage'), browserStorage('localStorage'));
const listeners = new Set<() => void>();

export function getWorldRenderer(): WorldRenderer {
  return activeRenderer;
}

export function subscribeWorldRenderer(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Read the renderer selected for the current game page. */
export function isWebGpuWorldEnabled(): boolean {
  return activeRenderer === 'webgpu';
}

/** Save the browser preference and switch the current page in place. */
export function selectWorldRenderer(renderer: WorldRenderer): void {
  const url = new URL(window.location.href);
  try {
    window.localStorage.setItem(PREFERENCE_KEY, renderer);
    browserStorage('sessionStorage')?.removeItem(SESSION_KEY);
    url.searchParams.delete('worldRenderer');
  } catch {
    // The URL still selects the renderer if the browser blocks saving it.
    url.searchParams.set('worldRenderer', renderer);
    resolveWorldRenderer(url.search, browserStorage('sessionStorage'));
  }
  if (url.href !== window.location.href) {
    try { window.history.replaceState(window.history.state, '', url); }
    catch { /* A restricted history API should still allow switching for this page. */ }
  }
  if (renderer === activeRenderer) return;
  activeRenderer = renderer;
  listeners.forEach(listener => listener());
}
