import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CONSISTENCY_TYPES,
  type ConsistencyEntity,
  type ConsistencyEntityType,
  type ConsistencyScope,
  type ConsistencyVersion,
} from '../../shared/libraries';
import { getApi } from '../lib/bridge';
import { PageHeader, Card, CardTitle } from '../components/Page';
import Button from '../components/Button';
import PromptTagLinter from '../components/PromptTagLinter';

const TYPE_LABEL: Record<ConsistencyEntityType, string> = {
  character: 'Character',
  voice: 'Voice',
  building: 'Building',
  place: 'Place',
  object: 'Object',
  tool: 'Tool',
};

const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-2 text-sm dark:border-border dark:bg-surface dark:text-text';

export interface ConsistencyLibraryPageProps {
  projectId: string;
}

export default function ConsistencyLibraryPage({ projectId }: ConsistencyLibraryPageProps) {
  const api = getApi();
  const [entities, setEntities] = useState<ConsistencyEntity[]>([]);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<ConsistencyEntityType | 'all'>('all');
  const [scopeFilter, setScopeFilter] = useState<ConsistencyScope | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<ConsistencyVersion[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [firstRunVoiceConsent, setFirstRunVoiceConsent] = useState(false);
  const [perUseVoiceConsent, setPerUseVoiceConsent] = useState(false);

  useEffect(() => {
    void api.settings
      .get()
      .then((s) => setFirstRunVoiceConsent(Boolean(s.settings.voiceCloningConsent?.firstRunAccepted)))
      .catch(() => undefined);
  }, [api]);

  // Form state
  const [type, setType] = useState<ConsistencyEntityType>('character');
  const [scope, setScope] = useState<ConsistencyScope>('project');
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [aliasesText, setAliasesText] = useState('');
  const [prompt, setPrompt] = useState('');
  const [imagesText, setImagesText] = useState('');
  const [sheetPath, setSheetPath] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [voicePrompt, setVoicePrompt] = useState('');
  const [voiceAudioPath, setVoiceAudioPath] = useState('');
  const [importJson, setImportJson] = useState('');
  const [showImport, setShowImport] = useState(false);

  const load = useCallback(async () => {
    const list = await api.consistency.list({
      scope: scopeFilter,
      projectId: scopeFilter === 'global' ? undefined : projectId,
      type: typeFilter,
      query: query.trim() || undefined,
    });
    setEntities(list);
  }, [api, projectId, scopeFilter, typeFilter, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const voiceEntities = useMemo(
    () => entities.filter((e) => e.type === 'voice'),
    [entities],
  );

  const selectEntity = async (entity: ConsistencyEntity) => {
    setSelectedId(entity.id);
    setType(entity.type);
    setScope(entity.scope);
    setName(entity.name);
    setTag(entity.tag);
    setAliasesText(entity.aliases.join(', '));
    setPrompt(entity.prompt);
    setImagesText(entity.images.join('\n'));
    setSheetPath(entity.sheetPath ?? '');
    setVoiceId(entity.voiceId ?? '');
    setVoicePrompt(entity.voicePrompt);
    setVoiceAudioPath(entity.voiceAudioPath ?? '');
    setError(null);
    setStatus(null);
    const hist = await api.consistency.versions(entity.id);
    setVersions(hist);
  };

  const resetForm = () => {
    setSelectedId(null);
    setName('');
    setTag('');
    setAliasesText('');
    setPrompt('');
    setImagesText('');
    setSheetPath('');
    setVoiceId('');
    setVoicePrompt('');
    setVoiceAudioPath('');
    setVersions([]);
    setError(null);
    setStatus(null);
  };

  const save = async () => {
    setError(null);
    setStatus(null);
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    if (type === 'character' && voiceAudioPath.trim() && (!firstRunVoiceConsent || !perUseVoiceConsent)) {
      setError('Accept both first-run and per-use voice cloning consent before saving a reference voice sample.');
      return;
    }
    const aliases = aliasesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const images = imagesText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await api.consistency.save({
      id: selectedId ?? undefined,
      type,
      scope,
      projectId: scope === 'project' ? projectId : null,
      name: name.trim(),
      tag: tag.trim() || name.trim(),
      aliases,
      prompt,
      images,
      sheetPath: type === 'character' ? sheetPath.trim() || null : null,
      voiceId: type === 'character' ? voiceId || null : null,
      voicePrompt: type === 'character' ? voicePrompt : '',
      voiceAudioPath: type === 'character' ? voiceAudioPath.trim() || null : null,
    });
    if (!res.ok || !res.entity) {
      setError(res.error ?? 'Could not save entity.');
      return;
    }
    setStatus(`Saved ${res.entity.tag} (v${res.entity.version}).`);
    await selectEntity(res.entity);
    await load();
  };

  const copyToScope = async (targetScope: ConsistencyScope) => {
    if (!selectedId) return;
    const res = await api.consistency.copyToScope({
      id: selectedId,
      scope: targetScope,
      projectId: targetScope === 'project' ? projectId : null,
    });
    if (!res.ok || !res.entity) {
      setError(res.error ?? 'Could not copy entity.');
      return;
    }
    setStatus(
      targetScope === 'project'
        ? `Copied to Project as ${res.entity.tag} (linked to global).`
        : `Promoted to Global as ${res.entity.tag}.`,
    );
    await selectEntity(res.entity);
    await load();
  };

  const restore = async (version: number) => {
    if (!selectedId) return;
    const res = await api.consistency.restore({ entityId: selectedId, version });
    if (res.ok && res.entity) {
      setStatus(`Restored v${version}.`);
      await selectEntity(res.entity);
      await load();
    }
  };

  const remove = async (id: string) => {
    await api.consistency.remove(id);
    if (selectedId === id) resetForm();
    await load();
  };

  const pickFile = async (kind: 'image' | 'audio', target: 'sheet' | 'image' | 'voiceAudio') => {
    const res = await api.consistency.pickFile(kind);
    if (!res.ok || !res.path) return;
    if (target === 'sheet') setSheetPath(res.path);
    else if (target === 'voiceAudio') setVoiceAudioPath(res.path);
    else setImagesText((prev) => (prev ? `${prev}\n${res.path}` : res.path!));
  };

  const handleExport = async () => {
    const bundle = await api.consistency.exportBundle({
      scope: scopeFilter,
      projectId: scopeFilter === 'global' ? undefined : projectId,
    });
    setImportJson(JSON.stringify(bundle, null, 2));
    setShowImport(true);
    setStatus(`Exported ${bundle.entities.length} entities to JSON.`);
  };

  const handleImport = async () => {
    try {
      const parsed = JSON.parse(importJson);
      const res = await api.consistency.importBundle({
        bundle: parsed,
        targetScope: scope,
        targetProjectId: scope === 'project' ? projectId : null,
      });
      setStatus(`Imported ${res.imported.length} entities (${res.skipped} skipped).`);
      setShowImport(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON bundle.');
    }
  };

  const selectedEntity = entities.find((e) => e.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Consistency Library"
          lede="Searchable library of Characters, Voices, Buildings, Places, Objects & Tools with rename-safe @tags, Project/Global scope, and version history."
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="default" onClick={() => void handleExport()}>
            Export JSON
          </Button>
          <Button variant="default" onClick={() => setShowImport((v) => !v)}>
            Import JSON
          </Button>
          <Button variant="primary" onClick={resetForm}>
            New Entity
          </Button>
        </div>
      </div>

      {showImport && (
        <Card>
          <CardTitle>Import / Export Consistency Bundle</CardTitle>
          <textarea
            className={`${FIELD} mt-3 font-mono text-xs`}
            rows={6}
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            placeholder="Paste exported JSON bundle here..."
          />
          <div className="mt-3 flex gap-2">
            <Button onClick={() => void handleImport()}>Import into {scope} scope</Button>
            <Button variant="ghost" onClick={() => setShowImport(false)}>
              Close
            </Button>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Search Consistency Library"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, @tag, alias, or prompt..."
          className="w-72 rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text"
        />
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${typeFilter === 'all' ? 'bg-primary text-primary-contrast' : 'bg-surface-raised text-text-muted'}`}
          >
            All
          </button>
          {CONSISTENCY_TYPES.map((tKey) => (
            <button
              key={tKey}
              type="button"
              onClick={() => setTypeFilter(tKey)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${typeFilter === tKey ? 'bg-primary text-primary-contrast' : 'bg-surface-raised text-text-muted'}`}
            >
              {TYPE_LABEL[tKey]}
            </button>
          ))}
        </div>
        <select
          aria-label="Filter scope"
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as ConsistencyScope | 'all')}
          className="rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs dark:border-border dark:bg-surface dark:text-text"
        >
          <option value="all">All scopes</option>
          <option value="project">Project</option>
          <option value="global">Global</option>
        </select>
      </div>

      <div className="studio-split">
        <div className="space-y-2">
          <div className="studio-section-header"><CardTitle>Reference library ({entities.length})</CardTitle></div>
          {entities.length === 0 ? (
            <Card>
              <p className="text-sm text-text-muted">No consistency entities match your search.</p>
            </Card>
          ) : (
            entities.map((entity) => (
              <div
                key={entity.id}
                role="button"
                tabIndex={0}
                onClick={() => void selectEntity(entity)}
                onKeyDown={(e) => e.key === 'Enter' && void selectEntity(entity)}
                className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                  selectedId === entity.id
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-white hover:border-primary/50 dark:border-border dark:bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{entity.name}</span>
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] text-primary">
                        {entity.tag}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                      <span>{TYPE_LABEL[entity.type]}</span>
                      <span>·</span>
                      <span>{entity.scope === 'global' ? 'Global' : 'Project'}</span>
                      <span>·</span>
                      <span>v{entity.version}</span>
                      {entity.sourceGlobalId && <span>· Linked to Global</span>}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      void remove(entity.id);
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="studio-pin space-y-4">
          <Card>
            <CardTitle>{selectedId ? 'Edit Consistency Entity' : 'New Consistency Entity'}</CardTitle>
            {error && <p className="mt-2 text-xs text-danger">{error}</p>}
            {status && <p className="mt-2 text-xs text-success">{status}</p>}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium">
                Type
                <select
                  className={`${FIELD} mt-1`}
                  value={type}
                  onChange={(e) => setType(e.target.value as ConsistencyEntityType)}
                >
                  {CONSISTENCY_TYPES.map((tKey) => (
                    <option key={tKey} value={tKey}>
                      {TYPE_LABEL[tKey]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium">
                Scope
                <select
                  className={`${FIELD} mt-1`}
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ConsistencyScope)}
                >
                  <option value="project">Project</option>
                  <option value="global">Global</option>
                </select>
              </label>
              <label className="block text-xs font-medium">
                Name
                <input
                  className={`${FIELD} mt-1`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Maya Chen"
                />
              </label>
              <label className="block text-xs font-medium">
                @tag Handle (rename-safe)
                <input
                  className={`${FIELD} mt-1 font-mono`}
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder="@maya_chen"
                />
              </label>
            </div>

            <label className="mt-3 block text-xs font-medium">
              Aliases (comma-separated)
              <input
                className={`${FIELD} mt-1 font-mono`}
                value={aliasesText}
                onChange={(e) => setAliasesText(e.target.value)}
                placeholder="@maya, @protagonist"
              />
            </label>

            <label className="mt-3 block text-xs font-medium">
              Consistency Prompt
              <textarea
                className={`${FIELD} mt-1`}
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Visual/style details, wardrobe, lighting, or @tag references..."
              />
            </label>
            <PromptTagLinter prompt={prompt} projectId={projectId} onRewrite={setPrompt} />

            {type === 'character' && (
              <div className="mt-4 space-y-3 rounded-lg border border-border/80 p-3">
                <div className="text-xs font-semibold">Character Sheet & Linked Voice Profile</div>
                <div className="flex items-end gap-2">
                  <label className="flex-1 text-xs font-medium">
                    Character Sheet Image
                    <input
                      className={`${FIELD} mt-1`}
                      value={sheetPath}
                      onChange={(e) => setSheetPath(e.target.value)}
                      placeholder="Path to character turnaround sheet"
                    />
                  </label>
                  <Button variant="default" onClick={() => void pickFile('image', 'sheet')}>
                    Browse
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium">
                    Linked Voice Entity
                    <select
                      className={`${FIELD} mt-1`}
                      value={voiceId}
                      onChange={(e) => setVoiceId(e.target.value)}
                    >
                      <option value="">None (inline profile)</option>
                      {voiceEntities.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.tag})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-end gap-2">
                    <label className="flex-1 text-xs font-medium">
                      Consistency Voice Audio
                      <input
                        className={`${FIELD} mt-1`}
                        value={voiceAudioPath}
                        onChange={(e) => setVoiceAudioPath(e.target.value)}
                        placeholder="Reference audio file"
                      />
                    </label>
                    <Button variant="default" onClick={() => void pickFile('audio', 'voiceAudio')}>
                      Browse
                    </Button>
                  </div>
                </div>
                <label className="block text-xs font-medium">
                  Voice Prompt / Style
                  <input
                    className={`${FIELD} mt-1`}
                    value={voicePrompt}
                    onChange={(e) => setVoicePrompt(e.target.value)}
                    placeholder="Warm alto, measured cadence, slight rasp"
                  />
                </label>
                {voiceAudioPath.trim() && (
                  <div className="space-y-1.5 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        data-testid="consistency-voice-first-run-consent"
                        checked={firstRunVoiceConsent}
                        onChange={(e) => {
                          const accepted = e.target.checked;
                          setFirstRunVoiceConsent(accepted);
                          void api.settings.update({
                            voiceCloningConsent: {
                              firstRunAccepted: accepted,
                              acceptedAt: accepted ? Date.now() : null,
                            },
                          });
                        }}
                      />
                      <span>First-run consent: I have permission to use reference voice audio for cloning.</span>
                    </label>
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        data-testid="consistency-voice-per-use-consent"
                        checked={perUseVoiceConsent}
                        onChange={(e) => setPerUseVoiceConsent(e.target.checked)}
                      />
                      <span>Per-use consent: I confirm consent for this character&apos;s voice sample.</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            <div className="mt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Consistency Images (one path per line)</span>
                <Button variant="ghost" onClick={() => void pickFile('image', 'image')}>
                  + Add image
                </Button>
              </div>
              <textarea
                className={`${FIELD} mt-1 font-mono text-xs`}
                rows={2}
                value={imagesText}
                onChange={(e) => setImagesText(e.target.value)}
              />
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => void save()}>Save Entity</Button>
              {selectedEntity && selectedEntity.scope === 'global' && (
                <Button variant="default" onClick={() => void copyToScope('project')}>
                  Copy to Project (Link Back)
                </Button>
              )}
              {selectedEntity && selectedEntity.scope === 'project' && (
                <Button variant="default" onClick={() => void copyToScope('global')}>
                  Promote to Global
                </Button>
              )}
            </div>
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
                      <span className="font-semibold">v{v.version}</span> · {v.snapshot.tag} ·{' '}
                      <span className="text-text-muted">{v.note}</span>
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
