import { useCallback, useEffect, useRef, useState } from 'react';
import { Admin } from './admin.tsx';
import { call } from './api.ts';
import { Create } from './create.tsx';
import { Mark } from './mark.tsx';
import { SignIn } from './sign-in.tsx';
import { STATUS, isOpen, type Job, type Me } from './types.ts';
import { Videos } from './videos.tsx';

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const refresh = useCallback(() => call<Me>('/me').then(setMe, () => setMe(null)), []);
  useEffect(() => { void refresh(); }, [refresh]);
  if (me === undefined) return null;
  return me ? <Studio me={me} refresh={refresh} /> : <SignIn done={refresh} />;
}

function Studio({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [said, setSaid] = useState('');
  const known = useRef<Job[]>([]);
  const load = useCallback(async () => {
    const { jobs } = await call<{ jobs: Job[] }>('/jobs');
    // Announce finished videos to screen readers.
    const finished = jobs.find((job) => !isOpen(job) && known.current.some((old) => old.id === job.id && isOpen(old)));
    if (finished) setSaid(`${finished.product}: ${STATUS[finished.status]}`);
    known.current = jobs;
    setJobs(jobs);
    await refresh();
  }, [refresh]);

  useEffect(() => { void load().catch(() => {}); }, [load]);
  const open = jobs?.filter(isOpen).length ?? 0;
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => void load().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [open, load]);

  async function created() {
    await load();
    document.getElementById('videos')?.scrollIntoView();
  }

  return (
    <>
      <header>
        <p className="brand"><Mark />Retake</p>
        {open > 0 && <a className="busy" href="#videos">{open} in progress</a>}
        <p className="credits"><b>{me.available}</b> credits{me.reserved > 0 && <span>, {me.reserved} on hold</span>}</p>
        <p className="who">{me.email}</p>
        <button className="text" onClick={() => call('/logout', { method: 'POST' }).then(refresh)}>Sign out</button>
      </header>
      <main className="studio">
        <Create me={me} created={created} />
        <Videos jobs={jobs} />
        {me.role === 'admin' && <Admin />}
      </main>
      <p role="status" className="hidden">{said}</p>
    </>
  );
}
