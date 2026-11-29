import { useSyncExternalStore } from 'react';
import { getWorldRenderer, subscribeWorldRenderer, type WorldRenderer } from '../presentation/world3d/rendererRollout';

const getServerRenderer = (): WorldRenderer => 'legacy';

export function useWorldRenderer(): WorldRenderer {
  return useSyncExternalStore(subscribeWorldRenderer, getWorldRenderer, getServerRenderer);
}
