import { useEffect, useState } from 'react';
import type { ModelItem } from '../../shared/models';
import { getApi } from '../lib/bridge';
import { Card, CardTitle } from '../components/Page';

const LIBRARIES = [
  ['Electron', 'MIT', 'Chromium and bundled codecs carry their own notices'],
  ['React / React DOM', 'MIT', 'UI'],
  ['Vite / esbuild', 'MIT', 'Build tools (development only)'],
  ['TypeScript', 'Apache-2.0', 'Type checker (development only)'],
  ['Tailwind CSS', 'MIT', 'Styles'],
  ['zod', 'MIT', 'IPC and catalog validation'],
  ['SQLite (node:sqlite)', 'Public domain', 'Local database'],
  ['msedge-tts', 'MIT', 'Optional edge voice bridge'],
  ['kokoro-js / onnxruntime', 'Apache-2.0 / MIT', 'Optional CPU TTS'],
  ['whisper.cpp / ggml models', 'MIT', 'User-supplied caption runtime'],
  ['FFmpeg', 'LGPL/GPL depending on build', 'Rendering; record the exact build'],
  ['7-Zip 7za.exe', 'LGPL-2.1+ with unRAR restriction', 'Bundled archive extractor'],
  ['Python 3.12 embeddable', 'PSF-2.0', 'Optional private Python runtime'],
  ['PyTorch / torchaudio', 'BSD-3-Clause', 'Optional Python engine packages'],
];

export default function LicensesPanel() {
  const api = getApi();
  const [models, setModels] = useState<ModelItem[]>([]);

  useEffect(() => {
    void api.models
      .snapshot()
      .then((snapshot) => setModels(snapshot.catalog.items))
      .catch(() => setModels([]));
  }, [api]);

  return (
    <Card>
      <CardTitle>Third-party licences</CardTitle>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Every bundled library and model in the catalog. Read the linked licence text before redistribution or commercial use.
      </p>
      <div className="mt-3 overflow-auto">
        <table className="w-full text-left text-xs" data-testid="licenses-table">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800">
              <th className="py-1.5 pr-3">Library / model</th>
              <th className="py-1.5 pr-3">Licence</th>
              <th className="py-1.5">Notes</th>
            </tr>
          </thead>
          <tbody>
            {LIBRARIES.map(([name, license, notes]) => (
              <tr key={name} className="border-b border-slate-100 dark:border-slate-800/60">
                <td className="py-1.5 pr-3 font-medium">{name}</td>
                <td className="py-1.5 pr-3">{license}</td>
                <td className="py-1.5 text-slate-500 dark:text-slate-400">{notes}</td>
              </tr>
            ))}
            {models.map((model) => (
              <tr key={model.id} className="border-b border-slate-100 dark:border-slate-800/60">
                <td className="py-1.5 pr-3">{model.name}</td>
                <td className="py-1.5 pr-3">{model.license || 'See source page'}</td>
                <td className="py-1.5 break-all text-slate-500 dark:text-slate-400">{model.source ?? model.id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
