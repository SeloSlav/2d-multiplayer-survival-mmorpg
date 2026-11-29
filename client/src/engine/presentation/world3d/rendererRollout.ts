// Remember explicit renderer choices through authentication redirects in this tab.
const SESSION_KEY = 'broth:world-presentation-choice-v2';

/** Painted 2D is the default. WebGPU is available through the URL or a saved session choice. */
export function resolveWorldRenderer(search: string, storage: Pick<Storage, 'getItem' | 'setItem'>): 'webgpu' | 'legacy' {
  const requested = new URLSearchParams(search).get('worldRenderer');
  if (requested === 'webgpu' || requested === 'legacy') {
    try { storage.setItem(SESSION_KEY, requested); } catch { /* Session storage can be unavailable. */ }
    return requested;
  }
  try { return storage.getItem(SESSION_KEY) === 'webgpu' ? 'webgpu' : 'legacy'; }
  catch { return 'legacy'; }
}

/** Engine-owned selection; UI components and the app entry stay intact. */
export function isWebGpuWorldEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try { return resolveWorldRenderer(window.location.search, window.sessionStorage) === 'webgpu'; }
  catch { return new URLSearchParams(window.location.search).get('worldRenderer') === 'webgpu'; }
}

// Remember a choice before an authentication redirect changes the URL.
isWebGpuWorldEnabled();
