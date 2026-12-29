import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { call, explain } from './api.ts';
import { Scene } from './scene.tsx';
import type { Me, Template } from './types.ts';

const STEP = 12;
const PHOTO_MAX = 2 * 1024 * 1024;

export function Create({ me, created }: { me: Me; created: () => Promise<void> }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [shown, setShown] = useState(STEP);
  const [picked, setPicked] = useState<Template | null>(null);
  const [product, setProduct] = useState('');
  const [photo, setPhoto] = useState<{ name: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // Reused until success, so a double click or retry never creates a second job.
  const key = useRef(crypto.randomUUID());

  const fetchPage = useCallback(async (after: number) => {
    const page = await call<{ templates: Template[]; next: number | null }>(`/templates?after=${after}`);
    setTemplates((old) => (after ? [...old, ...page.templates] : page.templates));
    setNext(page.next);
    if (!after) setPicked(page.templates[0] ?? null);
  }, []);
  useEffect(() => { void fetchPage(0).catch((problem) => setError(explain(problem))); }, [fetchPage]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  function more() {
    const wanted = shown + STEP;
    if (wanted < templates.length || next === null) return setShown(wanted);
    fetchPage(next).then(() => setShown(wanted), (problem) => setError(explain(problem)));
  }

  function removePhoto() {
    if (file.current) file.current.value = '';
    setPhoto(null);
  }

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    setError('');
    if (!chosen) return setPhoto(null);
    if (chosen.size > PHOTO_MAX) { removePhoto(); return setError('The photo must be smaller than 2 MB.'); }
    setPhoto({ name: chosen.name, url: URL.createObjectURL(chosen) });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!picked) return;
    setBusy(true); setError('');
    try {
      const chosen = file.current?.files?.[0];
      const upload = chosen ? await call<{ id: string }>('/uploads', { file: chosen }) : null;
      await call('/generate', { key: key.current, json: { template: picked.slug, product, upload_id: upload?.id } });
      key.current = crypto.randomUUID();
      setProduct(''); removePhoto();
      await created();
    } catch (problem) { setError(explain(problem)); }
    setBusy(false);
  }

  const short = picked !== null && picked.cost > me.available;
  return (
    <form className="create" onSubmit={submit}>
      <div className="setup">
        <h1>New video</h1>
        <div className="product">
          <label className="field">Product name<input name="product" maxLength={80} placeholder="Oak desk lamp" value={product} onChange={(event) => setProduct(event.target.value)} required /></label>
          <div className="field">
            <label htmlFor="photo">Photo <span className="hint">optional</span></label>
            <div className={photo ? 'drop has' : 'drop'}>
              <input ref={file} id="photo" type="file" accept="image/png,image/jpeg,image/webp" onChange={choosePhoto} />
              {photo ? <><img src={photo.url} alt="" /><span className="name">{photo.name}</span><button type="button" className="text" onClick={removePhoto}>Remove</button></>
                : <span>Choose or drop a photo <span className="hint">up to 2 MB</span></span>}
            </div>
          </div>
        </div>
        <fieldset>
          <legend>Pick a shot</legend>
          <div className="gallery">
            {templates.length === 0 && !error && Array.from({ length: STEP }, (_, i) => <div key={i} className="card"><div className="frame empty" /></div>)}
            {templates.slice(0, shown).map((template) => <Card key={template.slug} template={template} on={picked?.slug === template.slug} pick={() => setPicked(template)} />)}
          </div>
          {(next !== null || shown < templates.length) && <button type="button" className="secondary" onClick={more}>Show more</button>}
        </fieldset>
      </div>

      <aside className="stage" aria-label="Preview and price">
        <div className="frame">
          {picked && <Scene key={picked.slug} title={picked.title} category={picked.category} photo={photo?.url} play />}
          {product && <p className="caption">{product}</p>}
        </div>
        <div className="summary">
          <p className="picked"><b>{picked?.title.split(', ')[0] ?? 'Loading'}</b><span>{picked && `${detail(picked)}`}</span></p>
          <dl>
            <div><dt>You have</dt><dd>{me.available}</dd></div>
            <div><dt>This video</dt><dd>{picked?.cost ?? 0}</dd></div>
            <div className="left"><dt>Left after</dt><dd>{Math.max(0, me.available - (picked?.cost ?? 0))}</dd></div>
          </dl>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy || !picked || short}>{busy ? 'Sending' : `Generate video for ${picked?.cost ?? 0} credits`}</button>
          <p className="hint">{short ? 'You do not have enough credits for this template. Pick a cheaper one.' : 'Credits are only on hold until the video is ready. If it fails, they come back.'}</p>
        </div>
      </aside>
    </form>
  );
}

const detail = ({ title, category, description }: Template) => category === 'Demo' ? description : `${category}, ${title.split(', ')[1]}`;

function Card({ template, on, pick }: { template: Template; on: boolean; pick: () => void }) {
  return (
    <label className="card">
      <input type="radio" name="template" checked={on} onChange={pick} />
      <span className="frame"><Scene title={template.title} category={template.category} /></span>
      <span className="about"><b>{template.category === 'Demo' ? template.title : template.title.split(', ')[0]}</b><span>{detail(template)}</span><span className="cost">{template.cost} credits</span></span>
    </label>
  );
}
