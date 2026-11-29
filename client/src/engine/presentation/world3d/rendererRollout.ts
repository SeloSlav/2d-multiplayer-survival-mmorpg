// Remember explicit renderer choices through authentication redirects in this tab.
const SESSION_KEY = 'broth:world-presentation-choice-v2';
export type WorldRenderer = 'webgpu' | 'legacy';

/** Painted 2D is the default. WebGPU is available through the URL or a saved session choice. */
export function resolveWorldRenderer(search: string, storage: Pick<Storage, 'getItem' | 'setItem'>): WorldRenderer {
  const requested = new URLSearchParams(search).get('worldRenderer');
  if (requested === 'webgpu' || requested === 'legacy') {
    try { storage.setItem(SESSION_KEY, requested); } catch { /* Session storage can be unavailable. */ }
    return requested;
  }
  try { return storage.getItem(SESSION_KEY) === 'webgpu' ? 'webgpu' : 'legacy'; }
  catch { return 'legacy'; }
}

/** Read the renderer selected for the current game page. */
export function isWebGpuWorldEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try { return resolveWorldRenderer(window.location.search, window.sessionStorage) === 'webgpu'; }
  catch { return new URLSearchParams(window.location.search).get('worldRenderer') === 'webgpu'; }
}

/** Navigate with the new choice so renderer-specific modules load together. */
export function selectWorldRenderer(renderer: WorldRenderer): void {
  const url = new URL(window.location.href);
  url.searchParams.set('worldRenderer', renderer);
  window.location.replace(url);
}

// Remember a choice before an authentication redirect changes the URL.
isWebGpuWorldEnabled();
