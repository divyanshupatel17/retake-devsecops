import { useEffect, useState } from 'react';
import { call, explain } from './api.ts';
import { STATUS, type AdminJob } from './types.ts';

export function Admin() {
  const [jobs, setJobs] = useState<AdminJob[]>([]);
  const [note, setNote] = useState('');
  const load = () => call<{ jobs: AdminJob[] }>('/admin/jobs').then((page) => setJobs(page.jobs), (problem) => setNote(explain(problem)));
  const refund = (id: string) => call<{ refunded: number }>(`/admin/jobs/${id}/refund`, { json: { reason: 'Refunded by support' } })
    .then(({ refunded }) => setNote(refunded ? `${refunded} credits returned.` : 'This job was already refunded.'), (problem) => setNote(explain(problem)));
  useEffect(() => { void load(); }, []);
  return (
    <section className="admin" aria-labelledby="all">
      <h2 id="all">All jobs</h2>
      <p className="hint">Admin only. Every view and refund is recorded.</p>
      <p role="status" className="note">{note}</p>
      <div className="scroll"><table>
        <thead><tr><th>Person</th><th>Template</th><th>Status</th><th className="number">Tries</th><th className="number">Credits</th><th><span className="hidden">Action</span></th></tr></thead>
        <tbody>{jobs.map((job) => (
          <tr key={job.id} className={job.status}><td>{job.email}</td><td>{job.template_slug}</td><td><span className="status">{STATUS[job.status]}</span></td><td className="number">{job.attempts}</td><td className="number">{job.cost}</td>
            <td>{job.status === 'succeeded' && <button className="text" onClick={() => refund(job.id)}>Refund</button>}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}
