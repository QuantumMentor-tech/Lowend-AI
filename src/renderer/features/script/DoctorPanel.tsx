import type { Diagnostic, Fix } from '../../../core/script';
import { MAX_SCENE_SEC } from '../../../core/script';
import { t } from '../../i18n';

interface Props {
  diagnostics: Diagnostic[];
  onFix: (fix: Fix) => void;
}

function messageParams(d: Diagnostic): Record<string, string | number> {
  if (d.code === 'scene-too-long') {
    const [n, sec] = (d.detail ?? '').split('|');
    return { n: n ?? '', sec: sec ?? '', max: MAX_SCENE_SEC };
  }
  return { detail: d.detail ?? '' };
}

const SEVERITY_STYLE: Record<Diagnostic['severity'], string> = {
  error: 'text-danger dark:text-danger',
  warning: 'text-warning dark:text-warning',
  info: 'text-primary dark:text-primary',
};

export default function DoctorPanel({ diagnostics, onFix }: Props) {
  const count = (severity: Diagnostic['severity']) => diagnostics.filter((d) => d.severity === severity).length;

  return (
    <section
      aria-labelledby="doctor-heading"
      className="rounded-xl border border-border bg-white p-4 shadow-sm dark:border-border dark:bg-surface"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="doctor-heading" className="text-sm font-semibold">
          {t('doctor.heading')}
        </h2>
        {diagnostics.length > 0 && (
          <p className="text-[11px] text-text-muted">
            {t('doctor.summary', {
              errors: count('error'),
              warnings: count('warning'),
              infos: count('info'),
            })}
          </p>
        )}
      </div>

      {diagnostics.length === 0 ? (
        <p className="mt-2 text-sm text-success dark:text-success">{t('doctor.clean')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border dark:divide-border">
          {diagnostics.map((d, i) => (
            <li
              key={`${d.line}-${d.code}-${i}`}
              data-testid="diagnostic"
              data-severity={d.severity}
              data-code={d.code}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-xs"
            >
              <span className="w-20 shrink-0 tabular-nums text-text-muted">
                {d.line > 0 ? t('doctor.line', { line: d.line }) : t('doctor.wholeScript')}
              </span>
              <span className={`w-16 shrink-0 font-medium ${SEVERITY_STYLE[d.severity]}`}>
                {t(`doctor.severity.${d.severity}`)}
              </span>
              <span className="min-w-0 flex-1 text-text-muted">
                {t(`diag.${d.message}`, messageParams(d))}
              </span>
              {(d.fixes ?? []).map((fix, k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onFix(fix)}
                  className="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-text-muted hover:bg-surface-raised dark:border-border dark:text-text-muted dark:hover:bg-surface-raised"
                >
                  {t('doctor.fix')}: {t(`fix.${fix.id}`, fix.params)}
                </button>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
