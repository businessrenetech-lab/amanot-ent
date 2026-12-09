// Shared layout pieces for Reports and Audit reports.
// Same visual language as the Overview: white panels, hairline borders,
// quiet grey labels, one indigo accent used only for the current selection.
import React from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { BusinessType } from '../../types';

export const RC = {
  ink: '#16181D',
  muted: '#6B7280',
  faint: '#9CA3AF',
  line: '#E6E7EA',
  soft: '#F6F7F9',
  accent: '#4F53C8',
  accentSoft: '#EEF0FB',
  loss: '#B42318',
  gain: '#067647'
};

export type PeriodMode = 'today' | 'this_month' | 'this_year' | 'custom' | 'all';

export const PERIODS: { id: PeriodMode; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'this_month', label: 'This month' },
  { id: 'this_year', label: 'This year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' }
];

const fmtDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Human period text, e.g. "December 2026" or "1 Dec 2026 to 9 Dec 2026". */
export const periodText = (mode: string, from: string, to: string, now = new Date()): string => {
  if (mode === 'today') return now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  if (mode === 'this_month') return now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  if (mode === 'this_year') return String(now.getFullYear());
  if (mode === 'custom') {
    if (from && to) return `${fmtDay(from)} to ${fmtDay(to)}`;
    if (from) return `From ${fmtDay(from)}`;
    if (to) return `Up to ${fmtDay(to)}`;
  }
  return 'All time';
};

export const scopeText = (scope: 'all' | BusinessType): string =>
  scope === 'amanot_electronics' ? 'Amanot Electronics' : scope === 'amanot_enterprise' ? 'Amanot Enterprise' : 'Both businesses';

/* ---------- controls ---------- */

export const Segmented = <T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) => (
  <div role="radiogroup" aria-label={label} className="rpt-seg inline-flex items-center rounded-lg p-0.5" style={{ background: '#F0F1F3' }}>
    {options.map((o) => {
      const on = o.id === value;
      return (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => onChange(o.id)}
          className="px-2.5 h-7 rounded-md text-[12.5px] whitespace-nowrap transition-colors"
          style={on ? { background: '#fff', color: RC.ink, boxShadow: '0 1px 2px rgba(16,24,40,.08)', fontWeight: 500 } : { color: RC.muted }}
        >
          {o.label}
        </button>
      );
    })}
  </div>
);

export const ScopeSwitch: React.FC<{ value: 'all' | BusinessType; onChange: (v: 'all' | BusinessType) => void; locked?: boolean }> = ({
  value,
  onChange,
  locked
}) =>
  locked ? null : (
    <Segmented
      label="Business"
      value={value}
      onChange={onChange}
      options={[
        { id: 'all', label: 'Both' },
        { id: 'amanot_electronics', label: 'Electronics' },
        { id: 'amanot_enterprise', label: 'Enterprise' }
      ]}
    />
  );

export const DateRange: React.FC<{ from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }> = ({
  from,
  to,
  onFrom,
  onTo
}) => (
  <div className="flex items-center gap-2 text-[13px]" style={{ color: RC.muted }}>
    <input type="date" aria-label="From" value={from} onChange={(e) => onFrom(e.target.value)} className="rpt-input h-8 px-2" />
    <span>to</span>
    <input type="date" aria-label="To" value={to} onChange={(e) => onTo(e.target.value)} className="rpt-input h-8 px-2" />
  </div>
);

export const ToolButton: React.FC<{ onClick: () => void; kind: 'pdf' | 'excel' | 'print'; children: React.ReactNode; primary?: boolean }> = ({
  onClick,
  kind,
  children,
  primary
}) => {
  const Icon = kind === 'pdf' ? Download : kind === 'excel' ? FileSpreadsheet : Printer;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rpt-btn inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[13px] font-medium ${primary ? 'rpt-btn-primary' : ''}`}
    >
      <Icon className="w-4 h-4" aria-hidden />
      {children}
    </button>
  );
};

/* ---------- report list (left rail) ---------- */

export interface RailGroup<T extends string> {
  name: string;
  items: { id: T; label: string }[];
}

export const ReportRail = <T extends string>({
  groups,
  value,
  onChange
}: {
  groups: RailGroup<T>[];
  value: T;
  onChange: (v: T) => void;
}) => (
  <>
    {/* Phones and small tablets: a plain select */}
    <label className="lg:hidden block">
      <span className="sr-only">Report</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="rpt-input w-full h-10 px-3 text-[14px]">
        {groups.map((g) => (
          <optgroup key={g.name} label={g.name}>
            {g.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>

    <nav aria-label="Reports" className="hidden lg:block w-[208px] shrink-0 sticky top-4 self-start">
      {groups.map((g) => (
        <div key={g.name} className="mb-5">
          <p className="px-2.5 mb-1 text-[12px]" style={{ color: RC.faint }}>
            {g.name}
          </p>
          <ul>
            {g.items.map((i) => {
              const on = i.id === value;
              return (
                <li key={i.id}>
                  <button
                    type="button"
                    aria-current={on ? 'page' : undefined}
                    onClick={() => onChange(i.id)}
                    className="rpt-rail-item w-full text-left px-2.5 py-[7px] rounded-md text-[13.5px] leading-tight"
                    style={on ? { background: RC.accentSoft, color: RC.accent, fontWeight: 500 } : { color: '#374151' }}
                  >
                    {i.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  </>
);

/* ---------- report header + figures ---------- */

export const ReportHeader: React.FC<{ title: string; meta: string; actions?: React.ReactNode; children?: React.ReactNode }> = ({
  title,
  meta,
  actions,
  children
}) => (
  <header className="mb-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[20px] font-semibold tracking-tight leading-tight" style={{ color: RC.ink }}>
          {title}
        </h2>
        <p className="mt-1 text-[13px]" style={{ color: RC.muted }}>
          {meta}
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children && <div className="mt-4 flex flex-wrap items-center gap-2">{children}</div>}
  </header>
);

export interface FigureItem {
  label: string;
  value: string;
  sub?: string;
  tone?: 'loss' | 'gain';
}

/** One panel, figures separated by hairlines. Not a row of cards. */
export const FigureStrip: React.FC<{ items: FigureItem[] }> = ({ items }) =>
  items.length === 0 ? null : (
    <dl
      className="rpt-figures grid bg-white border rounded-xl mb-5"
      style={{ borderColor: RC.line, gridTemplateColumns: `repeat(${Math.min(items.length, 4)}, minmax(0, 1fr))` }}
    >
      {items.slice(0, 4).map((f) => (
        <div key={f.label} className="px-5 py-4 min-w-0">
          <dt className="text-[12.5px] truncate" style={{ color: RC.muted }}>
            {f.label}
          </dt>
          <dd
            className="mt-1 text-[22px] font-semibold tracking-tight leading-tight tabular-nums truncate"
            style={{ color: f.tone === 'loss' ? RC.loss : f.tone === 'gain' ? RC.gain : RC.ink }}
          >
            {f.value}
          </dd>
          {f.sub && (
            <dd className="mt-0.5 text-[12px] truncate" style={{ color: RC.faint }}>
              {f.sub}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );

export const taka = (n: number) => `${n < 0 ? '−' : ''}৳${Math.abs(Math.round(n || 0)).toLocaleString()}`;

/** One line of a financial statement: label left, amount right, rules for subtotals. */
export const StatementRow: React.FC<{
  label: string;
  value: number;
  indent?: boolean;
  total?: boolean;
  grand?: boolean;
  note?: string;
}> = ({ label, value, indent, total, grand, note }) => {
  const neg = value < 0;
  const amount = `${neg ? '−' : ''}৳${Math.abs(Math.round(value)).toLocaleString()}`;
  return (
    <div
      className={`flex items-baseline justify-between gap-4 px-5 ${grand ? 'py-4' : total ? 'py-3' : 'py-2.5'}`}
      style={{
        borderTop: total || grand ? `1px solid ${grand ? RC.ink : RC.line}` : undefined,
        background: grand ? RC.soft : undefined
      }}
    >
      <span
        className={`${grand ? 'text-[15px] font-semibold' : total ? 'text-[14px] font-semibold' : 'text-[14px]'} ${indent ? 'pl-4' : ''}`}
        style={{ color: indent ? '#4B5563' : RC.ink }}
      >
        {label}
      </span>
      <span className="flex items-baseline gap-3 tabular-nums">
        {note && (
          <span className="text-[12.5px]" style={{ color: RC.faint }}>
            {note}
          </span>
        )}
        <span
          className={grand ? 'text-[18px] font-semibold' : total ? 'text-[14px] font-semibold' : 'text-[14px]'}
          style={{ color: grand ? (neg ? RC.loss : RC.gain) : neg && !indent ? RC.loss : indent ? '#4B5563' : RC.ink }}
        >
          {amount}
        </span>
      </span>
    </div>
  );
};

export const total = (values: number[]): number => values.reduce((t, v) => t + (v || 0), 0);
