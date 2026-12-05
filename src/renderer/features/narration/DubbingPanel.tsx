import { useMemo, useState } from 'react';
import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';
import { planDubbing } from '../../../core/editor/timeline';

const LANGUAGES = [
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['pt', 'Portuguese'],
  ['it', 'Italian'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['hi', 'Hindi'],
] as const;

export default function DubbingPanel({ narratorVoice }: { narratorVoice: string }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [multilingual, setMultilingual] = useState(false);
  const [consent, setConsent] = useState(false);
  const plan = useMemo(
    () => planDubbing(selected, narratorVoice, multilingual),
    [selected, narratorVoice, multilingual],
  );

  return (
    <Card>
      <CardTitle>Dubbing</CardTitle>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Translate lines with the LLM, then synthesise them in the narrator’s voice. Requires a
        multilingual voice model.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {LANGUAGES.map(([code, label]) => (
          <label key={code} className="flex items-center gap-1 rounded-full border border-slate-200 px-2 py-1 text-xs dark:border-slate-800">
            <input
              type="checkbox"
              checked={selected.includes(code)}
              onChange={() =>
                setSelected((current) =>
                  current.includes(code) ? current.filter((entry) => entry !== code) : [...current, code],
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={multilingual} onChange={(e) => setMultilingual(e.target.checked)} />
        A multilingual voice model is installed
      </label>
      <label className="mt-2 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        I have permission from the voice owner to clone this narrator voice.
      </label>
      <ul className="mt-3 list-disc pl-5 text-xs text-slate-500 dark:text-slate-400">
        {plan.steps.map((step) => <li key={step}>{step}</li>)}
      </ul>
      <Button
        className="mt-3"
        disabled={!multilingual || !consent || selected.length === 0}
        onClick={() => {
          /* the narration worker will collect these dubbing plans */
        }}
      >
        Plan dubbing
      </Button>
    </Card>
  );
}
