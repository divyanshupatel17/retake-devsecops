import { useState, type FormEvent } from 'react';
import { call, explain, solve } from './api.ts';
import { Mark } from './mark.tsx';
import { Scene } from './scene.tsx';

const WALL = [
  ['Slow push in, golden hour', 'Audio'], ['Shelf pan, morning window', 'Stationery'], ['Turntable, shop display', 'Footwear'],
  ['Top-down, hard noon sun', 'Fitness'], ['Hand reveal, soft studio', 'Skincare'], ['Side dolly, night street', 'Bags'],
  ['Before and after, white cyclorama', 'Kitchen'], ['Unboxing, rain on glass', 'Toys'], ['Three quick cuts, overcast', 'Garden'],
] as const;

export function SignIn({ done }: { done: () => Promise<void> }) {
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const account = { email: form.get('email'), password: form.get('password') };
    setBusy(true); setError('');
    try {
      if (fresh) await call('/signup', { json: { ...account, answer: await solve(await call('/challenge')) } });
      else await call('/login', { json: account });
      await done();
    } catch (problem) { setError(explain(problem)); setBusy(false); }
  }

  return (
    <main className="welcome">
      <div className="welcome-form">
        <p className="brand"><Mark />Retake</p>
        <div>
          <h1>Pay only for the take that works</h1>
          <p className="lead">Choose a camera move and a light, add your product, and get a short vertical ad. If it fails, your credits come back.</p>
        </div>
        <form onSubmit={submit}>
          <label className="field">Email<input name="email" type="email" autoComplete="email" required /></label>
          <label className="field">Password<input name="password" type="password" minLength={10} autoComplete={fresh ? 'new-password' : 'current-password'} required /></label>
          {fresh && <p className="hint">10 characters or more.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'One moment' : fresh ? 'Create account' : 'Sign in'}</button>
        </form>
        <button className="text" onClick={() => { setFresh(!fresh); setError(''); }}>{fresh ? 'I have an account' : 'Create an account with 20 free credits'}</button>
        <p className="hint foot">Fictional demo app. All data is made up.</p>
      </div>
      <div className="wall">{WALL.map(([title, category]) => <div className="frame" key={title}><Scene title={title} category={category} play /></div>)}</div>
    </main>
  );
}
