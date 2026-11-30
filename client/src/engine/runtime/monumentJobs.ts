import { useCallback, useSyncExternalStore } from 'react';
import type { DbConnection } from '../../generated';
import type { MonumentJob, NeutralNpc, NeutralQuestProgress, Player } from '../../generated/types';

const EMPTY_NPCS = new Map<string, NeutralNpc>();
const EMPTY_PROGRESS = new Map<string, NeutralQuestProgress>();
const EMPTY = { npcs: EMPTY_NPCS as ReadonlyMap<string, NeutralNpc>, progress: EMPTY_PROGRESS as ReadonlyMap<string, NeutralQuestProgress> };
const stores = new WeakMap<DbConnection, { read: () => typeof EMPTY; subscribe: (listener: () => void) => () => void }>();

function getStore(connection?: DbConnection | null) {
  if (!connection?.db?.neutral_npc || !connection.db.neutral_quest_progress) return;
  const cached = stores.get(connection);
  if (cached) return cached;

  const { neutral_npc: npcs, neutral_quest_progress: progress } = connection.db;
  const listeners = new Set<() => void>();
  let snapshot = EMPTY;
  let dirty = true;
  function invalidate() {
    if (dirty) return;
    dirty = true;
    queueMicrotask(() => listeners.forEach(listener => listener()));
  }
  for (const table of [npcs, progress]) {
    table.onInsert(invalidate);
    table.onUpdate(invalidate);
    table.onDelete(invalidate);
  }
  const store = {
    read() {
      if (dirty) {
        snapshot = {
          npcs: new Map(Array.from(npcs.iter(), row => [row.id, row])),
          progress: new Map(Array.from(progress.iter(), row => [row.jobId, row])),
        };
        dirty = false;
      }
      return snapshot;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  stores.set(connection, store);
  return store;
}

export function monumentJobsSnapshot(connection?: DbConnection | null) {
  return getStore(connection)?.read() ?? EMPTY;
}

export function useMonumentJobs(connection?: DbConnection | null) {
  const subscribe = useCallback((listener: () => void) => getStore(connection)?.subscribe(listener) ?? (() => {}), [connection]);
  const read = useCallback(() => monumentJobsSnapshot(connection), [connection]);
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export const OPEN_MONUMENT_CONTACT = 'open-monument-contact';
export const MONUMENT_TALK_RANGE = 112;

export function monumentDialogueOpen(): boolean {
  return typeof document !== 'undefined' && document.querySelector('dialog[data-monument-dialogue][open]') !== null;
}

type ContactPlayer = Pick<Player, 'positionX' | 'positionY' | 'isOnline' | 'isDead' | 'isKnockedOut' | 'isSnorkeling'>;

export function nearestMonumentContact(npcs: Iterable<NeutralNpc>, player?: ContactPlayer | null, limit = MONUMENT_TALK_RANGE) {
  if (!player?.isOnline || player.isDead || player.isKnockedOut || player.isSnorkeling) return;
  let nearest: NeutralNpc | undefined;
  let distance = Math.min(limit, MONUMENT_TALK_RANGE);
  for (const npc of npcs) {
    const gap = Math.hypot(npc.posX - player.positionX, npc.posY - player.positionY);
    if (gap <= distance) {
      nearest = npc;
      distance = gap;
    }
  }
  return nearest;
}

export function monumentJobStatus(job: MonumentJob, row?: NeutralQuestProgress): string {
  if (!row) return 'Available';
  if (row.claimed) return 'Completed';
  if (row.count >= job.count) return 'Ready to turn in';
  return `${row.count} / ${job.count}`;
}
