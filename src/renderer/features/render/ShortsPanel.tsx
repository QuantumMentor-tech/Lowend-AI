import { useMemo, useState } from 'react';
import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';
import { buildShortsPlan } from '../../../core/editor/timeline';
import type { ShortClipCount } from '../../../shared/editor';

const FIELD =
  'mt-1 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text';

export default function ShortsPanel({ projectTitle }: { projectTitle: string }) {
  const [count, setCount] = useState<ShortClipCount>(3);
  const [title, setTitle] = useState(projectTitle || 'Shorts');
  const [description, setDescription] = useState('');
  const [hashtags, setHashtags] = useState('#shorts #drama');
  const plan = useMemo(() => buildShortsPlan(title, description, hashtags, count), [title, description, hashtags, count]);

  const exportAll = () => {
    const text = plan.items
      .map((item) => `${item.title}\n${item.description}\n${item.hashtags.join(' ')}`)
      .join('\n\n---\n\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title || 'shorts'}-${count}-clips.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>Shorts maker</CardTitle>
          <p className="mt-1 text-xs text-text-muted">
            Vertical 9:16 clips with a title, description and hashtags for each.
          </p>
        </div>
        <select
          className="rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface"
          value={count}
          onChange={(event) => setCount(Number(event.target.value) as ShortClipCount)}
          data-testid="shorts-count"
        >
          {[3, 5, 7, 10].map((value) => <option key={value} value={value}>{value} clips</option>)}
        </select>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <label className="text-[11px] uppercase text-text-muted">Title
          <input className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="text-[11px] uppercase text-text-muted">Description
          <input className={FIELD} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="text-[11px] uppercase text-text-muted">Hashtags
          <input className={FIELD} value={hashtags} onChange={(e) => setHashtags(e.target.value)} />
        </label>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {plan.items.map((item) => (
          <div key={item.index} className="rounded-lg border border-border p-2 text-xs dark:border-border">
            <p className="font-medium">{item.title}</p>
            <p className="mt-1 text-text-muted">{item.description || 'No description yet.'}</p>
            <p className="mt-1 text-primary dark:text-primary">{item.hashtags.join(' ')}</p>
          </div>
        ))}
      </div>
      <Button className="mt-3" onClick={exportAll}>Export every Short</Button>
    </Card>
  );
}
