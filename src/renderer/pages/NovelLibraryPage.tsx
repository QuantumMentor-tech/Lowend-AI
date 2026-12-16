import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NovelChapter, NovelExportFormat, NovelVersion } from '../../shared/libraries';
import { getApi } from '../lib/bridge';
import { PageHeader, Card, CardTitle } from '../components/Page';
import Button from '../components/Button';

const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-2 text-sm dark:border-border dark:bg-surface dark:text-text';

export interface NovelLibraryPageProps {
  onOpenInScriptPipeline?(chapter: NovelChapter): void;
}

export default function NovelLibraryPage({ onOpenInScriptPipeline }: NovelLibraryPageProps) {
  const api = getApi();
  const [chapters, setChapters] = useState<NovelChapter[]>([]);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<NovelVersion[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Form state
  const [projectId, setProjectId] = useState('novel-proj-1');
  const [projectTitle, setProjectTitle] = useState('Untitled Novel');
  const [seasonNumber, setSeasonNumber] = useState(1);
  const [chapterNumber, setChapterNumber] = useState(1);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [audioPath, setAudioPath] = useState<string | null>(null);

  const load = useCallback(async () => {
    const list = await api.novels.list({ query: query.trim() || undefined });
    setChapters(list);
  }, [api, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    const projects = new Map<string, { title: string; seasons: Map<number, NovelChapter[]> }>();
    for (const ch of chapters) {
      const p = projects.get(ch.projectId) ?? {
        title: ch.projectTitle || ch.projectId,
        seasons: new Map<number, NovelChapter[]>(),
      };
      const list = p.seasons.get(ch.seasonNumber) ?? [];
      list.push(ch);
      p.seasons.set(ch.seasonNumber, list);
      projects.set(ch.projectId, p);
    }
    return projects;
  }, [chapters]);

  const selectChapter = async (ch: NovelChapter) => {
    setSelectedId(ch.id);
    setProjectId(ch.projectId);
    setProjectTitle(ch.projectTitle);
    setSeasonNumber(ch.seasonNumber);
    setChapterNumber(ch.chapterNumber);
    setTitle(ch.title);
    setText(ch.text);
    setAudioPath(ch.audioPath);
    setError(null);
    setStatus(null);
    const hist = await api.novels.versions(ch.id);
    setVersions(hist);
  };

  const resetForm = () => {
    setSelectedId(null);
    setTitle('');
    setText('');
    setAudioPath(null);
    setVersions([]);
    setError(null);
    setStatus(null);
  };

  const save = async (regenerate = false) => {
    setError(null);
    setStatus(null);
    if (!title.trim()) {
      setError('Chapter / Episode title is required.');
      return;
    }
    const res = await api.novels.save({
      id: selectedId ?? undefined,
      projectId: projectId.trim() || 'novel-proj-1',
      projectTitle: projectTitle.trim() || 'Untitled Novel',
      seasonNumber,
      chapterNumber,
      title: title.trim(),
      text,
      regenerate,
      note: regenerate ? 'Regenerated (kept old version)' : undefined,
    });
    if (!res.ok || !res.chapter) {
      setError(res.error ?? 'Could not save chapter.');
      return;
    }
    setStatus(`Saved "${res.chapter.title}" (v${res.chapter.version}).`);
    await selectChapter(res.chapter);
    await load();
  };

  const narrate = async () => {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.novels.narrate({ chapterId: selectedId });
      if (!res.ok || !res.chapter) {
        setError(res.error ?? 'Narration failed.');
      } else {
        setStatus(`Narrated audio saved (v${res.chapter.version}).`);
        await selectChapter(res.chapter);
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const restore = async (version: number) => {
    if (!selectedId) return;
    const res = await api.novels.restore({ chapterId: selectedId, version });
    if (res.ok && res.chapter) {
      setStatus(`Restored v${version}.`);
      await selectChapter(res.chapter);
      await load();
    }
  };

  const exportAs = async (format: NovelExportFormat) => {
    if (!selectedId) return;
    const res = await api.novels.exportChapter({ chapterId: selectedId, format });
    if (!res.ok || !res.result) {
      setError(res.error ?? `Export to .${format} failed.`);
      return;
    }
    setStatus(`Exported .${format} (${res.result.bytes} bytes) → ${res.result.path}`);
  };

  const remove = async (id: string) => {
    await api.novels.remove(id);
    if (selectedId === id) resetForm();
    await load();
  };

  const selectedChapter = chapters.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Novel Library"
          lede="Organize Project > Season > Chapter/Episode prose with narrated audio, version history, Script/Scene pipeline handoff, and .docx / .pdf / .txt export."
        />
        <Button variant="primary" onClick={resetForm}>
          New Chapter / Episode
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Search Novel Library"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search project, season, chapter, or prose..."
          className="w-80 rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text"
        />
      </div>

      <div className="studio-voice">
        <div className="studio-pin space-y-3">
          <div className="studio-section-header"><CardTitle>Chapters and episodes</CardTitle></div>
          {grouped.size === 0 ? (
            <Card>
              <p className="text-sm text-text-muted">No chapters or episodes found.</p>
            </Card>
          ) : (
            Array.from(grouped.entries()).map(([pid, proj]) => (
              <Card key={pid}>
                <div className="text-sm font-semibold">{proj.title}</div>
                <div className="mt-2 space-y-2">
                  {Array.from(proj.seasons.entries()).map(([seasonNum, list]) => (
                    <div key={seasonNum} className="space-y-1">
                      <div className="text-xs font-medium text-text-muted">
                        Season {seasonNum}
                      </div>
                      {list.map((ch) => (
                        <div
                          key={ch.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => void selectChapter(ch)}
                          onKeyDown={(e) => e.key === 'Enter' && void selectChapter(ch)}
                          className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${
                            selectedId === ch.id
                              ? 'border-primary bg-primary/5'
                              : 'border-border/70 hover:border-primary/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              Ch/Ep {ch.chapterNumber}: {ch.title}
                            </div>
                            <div className="text-[11px] text-text-muted">
                              v{ch.version} · {ch.audioPath ? 'Audio ready' : 'No audio'}
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              void remove(ch.id);
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </Card>
            ))
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardTitle>{selectedId ? 'Edit Chapter / Episode' : 'New Chapter / Episode'}</CardTitle>
            {error && <p className="mt-2 text-xs text-danger">{error}</p>}
            {status && <p className="mt-2 text-xs text-success">{status}</p>}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium">
                Project Title
                <input
                  className={`${FIELD} mt-1`}
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                />
              </label>
              <label className="block text-xs font-medium">
                Project ID
                <input
                  className={`${FIELD} mt-1 font-mono`}
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                />
              </label>
              <label className="block text-xs font-medium">
                Season #
                <input
                  type="number"
                  min={1}
                  className={`${FIELD} mt-1`}
                  value={seasonNumber}
                  onChange={(e) => setSeasonNumber(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
              <label className="block text-xs font-medium">
                Chapter / Episode #
                <input
                  type="number"
                  min={1}
                  className={`${FIELD} mt-1`}
                  value={chapterNumber}
                  onChange={(e) => setChapterNumber(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
            </div>

            <label className="mt-3 block text-xs font-medium">
              Title
              <input
                className={`${FIELD} mt-1`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Chapter 1: The Lantern Gate"
              />
            </label>

            <label className="mt-3 block text-xs font-medium">
              Chapter / Episode Text
              <textarea
                className={`${FIELD} mt-1`}
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write or paste chapter prose..."
              />
            </label>

            {audioPath && (
              <div className="mt-2 rounded-lg border border-border/70 px-3 py-2 text-xs text-text-muted">
                Narrated audio: <code>{audioPath}</code>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => void save(false)}>Save</Button>
              {selectedId && (
                <>
                  <Button variant="default" onClick={() => void save(true)}>
                    Regenerate (Keep Old Version)
                  </Button>
                  <Button variant="default" disabled={busy} onClick={() => void narrate()}>
                    {busy ? 'Narrating…' : 'Narrate Audio'}
                  </Button>
                  {selectedChapter && onOpenInScriptPipeline && (
                    <Button
                      variant="default"
                      onClick={() => onOpenInScriptPipeline(selectedChapter)}
                    >
                      Open in Script/Scene pipeline
                    </Button>
                  )}
                </>
              )}
            </div>

            {selectedId && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                <span className="text-xs font-medium text-text-muted">Export:</span>
                <Button variant="ghost" onClick={() => void exportAs('docx')}>
                  .docx
                </Button>
                <Button variant="ghost" onClick={() => void exportAs('pdf')}>
                  .pdf
                </Button>
                <Button variant="ghost" onClick={() => void exportAs('txt')}>
                  .txt
                </Button>
              </div>
            )}
          </Card>

          {versions.length > 0 && (
            <Card>
              <CardTitle>Version History</CardTitle>
              <div className="mt-3 space-y-2">
                {versions.map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded-lg border border-border/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold">v{v.version}</span> · {v.title} ·{' '}
                      <span className="text-text-muted">{v.note}</span>
                      {v.audioPath && <span className="ml-1 text-text-muted">· audio</span>}
                    </div>
                    <Button variant="ghost" onClick={() => void restore(v.version)}>
                      Restore
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
