import React, { useState, useEffect, useCallback } from 'react';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api.js';
import { ShipToLocation } from '../types.js';
import { lookupPincode } from '../utils/gstLookup.js';
import { Button, IconButton, Field, Input, FormError, Spinner } from './ui.js';

type Draft = Omit<ShipToLocation, 'id' | 'customer_id'>;

const BLANK: Draft = { name: '', address: '', city: '', state: '', pin: '', gstin: '', phone: '' };

/** The saved delivery sites of one party: listed on its profile, and picked from on the invoice form. */
export const ShipToLocations: React.FC<{ customerId: string }> = ({ customerId }) => {
  const [items, setItems] = useState<ShipToLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // null = list only, '' = adding a new location, otherwise the id being edited
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: ShipToLocation[] }>(`/customers/${customerId}/ship-to`);
      setItems(res.items || []);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Could not load saved locations.');
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => { load(); }, [load]);

  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

  const startEdit = (loc: ShipToLocation | null) => {
    setError(null);
    setConfirmDeleteId(null);
    setDraft(loc ? {
      name: loc.name, address: loc.address || '', city: loc.city || '', state: loc.state || '',
      pin: loc.pin || '', gstin: loc.gstin || '', phone: loc.phone || '',
    } : BLANK);
    setEditingId(loc ? loc.id : '');
  };

  const onPinChange = async (value: string) => {
    const pin = value.replace(/\D/g, '').slice(0, 6);
    set({ pin });
    if (pin.length !== 6) return;
    const res = await lookupPincode(pin).catch(() => null);
    if (res?.valid) set({ city: res.city || '', state: res.state || '' });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/customers/${customerId}/ship-to${editingId ? `/${editingId}` : ''}`, {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(draft),
      });
      setEditingId(null);
      await load();
    } catch (err: any) {
      setError(err.message || 'Could not save this location.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/customers/${customerId}/ship-to/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      await load();
    } catch (err: any) {
      setError(err.message || 'Could not delete this location.');
    }
  };

  return (
    <section className="panel p-3 sm:p-4 space-y-3" aria-label="Ship-to locations">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium text-ink">Ship-to locations</h3>
          <p className="text-xs text-ink-faint">Saved for this party. Pick one on a bill under Ship to.</p>
        </div>
        {editingId === null && (
          <Button type="button" size="sm" icon={<Plus />} onClick={() => startEdit(null)}>Add location</Button>
        )}
      </div>

      <FormError message={error} />

      {editingId !== null && (
        <form onSubmit={save} className="grid grid-cols-6 gap-x-3 gap-y-2.5 pb-3 border-b border-line">
          <Field label="Consignee / site name" htmlFor="st-name" required className="col-span-6">
            <Input id="st-name" required value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Warehouse 3" />
          </Field>
          <Field label="Delivery address" htmlFor="st-address" className="col-span-6">
            <Input id="st-address" value={draft.address} onChange={e => set({ address: e.target.value })} placeholder="Plot no, road" />
          </Field>
          <Field label="PIN" htmlFor="st-pin" className="col-span-2">
            <Input id="st-pin" inputMode="numeric" maxLength={6} value={draft.pin} onChange={e => onPinChange(e.target.value)} className="font-mono" placeholder="395003" />
          </Field>
          <Field label="City" htmlFor="st-city" className="col-span-2">
            <Input id="st-city" value={draft.city} onChange={e => set({ city: e.target.value })} placeholder="Surat" />
          </Field>
          <Field label="State" htmlFor="st-state" className="col-span-2">
            <Input id="st-state" value={draft.state} onChange={e => set({ state: e.target.value })} placeholder="Gujarat" />
          </Field>
          <Field label="Consignee GSTIN" htmlFor="st-gstin" className="col-span-3">
            <Input id="st-gstin" maxLength={15} value={draft.gstin} onChange={e => set({ gstin: e.target.value.toUpperCase() })} className="font-mono uppercase" placeholder="Optional" />
          </Field>
          <Field label="Phone" htmlFor="st-phone" className="col-span-3">
            <Input id="st-phone" value={draft.phone} onChange={e => set({ phone: e.target.value })} placeholder="+91 98765 43210" />
          </Field>
          <div className="col-span-6 flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditingId(null)} disabled={saving}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" loading={saving}>{editingId ? 'Save changes' : 'Save location'}</Button>
          </div>
        </form>
      )}

      {loading ? (
        <Spinner label="Loading locations" />
      ) : items.length === 0 ? (
        !error && editingId === null && <p className="text-sm text-ink-faint">No locations saved yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map(loc => (
            <li key={loc.id} className="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
              <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-ink-faint" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-ink break-words">{loc.name}</div>
                <div className="text-xs text-ink-soft break-words">
                  {[loc.address, loc.city, loc.state, loc.pin].filter(Boolean).join(', ') || 'No address'}
                </div>
                {(loc.gstin || loc.phone) && (
                  <div className="text-xs text-ink-faint">
                    {loc.gstin && <span className="font-mono">{loc.gstin}</span>}
                    {loc.gstin && loc.phone && <span className="mx-1">·</span>}
                    {loc.phone}
                  </div>
                )}
              </div>
              {confirmDeleteId === loc.id ? (
                <div className="flex items-center gap-1 shrink-0">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>Keep</Button>
                  <Button type="button" variant="danger" size="sm" onClick={() => remove(loc.id)}>Delete</Button>
                </div>
              ) : (
                <div className="flex items-center gap-0.5 shrink-0">
                  <IconButton type="button" label={`Edit ${loc.name}`} onClick={() => startEdit(loc)}><Pencil /></IconButton>
                  <IconButton type="button" label={`Delete ${loc.name}`} className="hover:text-danger-ink"
                    onClick={() => setConfirmDeleteId(loc.id)}><Trash2 /></IconButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
