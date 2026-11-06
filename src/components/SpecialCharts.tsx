import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2, Copy, Save } from 'lucide-react';
import { apiRequest } from '../services/api.js';
import type { SlabChart } from '../utils/rates.js';
import { Button, IconButton, Card, Field, Input, Select, Badge, EmptyState, FormError, Spinner, cx } from './ui.js';

interface Zone { code: string; name: string }

interface ChartRow extends SlabChart {
  id: string;
  customers: { id: string; name: string }[];
}

/** Editor copy of a chart. Numbers stay as typed text until saved. */
interface DraftSlab { from_kg: string; rates: Record<string, string>; min_charges: Record<string, string> }
interface Draft {
  id: string | null;
  name: string;
  origin_zones: string[];
  min_weight: string;
  oda_per_kg: string;
  oda_min: string;
  notes: string;
  slabs: DraftSlab[];
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const textMap = (m?: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(m || {}).map(([k, v]) => [k, text(v)]));

const toDraft = (c: ChartRow): Draft => ({
  id: c.id,
  name: c.name,
  origin_zones: c.origin_zones || [],
  min_weight: text(c.min_weight),
  oda_per_kg: text(c.oda_per_kg),
  oda_min: text(c.oda_min),
  notes: c.notes || '',
  slabs: (c.slabs || []).map(s => ({ from_kg: text(s.from_kg), rates: textMap(s.rates), min_charges: textMap(s.min_charges) })),
});

const BLANK: Draft = {
  id: null, name: '', origin_zones: [], min_weight: '0', oda_per_kg: '0', oda_min: '0', notes: '',
  slabs: [{ from_kg: '0', rates: {}, min_charges: {} }],
};

const cellCls = cx(
  'w-full min-w-14 h-8 bg-surface border border-line rounded-control px-1.5 text-sm text-right text-ink tabular-nums',
  'placeholder:text-ink-faint hover:border-line-strong focus:border-accent focus:outline-none focus:ring-focus',
  'disabled:bg-surface-muted disabled:text-ink-soft',
);

/** Create, edit and delete the named charts customers can be assigned to. */
export const SpecialCharts: React.FC<{
  zones: Zone[];
  canEdit: boolean;
  onSaved: (message: string) => void;
}> = ({ zones, canEdit, onSaved }) => {
  const [charts, setCharts] = useState<ChartRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selectId?: string) => {
    try {
      const res = await apiRequest<{ items: ChartRow[] }>('/rates/charts');
      const items = res.items || [];
      setCharts(items);
      setDraft(cur => {
        const id = selectId ?? cur?.id;
        const row = items.find(c => c.id === id) || items[0];
        return row ? toDraft(row) : null;
      });
    } catch (err: any) {
      setError(err.message || 'Could not load the charts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const open = (d: Draft | null) => { setDraft(d); setError(null); setConfirmDelete(false); };
  const set = (patch: Partial<Draft>) => setDraft(d => (d ? { ...d, ...patch } : d));
  const setSlab = (i: number, patch: Partial<DraftSlab>) =>
    setDraft(d => (d ? { ...d, slabs: d.slabs.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) } : d));

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const { id, ...body } = draft;
      const saved = await apiRequest<ChartRow>(id ? `/rates/charts/${id}` : '/rates/charts', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      await load(saved.id);
      onSaved(`${saved.name} chart saved.`);
    } catch (err: any) {
      setError(err.message || 'Could not save this chart.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft?.id) return;
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>(`/rates/charts/${draft.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      setDraft(null);
      await load();
      onSaved(res.message);
    } catch (err: any) {
      setConfirmDelete(false);
      setError(err.message || 'Could not delete this chart.');
    }
  };

  if (loading) return <Spinner label="Loading charts" />;

  const current = charts.find(c => c.id === draft?.id);
  const readOnly = !canEdit;

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="sc-pick" className="text-xs font-medium text-ink-soft">Special chart</label>
        <Select id="sc-pick" className="sm:w-56" value={draft?.id || ''} disabled={charts.length === 0}
          onChange={e => { const c = charts.find(x => x.id === e.target.value); if (c) open(toDraft(c)); }}>
          {!draft?.id && <option value="">{draft ? 'New chart' : 'No charts yet'}</option>}
          {charts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
            <Button type="button" variant="secondary" size="sm" icon={<Plus />} onClick={() => open(BLANK)}>New chart</Button>
            {draft?.id && (
              <Button type="button" variant="ghost" size="sm" icon={<Copy />}
                onClick={() => open({ ...draft, id: null, name: `${draft.name} copy` })}>
                Duplicate
              </Button>
            )}
            {draft?.id && !confirmDelete && (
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
        )}
      </div>

      <p className="mt-2 text-xs text-ink-faint">
        One chart shared by every customer on it. A rate edit applies to their next bills; bills already saved keep their amounts.
        Assign a chart on the customer's Customer info tab, or by picking the customer above.
      </p>

      <div className="mt-3"><FormError message={error} /></div>

      {!draft ? (
        <EmptyState title="No special charts" message="Create one to assign it to customers." />
      ) : (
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

          <fieldset>
            <legend className="text-xs font-medium text-ink-soft mb-1">Book from</legend>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {zones.map(z => (
                <label key={z.code} className="inline-flex items-center gap-1.5 text-sm text-ink cursor-pointer" title={z.name}>
                  <input type="checkbox" className="w-4 h-4" disabled={readOnly}
                    checked={draft.origin_zones.includes(z.code)}
                    onChange={e => set({
                      origin_zones: e.target.checked
                        ? [...draft.origin_zones, z.code]
                        : draft.origin_zones.filter(c => c !== z.code),
                    })} />
                  {z.code}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-ink-faint">
              {draft.origin_zones.length === 0
                ? 'No zone ticked: these rates apply from any zone.'
                : 'From any other zone, bills leave the rate blank for you to type.'}
            </p>
          </fieldset>

          <div>
            <div className="flex items-center justify-between gap-3 mb-1.5">
              <span className="text-xs font-medium text-ink-soft">Rates by destination zone</span>
              {canEdit && (
                <Button type="button" variant="ghost" size="sm" icon={<Plus />}
                  onClick={() => set({ slabs: [...draft.slabs, { from_kg: '', rates: {}, min_charges: {} }] })}>
                  Add weight slab
                </Button>
              )}
            </div>
            <div className="border border-line rounded-card overflow-x-auto overscroll-x-contain">
              <table className="w-full text-sm">
                <thead className="bg-surface-muted border-b border-line">
                  <tr className="text-xs text-ink-faint">
                    <th className="h-8 px-2.5 text-left font-medium whitespace-nowrap">Weight from (kg)</th>
                    <th className="h-8 px-1 text-left font-medium"></th>
                    {zones.map(z => <th key={z.code} className="h-8 px-1 text-right font-medium" title={z.name}>{z.code}</th>)}
                    {canEdit && <th className="h-8 w-9" aria-label="Remove"></th>}
                  </tr>
                </thead>
                {draft.slabs.map((s, i) => (
                  <tbody key={i} className="border-b border-line last:border-b-0 [&_td]:py-1">
                    <tr>
                      <td rowSpan={2} className="px-2.5 align-top">
                        <input type="number" min="0" step="any" value={s.from_kg} disabled={readOnly}
                          onChange={e => setSlab(i, { from_kg: e.target.value })}
                          className={cx(cellCls, 'w-20')} aria-label={`Weight slab ${i + 1} starts at, kg`} />
                      </td>
                      <td className="px-1 text-xs text-ink-faint whitespace-nowrap">₹ / kg</td>
                      {zones.map(z => (
                        <td key={z.code} className="px-1">
                          <input type="number" min="0" step="any" value={s.rates[z.code] ?? ''} disabled={readOnly}
                            onChange={e => setSlab(i, { rates: { ...s.rates, [z.code]: e.target.value } })}
                            className={cellCls} placeholder="-" aria-label={`Rate per kg to ${z.code}, slab ${i + 1}`} />
                        </td>
                      ))}
                      {canEdit && (
                        <td rowSpan={2} className="pr-1 align-top text-center">
                          <IconButton type="button" label={`Remove weight slab ${i + 1}`} disabled={draft.slabs.length <= 1}
                            className="hover:text-danger-ink"
                            onClick={() => set({ slabs: draft.slabs.filter((_, idx) => idx !== i) })}>
                            <Trash2 />
                          </IconButton>
                        </td>
                      )}
                    </tr>
                    <tr>
                      <td className="px-1 text-xs text-ink-faint whitespace-nowrap">Min ₹ / LR</td>
                      {zones.map(z => (
                        <td key={z.code} className="px-1">
                          <input type="number" min="0" step="any" value={s.min_charges[z.code] ?? ''} disabled={readOnly}
                            onChange={e => setSlab(i, { min_charges: { ...s.min_charges, [z.code]: e.target.value } })}
                            className={cellCls} placeholder="-" aria-label={`Minimum charge per LR to ${z.code}, slab ${i + 1}`} />
                        </td>
                      ))}
                    </tr>
                  </tbody>
                ))}
              </table>
            </div>
            <p className="mt-1 text-xs text-ink-faint">
              A slab runs up to the next one, and the whole consignment is charged at its slab's rate. A blank rate means no price for that zone.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button type="button" variant="primary" size="sm" icon={<Save />} loading={saving} onClick={save}>
                {draft.id ? 'Save chart' : 'Create chart'}
              </Button>
            )}
            {current && (
              current.customers.length === 0 ? (
                <Badge tone="neutral">No customers assigned</Badge>
              ) : (
                <span className="text-xs text-ink-soft">
                  {current.customers.length} customer{current.customers.length === 1 ? '' : 's'}: {current.customers.map(c => c.name).join(', ')}
                </span>
              )
            )}
          </div>
        </div>
      )}
    </Card>
  );
};

/** Shows which chart a customer is billed on and, for admins, changes it. */
export const RateChartPicker: React.FC<{
  customerId: string;
  canEdit: boolean;
  onChanged?: (label: string) => void;
}> = ({ customerId, canEdit, onChanged }) => {
  const [info, setInfo] = useState<{ current: string; personal_exists: boolean; charts: { id: string; name: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setInfo(null);
    apiRequest<typeof info>(`/rates/customer/${customerId}/chart`)
      .then(r => { if (alive) setInfo(r); })
      .catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [customerId]);

  if (!info) return null;

  const label = (v: string) => v === 'global' ? 'Global chart' : v === 'personal' ? 'Personal chart'
    : info.charts.find(c => c.id === v)?.name || 'Global chart';

  if (!canEdit) return <Badge tone="neutral">Billed on: {label(info.current)}</Badge>;

  const change = async (chart: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ current: string; label: string }>(`/rates/customer/${customerId}/chart`, {
        method: 'PUT',
        body: JSON.stringify({ chart }),
      });
      setInfo(i => (i ? { ...i, current: res.current } : i));
      onChanged?.(res.label);
    } catch (err: any) {
      setError(err.message || 'Could not change the chart.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2 min-w-0">
      <label htmlFor={`rcp-${customerId}`} className="text-xs font-medium text-ink-soft shrink-0">Billed on</label>
      <Select id={`rcp-${customerId}`} className="w-52" value={info.current} disabled={busy} onChange={e => change(e.target.value)}>
        <option value="global">Global chart</option>
        {info.personal_exists && <option value="personal">Personal chart</option>}
        {info.charts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      {error && <span role="alert" className="text-xs text-danger-ink">{error}</span>}
    </span>
  );
};
