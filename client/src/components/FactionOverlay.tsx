import { useEffect, useState } from 'react';
import type { DbConnection } from '../generated';
import type { Player } from '../generated/types';
import {
  activeFactionEffect, boundFactionTalent, factionErrorMessage, nearestFactionDevice, useFactionWorld,
} from '../engine/runtime/factionWorld';

const effectNames: Record<string, string> = {
  'adrenal-surge': 'Adrenal Surge',
  'backdoor-cloak': 'Cloaked',
  'fabricator-burst': 'Craft primed',
  'rally-buff': 'Rallied',
  'naval-buff': 'Naval Command',
  'signal-scrubber': 'Signal Scrubbed',
  overclock: 'Overclock',
  entangled: 'Entangled',
  shocked: 'Shocked',
  flashed: 'Disoriented',
  'toxic-mist': 'Toxic Mist',
};

interface Props {
  connection: DbConnection | null;
  player?: Player;
  hidden: boolean;
}

export default function FactionOverlay({ connection, player, hidden }: Props) {
  const world = useFactionWorld(connection);
  const [notice, setNotice] = useState<{ text: string; at: number }>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const show = (event: Event) => {
      const current = Date.now();
      setNow(current);
      setNotice({ text: (event as CustomEvent<string>).detail, at: current });
    };
    window.addEventListener('faction-feedback', show);
    return () => window.removeEventListener('faction-feedback', show);
  }, []);

  const id = player?.identity.toHexString();
  const report = id ? world.reports.get(id) : undefined;
  const reportTime = Number((report?.at.microsSinceUnixEpoch ?? 0n) / 1000n);
  const localEffects = Array.from(world.effects.values()).filter(effect => id === effect.playerId.toHexString());
  const activeUntil = Math.max(reportTime + 5500, (notice?.at ?? 0) + 5500,
    ...localEffects.map(effect => Number(effect.readyAt.microsSinceUnixEpoch / 1000n)));
  useEffect(() => {
    if (activeUntil <= Date.now()) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= activeUntil) window.clearInterval(timer);
    }, 140);
    return () => window.clearInterval(timer);
  }, [activeUntil]);

  if (!id || !player || hidden || player.isDead || !connection) return null;
  const flash = activeFactionEffect(world, id, 'flashed', now);
  const active = localEffects.filter(effect => effectNames[effect.kind] && Number(effect.activeUntil.microsSinceUnixEpoch / 1000n) > now);
  const device = nearestFactionDevice(world, player, id);
  const reports = report && reportTime + 5500 > now ? report.text : '';
  const message = notice && notice.at + 5500 > now && notice.at >= reportTime ? notice.text : reports;
  const purchased = connection.db.memory_grid_progress.playerId.find(player.identity)?.purchasedNodes.split(',') ?? [];
  const talent = player.isKnockedOut ? undefined : boundFactionTalent(id, new Set(purchased));
  const cooldown = talent && localEffects.find(effect => effect.kind === talent.id);
  const seconds = Math.max(0, Math.ceil((Number((cooldown?.readyAt.microsSinceUnixEpoch ?? 0n) / 1000n) - now) / 1000));

  return (
    <>
      {flash && <div aria-hidden="true" style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 33,
        background: '#fff2d6', opacity: Math.min(0.65, (Number(flash.activeUntil.microsSinceUnixEpoch / 1000n) - now) / 3000),
      }} />}
      {(device || talent || message || active.length > 0) && (
        <aside aria-label="Faction gameplay" style={{
          position: 'absolute', right: 16, bottom: 112, zIndex: 45, maxWidth: 330,
          background: '#111820eb', border: '1px solid #536470', padding: '7px 10px',
          color: '#edf2ee', font: '13px monospace', pointerEvents: 'none',
        }}>
          {device && (
            <div>
              <strong>{device.name}</strong>{device.name === 'Auto-Turret' && ` · ${device.ammunition} rounds`}
              <div>{['Mortar Nest', 'Storm Sail Raft'].includes(device.name) ? 'Aim, then E to operate' : 'E to operate'} · Shift+E to pick up</div>
            </div>
          )}
          {talent && (
            <button type="button" disabled={seconds > 0} style={{ pointerEvents: 'auto', margin: '3px 0' }}
              onClick={() => {
                void connection.reducers.activateFactionTalent({ nodeId: talent.id })
                  .then(() => setNotice({ text: talent.name, at: Date.now() }))
                  .catch(error => setNotice({ text: factionErrorMessage(error), at: Date.now() }));
              }}>
              {talent.name} {seconds > 0 ? `(${seconds}s)` : ' [X]'}
            </button>
          )}
          {active.length > 0 && <div>{active.map(effect => effectNames[effect.kind]).join(' · ')}</div>}
          {message && <div role="status">{message}</div>}
        </aside>
      )}
    </>
  );
}
