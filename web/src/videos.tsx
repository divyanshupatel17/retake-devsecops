import { useEffect, useRef, useState } from 'react';
import { Scene } from './scene.tsx';
import { STATUS, isOpen, type Job } from './types.ts';

const FIRST = 6;

export function Videos({ jobs }: { jobs: Job[] | null }) {
  const [all, setAll] = useState(false);
  const [playing, setPlaying] = useState<Job | null>(null);
  const [now, setNow] = useState(Date.now);
  const open = jobs?.some(isOpen) ?? false;
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);

  const visible = all ? jobs : jobs?.slice(0, FIRST);
  return (
    <section className="videos" id="videos" aria-labelledby="videos-title">
      <h2 id="videos-title">Your videos</h2>
      {jobs?.length === 0 && <p className="nothing">Nothing here yet. A video takes 30 to 90 seconds, and you can close this page while it runs.</p>}
      <ul>{visible?.map((job) => <Row key={job.id} job={job} now={now} watch={() => setPlaying(job)} />)}</ul>
      {jobs && jobs.length > FIRST && <button className="secondary" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `See all ${jobs.length}`}</button>}
      {playing && <Player job={playing} close={() => setPlaying(null)} />}
    </section>
  );
}

const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const when = (date: string) => new Date(date).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Row({ job, now, watch }: { job: Job; now: number; watch: () => void }) {
  const open = isOpen(job);
  const money = job.status === 'succeeded' ? `${job.cost} credits` : job.status === 'failed' ? '0 credits' : `${job.cost} credits on hold`;
  return (
    <li className={job.status}>
      <div className="frame"><Scene title={job.template} category={job.category} play={job.status === 'running'} /></div>
      <div className="what">
        <b>{job.product}</b>
        <span>{job.template}</span>
        {job.message && <span className="error">{job.message}</span>}
        {open && <span className="bar" role="progressbar" aria-label={`Generating ${job.product}`} />}
      </div>
      <div className="facts"><span>{money}</span><span>{open ? `${clock(now - Date.parse(job.created_at))} so far, usually under 1:30` : when(job.created_at)}{job.attempts > 1 && `, try ${job.attempts}`}</span></div>
      <span className="status">{STATUS[job.status]}</span>
      {job.status === 'succeeded' ? <button className="secondary" onClick={watch} aria-label={`Watch ${job.product}`}>Watch</button> : <span className="no-action" />}
    </li>
  );
}

function Player({ job, close }: { job: Job; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const source = `/api/jobs/${job.id}/video`;
  return (
    <dialog ref={dialog} onClose={close} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }} aria-labelledby="player-title">
      <div className="player">
        <video src={source} controls autoPlay loop playsInline />
        <div>
          <h2 id="player-title">{job.product}</h2>
          <p>{job.template}</p>
          <p className="hint">No AI model runs in this demo, so every video is this sample clip.</p>
          <a className="primary" href={source} download={`${job.product}.mp4`}>Download</a>
          <button className="secondary" onClick={() => dialog.current?.close()}>Close</button>
        </div>
      </div>
    </dialog>
  );
}
