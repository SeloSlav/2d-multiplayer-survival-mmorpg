import { useCallback, useSyncExternalStore } from 'react';
import type { DbConnection } from '../../generated';
import type { FactionDeployable, FactionEffect, FactionReport } from '../../generated/types';
import factionGrid from '../../../../shared/faction-grid.json';

type Snapshot = {
  devices: ReadonlyMap<string, FactionDeployable>;
  effects: ReadonlyMap<string, FactionEffect>;
  reports: ReadonlyMap<string, FactionReport>;
};

const empty: Snapshot = { devices: new Map(), effects: new Map(), reports: new Map() };
const stores = new WeakMap<DbConnection, { read: () => Snapshot; listen: (listener: () => void) => () => void }>();

function factionStore(connection?: DbConnection | null) {
  if (!connection?.db?.faction_deployable) return undefined;
  const cached = stores.get(connection);
  if (cached) return cached;

  const db = connection.db;
  let state: Snapshot = empty;
  let dirty = true;
  let queued = false;
  const listeners = new Set<() => void>();
  const changed = () => {
    dirty = true;
    if (queued || !listeners.size) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      listeners.forEach(listener => listener());
    });
  };
  for (const table of [db.faction_deployable, db.faction_effect, db.faction_report]) {
    table.onInsert(changed);
    table.onUpdate(changed);
    table.onDelete(changed);
  }
  const store = {
    read: () => {
      if (dirty) {
        state = {
          devices: new Map(Array.from(db.faction_deployable.iter(), row => [String(row.id), row])),
          effects: new Map(Array.from(db.faction_effect.iter(), row => [row.key, row])),
          reports: new Map(Array.from(db.faction_report.iter(), row => [row.playerId.toHexString(), row])),
        };
        dirty = false;
      }
      return state;
    },
    listen: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  stores.set(connection, store);
  return store;
}

export function factionSnapshot(connection?: DbConnection | null): Snapshot {
  return factionStore(connection)?.read() ?? empty;
}

export function useFactionWorld(connection?: DbConnection | null) {
  const subscribe = useCallback((listener: () => void) => factionStore(connection)?.listen(listener) ?? (() => {}), [connection]);
  const read = useCallback(() => factionSnapshot(connection), [connection]);
  return useSyncExternalStore(subscribe, read, () => empty);
}

export function nearestFactionDevice(snapshot: Snapshot, player: { positionX: number; positionY: number }, owner: string) {
  let best: FactionDeployable | undefined;
  let distance = 152;
  for (const device of snapshot.devices.values()) {
    if (device.owner.toHexString() !== owner) continue;
    const gap = Math.hypot(device.posX - player.positionX, device.posY - player.positionY);
    if (gap < distance) {
      distance = gap;
      best = device;
    }
  }
  return best;
}

export function activeFactionEffect(snapshot: Snapshot, playerId: string, kind: string, now = Date.now()) {
  for (const effect of snapshot.effects.values()) {
    if (effect.kind === kind && effect.playerId.toHexString() === playerId
      && Number(effect.activeUntil.microsSinceUnixEpoch / 1000n) > now) return effect;
  }
  return undefined;
}

export function factionErrorMessage(error: unknown) {
  const failure = error as { status?: { tag?: string; value?: string }; message?: string; Failed?: string };
  return failure?.status?.value || failure?.Failed || failure?.message || String(error);
}

export function factionFeedback(text: string) {
  window.dispatchEvent(new CustomEvent<string>('faction-feedback', { detail: text }));
}

const skillSlotKey = 'broth-faction-ability';
export function boundFactionTalent(playerId: string, purchasedNodes: ReadonlySet<string>) {
  const learned = factionGrid.paths.flatMap(path => path.nodes).filter(node => node.duration && purchasedNodes.has(node.id));
  const bound = localStorage.getItem(`${skillSlotKey}:${playerId}`);
  return learned.find(node => node.id === bound) ?? learned[0];
}

export function bindFactionTalent(playerId: string, nodeId: string) {
  localStorage.setItem(`${skillSlotKey}:${playerId}`, nodeId);
}

export function factionMovementMultiplier(connection: DbConnection | null | undefined, player: { identity: DbConnection['identity']; isOnWater: boolean }) {
  if (!connection?.db?.memory_grid_progress || !player.identity) return 1;
  const identity = player.identity;
  const id = identity.toHexString();
  const bought = connection.db.memory_grid_progress.playerId.find(identity)?.purchasedNodes.split(',') ?? [];
  const world = factionSnapshot(connection);
  const has = (kind: string) => Boolean(activeFactionEffect(world, id, kind));
  const speed = player.isOnWater
    ? bought.includes('naval-command') || has('naval-buff') ? 1.24 : 1
    : bought.includes('movement-speed-da') ? 1.18 : bought.includes('combat-stims') ? 1.10 : 1;
  const slow = has('entangled') ? 0.48 : has('shocked') ? 0.62 : has('toxic-mist') ? 0.7 : 1;
  return speed * slow * (has('adrenal-surge') ? 1.25 : 1);
}
