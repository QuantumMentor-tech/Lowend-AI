import { useEffect, useMemo, useState } from 'react';
import type { NoticeCategory, NoticeEntry } from '../../shared/compliance';
import type { ModelItem } from '../../shared/models';
import { getApi } from '../lib/bridge';
import { Card, CardTitle } from '../components/Page';
import Button from '../components/Button';

const CATEGORY_LABEL: Record<NoticeCategory, string> = {
  library: 'Library',
  model: 'Model',
  bundled_asset: 'Bundled asset',
};

export default function LicensesPanel() {
  const [entries, setEntries] = useState<NoticeEntry[]>([]);
  const [noticesText, setNoticesText] = useState('');
  const [models, setModels] = useState<ModelItem[]>([]);
  const [filter, setFilter] = useState<NoticeCategory | 'all'>('all');
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    const api = getApi();
    void api.compliance
      .notices()
      .then((res) => {
        setEntries(res.entries ?? []);
        setNoticesText(res.text ?? '');
      })
      .catch(() => {
        setEntries([]);
      });
    void api.models
      .snapshot()
      .then((snap) => setModels(snap.catalog.items))
      .catch(() => setModels([]));
  }, []);

  const rows = useMemo(() => {
    const base = [...entries];
    const seen = new Set(base.map((e) => `${e.category}:${e.name.toLowerCase()}`));
    for (const m of models) {
      const key = `model:${m.name.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        base.push({
          category: 'model',
          name: m.name,
          license: m.license ?? 'See source',
          source: m.source ?? 'catalog',
        });
      }
    }
    return filter === 'all' ? base : base.filter((r) => r.category === filter);
  }, [entries, models, filter]);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Third-party licences</CardTitle>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'library', 'model', 'bundled_asset'] as const).map((cat) => (
            <Button
              key={cat}
              variant={filter === cat ? 'primary' : 'ghost'}
              onClick={() => setFilter(cat)}
            >
              {cat === 'all' ? 'All' : CATEGORY_LABEL[cat]}
            </Button>
          ))}
          {noticesText && (
            <Button variant="ghost" onClick={() => setShowRaw((v) => !v)}>
              {showRaw ? 'Hide notices text' : 'View THIRD_PARTY_NOTICES.txt'}
            </Button>
          )}
        </div>
      </div>

      <p className="mt-1 text-xs text-text-muted">
        Libraries, AI models, and bundled assets generated from the dependency scan and model catalog. Also shipped as{' '}
        <code>THIRD_PARTY_NOTICES.txt</code> in the installer.
      </p>

      {showRaw && noticesText ? (
        <pre
          data-testid="licenses-raw-notices"
          className="mt-3 max-h-64 overflow-auto rounded-lg border border-border bg-surface p-3 text-[11px] text-text-muted"
        >
          {noticesText}
        </pre>
      ) : (
        <div className="mt-3 max-h-72 overflow-auto">
          <table className="w-full text-left text-xs" data-testid="licenses-table">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-1.5 pr-3">Component</th>
                <th className="py-1.5 pr-3">Kind</th>
                <th className="py-1.5 pr-3">Licence</th>
                <th className="py-1.5">Source</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={`${r.category}-${r.name}-${idx}`} className="border-b border-border/50">
                  <td className="py-1.5 pr-3 text-text">
                    {r.name}
                    {r.version ? <span className="ml-1 text-text-muted">v{r.version}</span> : null}
                  </td>
                  <td className="py-1.5 pr-3 text-text-muted">{CATEGORY_LABEL[r.category]}</td>
                  <td className="py-1.5 pr-3 text-text-muted">{r.license}</td>
                  <td className="py-1.5 break-all text-text-muted">{r.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
