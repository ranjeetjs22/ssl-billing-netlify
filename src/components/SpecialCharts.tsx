import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Save, Copy } from './icons.js';
import { apiRequest } from '../services/api.js';
import type { SlabChart } from '../utils/rates.js';
import { Button, IconButton, Card, Field, Input, Select, Badge, FormError, Segmented, cx } from './ui.js';

interface Zone { code: string; name: string }

export interface ChartRow extends SlabChart {
  id: string;
  customers: { id: string; name: string }[];
}

/** Editor copy of a chart. Numbers stay as typed text until saved; grids are [from][to]. */
type TextGrid = Record<string, Record<string, string>>;
interface DraftSlab { from_kg: string; rates: TextGrid; min_charges: TextGrid }
interface Draft {
  id: string | null;
  name: string;
  min_weight: string;
  oda_per_kg: string;
  oda_min: string;
  notes: string;
  slabs: DraftSlab[];
}

const text = (v: unknown) => (v === null || v === undefined || Number(v) === 0 ? '' : String(v));
const textGrid = (g?: Record<string, unknown>): TextGrid => {
  const out: TextGrid = {};
  for (const [from, row] of Object.entries(g || {})) {
    if (!row || typeof row !== 'object') continue;   // the server sends [from][to] grids
    out[from] = Object.fromEntries(Object.entries(row as Record<string, unknown>).map(([to, v]) => [to, text(v)]));
  }
  return out;
};

/** What "New chart" starts from: a copy of another chart, with no id so saving creates one. */
export interface ChartTemplate extends Omit<SlabChart, 'id'> {}

const toDraft = (c: SlabChart & { id?: string }): Draft => ({
  id: c.id || null,
  name: c.name,
  min_weight: text(c.min_weight) || '0',
  oda_per_kg: text(c.oda_per_kg) || '0',
  oda_min: text(c.oda_min) || '0',
  notes: c.notes || '',
  slabs: (c.slabs || []).map(s => ({ from_kg: text(s.from_kg) || '0', rates: textGrid(s.rates), min_charges: textGrid(s.min_charges) })),
});

const cellCls = cx(
  'w-full min-w-14 h-8 bg-surface border border-line rounded-control px-1.5 text-sm text-right text-ink tabular-nums',
  'placeholder:text-ink-faint hover:border-line-strong focus:border-accent focus:outline-none focus:ring-focus',
  'disabled:bg-surface-muted disabled:text-ink-soft',
);

/** Edit one shared chart, or create a new one from `template` when `chart` is null. */
export const SpecialChartEditor: React.FC<{
  chart: ChartRow | null;
  template?: ChartTemplate;
  zones: Zone[];
  canEdit: boolean;
  onSaved: (id: string, message: string) => void;
  onDeleted: (message: string) => void;
}> = ({ chart, template, zones, canEdit, onSaved, onDeleted }) => {
  const [draft, setDraft] = useState<Draft>(() => toDraft(chart || template || { name: '', min_weight: 0, slabs: [{ from_kg: 0, rates: {} }], oda_per_kg: 0, oda_min: 0 }));
  // One grid at a time: the rate per kg, or the minimum charge per LR
  const [grid, setGrid] = useState<'rates' | 'min_charges'>('rates');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));
  const setSlab = (i: number, patch: Partial<DraftSlab>) =>
    setDraft(d => ({ ...d, slabs: d.slabs.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { id, ...body } = draft;
      const saved = await apiRequest<ChartRow>(id ? `/rates/charts/${id}` : '/rates/charts', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      onSaved(saved.id, `${saved.name} chart saved.`);
    } catch (err: any) {
      setError(err.message || 'Could not save this chart.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>(`/rates/charts/${draft.id}`, { method: 'DELETE' });
      onDeleted(res.message);
    } catch (err: any) {
      setConfirmDelete(false);
      setError(err.message || 'Could not delete this chart.');
    }
  };

  const readOnly = !canEdit;

  return (
    <Card>
      <div className="mt-3"><FormError message={error} /></div>

        <div className="mt-3 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Chart name" htmlFor="sc-name" required className="col-span-2 sm:col-span-1">
              <Input id="sc-name" value={draft.name} disabled={readOnly} onChange={e => set({ name: e.target.value })} placeholder="e.g. Medical" />
            </Field>
            <Field label="Minimum weight (kg)" htmlFor="sc-minw" hint="Per LR">
              <Input id="sc-minw" type="number" min="0" step="any" value={draft.min_weight} disabled={readOnly}
                onChange={e => set({ min_weight: e.target.value })} className="tabular-nums" />
            </Field>
            <Field label="ODA per kg (₹)" htmlFor="sc-odak" hint="Higher of this…">
              <Input id="sc-odak" type="number" min="0" step="any" value={draft.oda_per_kg} disabled={readOnly}
                onChange={e => set({ oda_per_kg: e.target.value })} className="tabular-nums" />
            </Field>
            <Field label="ODA per LR (₹)" htmlFor="sc-odam" hint="…and this">
              <Input id="sc-odam" type="number" min="0" step="any" value={draft.oda_min} disabled={readOnly}
                onChange={e => set({ oda_min: e.target.value })} className="tabular-nums" />
            </Field>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <Segmented<'rates' | 'min_charges'>
                size="sm"
                label="Which figure to edit"
                value={grid}
                onChange={setGrid}
                options={[{ value: 'rates', label: '₹ per kg' }, { value: 'min_charges', label: 'Minimum ₹ per LR' }]}
              />
              {canEdit && (
                <Button type="button" variant="ghost" size="sm" icon={<Plus />}
                  onClick={() => set({ slabs: [...draft.slabs, { from_kg: '', rates: {}, min_charges: {} }] })}>
                  Add weight slab
                </Button>
              )}
            </div>

            <div className="space-y-3">
              {draft.slabs.map((slab, i) => {
                const cells = slab[grid];
                const setCell = (from: string, to: string, v: string) =>
                  setSlab(i, { [grid]: { ...cells, [from]: { ...(cells[from] || {}), [to]: v } } } as Partial<DraftSlab>);
                const copyRow = (from: string) => {
                  const row = cells[from] || {};
                  setSlab(i, { [grid]: Object.fromEntries(zones.map(z => [z.code, { ...row }])) } as Partial<DraftSlab>);
                };
                return (
                  <div key={i} className="border border-line rounded-card overflow-hidden">
                    <div className="flex items-center gap-2 px-2.5 py-1.5 bg-surface-muted border-b border-line">
                      <label htmlFor={`sc-slab-${i}`} className="text-xs font-medium text-ink-soft">Weight from (kg)</label>
                      <input id={`sc-slab-${i}`} type="number" min="0" step="any" value={slab.from_kg} disabled={readOnly}
                        onChange={e => setSlab(i, { from_kg: e.target.value })}
                        className={cx(cellCls.replace('w-full', ''), 'w-20')} aria-label={`Weight slab ${i + 1} starts at, kg`} />
                      <span className="text-xs text-ink-faint">{grid === 'rates' ? 'Rs per kg' : 'Minimum charge per LR'} · rows are pickup zones, columns are delivery zones</span>
                      {canEdit && (
                        <IconButton type="button" label={`Remove weight slab ${i + 1}`} disabled={draft.slabs.length <= 1}
                          className="ml-auto hover:text-danger-ink"
                          onClick={() => set({ slabs: draft.slabs.filter((_, idx) => idx !== i) })}>
                          <Trash2 />
                        </IconButton>
                      )}
                    </div>
                    <div className="overflow-x-auto overscroll-x-contain">
                      <table className="w-full text-sm">
                        <thead className="border-b border-line">
                          <tr className="text-xs text-ink-faint">
                            <th className="h-8 px-2.5 text-left font-medium whitespace-nowrap">From \ To</th>
                            {zones.map(z => <th key={z.code} className="h-8 px-1 text-right font-medium" title={z.name}>{z.code}</th>)}
                            {canEdit && <th className="h-8 px-1" aria-label="Row actions"></th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line [&_td]:py-1">
                          {zones.map(from => (
                            <tr key={from.code}>
                              <td className="px-2.5 text-xs font-medium text-ink-soft whitespace-nowrap" title={from.name}>{from.code}</td>
                              {zones.map(to => (
                                <td key={to.code} className="px-1">
                                  <input type="number" min="0" step="any" value={cells[from.code]?.[to.code] ?? ''} disabled={readOnly}
                                    onChange={e => setCell(from.code, to.code, e.target.value)}
                                    className={cellCls} placeholder="-"
                                    aria-label={`${grid === 'rates' ? 'Rate per kg' : 'Minimum charge per LR'} ${from.code} to ${to.code}, slab ${i + 1}`} />
                                </td>
                              ))}
                              {canEdit && (
                                <td className="px-1 text-right">
                                  <button type="button" onClick={() => copyRow(from.code)}
                                    className="text-[11px] text-accent-ink hover:underline cursor-pointer whitespace-nowrap"
                                    title={`Use the ${from.code} row for every pickup zone`}>
                                    Copy to all
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-1 text-xs text-ink-faint">
              A slab runs up to the next one, and the whole consignment is charged at its slab's rate. A blank cell means no price for that route, so the bill asks for a rate.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button type="button" variant="primary" size="sm" icon={<Save />} loading={saving} onClick={save}>
                {draft.id ? 'Save chart' : 'Create chart'}
              </Button>
            )}
            {canEdit && draft.id && !confirmDelete && (
              <Button type="button" variant="ghost" size="sm" icon={<Trash2 />} className="hover:text-danger-ink"
                onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            {confirmDelete && (
              <span className="inline-flex items-center gap-1">
                <span className="text-xs text-danger-ink">Delete this chart?</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Keep</Button>
                <Button type="button" variant="danger" size="sm" onClick={remove}>Delete</Button>
              </span>
            )}
          </div>
        </div>
    </Card>
  );
};

/** The one place a customer's chart is chosen. Read-only for anyone who can't edit rates. */
export const RateChartPicker: React.FC<{ customerId: string; canEdit: boolean }> = ({ customerId, canEdit }) => {
  const [info, setInfo] = useState<{ current: string; personal_exists: boolean; charts: { id: string; name: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => apiRequest<typeof info>(`/rates/customer/${customerId}/chart`);

  useEffect(() => {
    let alive = true;
    setInfo(null);
    load()
      .then(r => { if (alive) setInfo(r); })
      .catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [customerId]);

  if (!info) return null;

  const label = (v: string) => v === 'global' ? 'Global chart' : v === 'personal' ? 'Personal copy'
    : info.charts.find(c => c.id === v)?.name || 'Global chart';

  const hint = info.current === 'global'
    ? 'The default prices.'
    : info.current === 'personal'
      ? "This client's own copy of Global. Edit it under Rate calculator > Rate charts."
      : 'Shared with every client on this chart. Edit it under Rate calculator > Rate charts.';

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setInfo(await load());
    } catch (err: any) {
      setError(err.message || 'Could not change the chart.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5">
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Rate chart for this client" className="w-56" value={info.current} disabled={busy}
            onChange={e => run(() => apiRequest(`/rates/customer/${customerId}/chart`, {
              method: 'PUT', body: JSON.stringify({ chart: e.target.value }),
            }))}>
            <option value="global">Global chart</option>
            {info.charts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            {info.personal_exists && <option value="personal">Personal copy</option>}
          </Select>
          {!info.personal_exists && (
            <Button type="button" variant="ghost" size="sm" icon={<Copy />} disabled={busy}
              onClick={() => run(() => apiRequest(`/rates/customer/${customerId}/copy`, { method: 'POST' }))}>
              Make a personal copy of Global
            </Button>
          )}
        </div>
      ) : (
        <Badge tone="neutral">{label(info.current)}</Badge>
      )}
      <p className="text-xs text-ink-faint">{hint}</p>
      {error && <p role="alert" className="text-xs text-danger-ink">{error}</p>}
    </div>
  );
};
