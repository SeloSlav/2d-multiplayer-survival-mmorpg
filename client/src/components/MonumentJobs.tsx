import { useEffect, useRef, useState } from 'react';
import type { DbConnection } from '../generated';
import type { MonumentJob, Player } from '../generated/types';
import { useGameConnection } from '../contexts/GameConnectionContext';
import { monumentJobStatus, nearestMonumentContact, OPEN_MONUMENT_CONTACT, useMonumentJobs } from '../engine/runtime/monumentJobs';
import './monumentJobs.css';

export function MonumentContactOverlay({ connection, player, hidden, competingTargetDistance }: {
  connection: DbConnection | null;
  player?: Player | null;
  hidden: boolean;
  competingTargetDistance?: number;
}) {
  const { npcs, progress } = useMonumentJobs(connection);
  const [contactId, setContactId] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const nearest = hidden ? undefined : nearestMonumentContact(npcs.values(), player);
  const keyboardContact = nearest && nearestMonumentContact([nearest], player, competingTargetDistance);
  const candidate = contactId ? npcs.get(contactId) : undefined;
  const contact = !hidden && candidate && nearestMonumentContact([candidate], player);

  function open(id: string) {
    setError('');
    setContactId(id);
  }

  useEffect(() => {
    function onTalk(event: Event) {
      const id = (event as CustomEvent<string>).detail;
      if (id === nearest?.id) open(id);
    }
    window.addEventListener(OPEN_MONUMENT_CONTACT, onTalk);
    return () => window.removeEventListener(OPEN_MONUMENT_CONTACT, onTalk);
  }, [nearest?.id]);

  useEffect(() => {
    if (contact) {
      if (!dialog.current?.open) dialog.current?.showModal();
    } else if (contactId) {
      setContactId(null);
    }
  }, [contact, contactId]);

  async function act(job: MonumentJob) {
    if (!connection || !contact || pending) return;
    setPending(job.id);
    setError('');
    const args = { npcId: contact.id, jobId: job.id };
    try {
      if (progress.has(job.id)) await connection.reducers.claimMonumentJob(args);
      else await connection.reducers.acceptMonumentJob(args);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPending(null);
    }
  }

  return <>
    {nearest && !contact && <button className="monument-contact-prompt" onClick={() => open(nearest.id)}>
      {keyboardContact && <kbd>E</kbd>} Talk to {nearest.name}
    </button>}
    {contact && <dialog ref={dialog} className="monument-dialogue" data-monument-dialogue aria-labelledby="monument-contact-name"
      onClose={() => setContactId(null)}>
      <header className="monument-contact-header">
        <div>
          <div className="monument-contact-role">{contact.role} · {contact.landmark}</div>
          <h2 id="monument-contact-name">{contact.name}</h2>
        </div>
        <button type="button" onClick={() => dialog.current?.close()} aria-label="Close dialogue">✕</button>
      </header>
      <p className="monument-contact-greeting">{contact.greeting}</p>
      <div className="monument-job-list">
        {contact.jobs.map(job => {
          const row = progress.get(job.id);
          const ready = row && !row.claimed && row.count >= job.count;
          return <article className="monument-job" key={job.id}>
            <header><h3>{job.title}</h3><span>{monumentJobStatus(job, row)}</span></header>
            <p>{job.brief}</p>
            <div className="monument-job-requirement">{job.requirement}</div>
            <div className="monument-job-footer">
              <span>{job.xp.toString()} XP · {job.shards.toString()} Memory Shards</span>
              {(!row || ready) && <button type="button" disabled={pending !== null} onClick={() => void act(job)}>
                {pending === job.id ? 'Working…' : ready ? 'Collect reward' : 'Accept job'}
              </button>}
            </div>
          </article>;
        })}
      </div>
      {error && <p className="monument-job-error" role="alert">{error}</p>}
    </dialog>}
  </>;
}

export function MonumentJobJournal() {
  const { connection } = useGameConnection();
  const { npcs, progress } = useMonumentJobs(connection);
  if (!npcs.size) return <p>Village contacts will appear here when the world loads.</p>;
  return <div className="monument-job-list monument-job-journal">
    {Array.from(npcs.values(), npc => <article className="monument-job" key={npc.id}>
      <header><h3>{npc.landmark}</h3><span>{npc.name}</span></header>
      {npc.jobs.map(job => <div className="monument-journal-entry" key={job.id}>
        <strong>{job.title}</strong>
        <span>{job.requirement}</span>
        <span>{monumentJobStatus(job, progress.get(job.id))}</span>
      </div>)}
    </article>)}
  </div>;
}
