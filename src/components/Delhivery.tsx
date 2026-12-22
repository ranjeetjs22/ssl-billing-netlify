import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Truck, RefreshCw, Eye, EyeOff, Search, LogOut, Info } from './icons.js';
import { apiRequest } from '../services/api.js';
import {
  Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Modal, FormError, IconButton, Toast,
  Segmented, Badge, MetricStrip, Metric, SkeletonRows, Textarea,
} from './ui.js';

type Env = 'test' | 'live';

interface DlvAccount {
  id: string;
  name: string;
  env: Env;
  username: string;
  connected: boolean;
  token_expires_at: string | null;
  last_login_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  notes: string;
}

interface LoginAttempt { ok: boolean; error: string | null; http_status: number; ms: number; url: string }

const ENV_OPTIONS = [
  { value: 'test' as Env, label: 'Test server' },
  { value: 'live' as Env, label: 'Live' },
];
const ENV_HOST: Record<Env, string> = { test: 'btob-api-dev.delhivery.com', live: 'btob.api.delhivery.com' };

const timeLeft = (iso: string | null) => {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const h = Math.floor(ms / 3600000); const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
};
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

const StatusPill: React.FC<{ a: DlvAccount }> = ({ a }) => {
  if (a.connected) return <Badge tone="positive" dot>Connected · {timeLeft(a.token_expires_at)}</Badge>;
  if (a.last_error) return <Badge tone="danger" dot>Login failed</Badge>;
  return <Badge tone="neutral" dot>Not connected</Badge>;
};

/**
 * Delhivery B2B hub, step 1: connect several Delhivery B2B accounts and keep
 * each one's 24-hour token alive. Shipments, tracking and labels build on this.
 */
export const Delhivery: React.FC = () => {
  const [accounts, setAccounts] = useState<DlvAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // account id, or 'all'
  const [editing, setEditing] = useState<Partial<DlvAccount> & { password?: string } | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const [tracking, setTracking] = useState<DlvAccount | null>(null);
  const [lr, setLr] = useState('');
  const [trackResult, setTrackResult] = useState<any>(null);
  const [trackBusy, setTrackBusy] = useState(false);
  const [removing, setRemoving] = useState<DlvAccount | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setAccounts(await apiRequest<DlvAccount[]>('/delhivery/accounts')); }
    catch (e: any) { setError(e.message || 'Could not load Delhivery accounts'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const replace = (a: DlvAccount) => setAccounts(list => list.map(x => (x.id === a.id ? a : x)));

  const reportLogin = (name: string, l: LoginAttempt) =>
    setToast(l.ok
      ? { msg: `${name}: connected to Delhivery (${l.ms} ms).`, tone: 'success' }
      : { msg: `${name}: ${l.error || 'login failed'}${l.http_status ? ` (HTTP ${l.http_status})` : ''}`, tone: 'error' });

  const connect = async (a: DlvAccount) => {
    setBusy(a.id);
    try {
      const r = await apiRequest<{ account: DlvAccount; login: LoginAttempt }>(`/delhivery/accounts/${a.id}/connect`, { method: 'POST' });
      replace(r.account); reportLogin(a.name, r.login);
    } catch (e: any) { setToast({ msg: e.message, tone: 'error' }); }
    finally { setBusy(null); }
  };

  const connectAll = async () => {
    setBusy('all');
    try {
      const r = await apiRequest<{ results: { ok: boolean }[]; accounts: DlvAccount[] }>('/delhivery/connect-all', { method: 'POST' });
      setAccounts(r.accounts);
      const ok = r.results.filter(x => x.ok).length;
      setToast({ msg: `${ok} of ${r.results.length} accounts connected.`, tone: ok === r.results.length ? 'success' : 'error' });
    } catch (e: any) { setToast({ msg: e.message, tone: 'error' }); }
    finally { setBusy(null); }
  };

  const disconnect = async (a: DlvAccount) => {
    setBusy(a.id);
    try {
      const r = await apiRequest<{ account: DlvAccount }>(`/delhivery/accounts/${a.id}/disconnect`, { method: 'POST' });
      replace(r.account); setToast({ msg: `${a.name}: signed out of Delhivery.`, tone: 'info' });
    } catch (e: any) { setToast({ msg: e.message, tone: 'error' }); }
    finally { setBusy(null); }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(removing.id);
    try {
      await apiRequest(`/delhivery/accounts/${removing.id}`, { method: 'DELETE' });
      setAccounts(list => list.filter(x => x.id !== removing.id));
      setToast({ msg: `${removing.name} removed.`, tone: 'info' });
      setRemoving(null);
    } catch (e: any) { setToast({ msg: e.message, tone: 'error' }); }
    finally { setBusy(null); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true); setFormError(null);
    try {
      const body = JSON.stringify({
        name: editing.name, env: editing.env || 'test', username: editing.username,
        password: editing.password || undefined, notes: editing.notes || '',
      });
      if (editing.id) {
        const a = await apiRequest<DlvAccount>(`/delhivery/accounts/${editing.id}`, { method: 'PUT', body });
        replace(a); setEditing(null);
        setToast({ msg: a.connected ? 'Saved.' : 'Saved. Press Connect to log in with the new details.', tone: 'success' });
      } else {
        const r = await apiRequest<{ account: DlvAccount; login: LoginAttempt }>('/delhivery/accounts', { method: 'POST', body });
        setAccounts(list => [...list, r.account].sort((x, y) => x.name.localeCompare(y.name)));
        setEditing(null); reportLogin(r.account.name, r.login);
      }
    } catch (err: any) { setFormError(err.message); }
    finally { setSaving(false); }
  };

  const runTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tracking || !lr.trim()) return;
    setTrackBusy(true); setTrackResult(null);
    try {
      const r = await apiRequest(`/delhivery/accounts/${tracking.id}/track/${encodeURIComponent(lr.trim())}`);
      setTrackResult(r);
      load();
    } catch (err: any) { setTrackResult({ ok: false, data: { error: err.message } }); }
    finally { setTrackBusy(false); }
  };

  const connected = accounts.filter(a => a.connected).length;
  const failing = accounts.filter(a => !a.connected && a.last_error).length;

  const actions = (a: DlvAccount) => (
    <div className="flex items-center gap-1 shrink-0">
      <Button size="sm" variant={a.connected ? 'ghost' : 'secondary'} icon={<RefreshCw />}
        loading={busy === a.id} onClick={() => connect(a)}>
        {a.connected ? 'Reconnect' : 'Connect'}
      </Button>
      <IconButton label="Test with an LR number" onClick={() => { setTracking(a); setLr(''); setTrackResult(null); }}><Search /></IconButton>
      <IconButton label="Edit" onClick={() => { setEditing({ ...a, password: '' }); setShowPw(false); setFormError(null); }}><Pencil /></IconButton>
      {a.connected && <IconButton label="Sign out of Delhivery" onClick={() => disconnect(a)}><LogOut /></IconButton>}
      <IconButton label="Remove" variant="danger" onClick={() => setRemoving(a)}><Trash2 /></IconButton>
    </div>
  );

  return (
    <div className="space-y-3 sm:space-y-4">
      <MetricStrip className="lg:grid-cols-3">
        <Metric label="Delhivery accounts" value={accounts.length} loading={loading} />
        <Metric label="Connected" value={connected} tone={connected ? 'positive' : 'default'} loading={loading}
          compare="Token valid 24 hours, renewed automatically" />
        <Metric label="Need attention" value={failing} tone={failing ? 'danger' : 'default'} loading={loading}
          compare={failing ? 'Last login was refused' : 'None'} />
      </MetricStrip>

      <Card padded={false} className="overflow-hidden">
        <CardHeader title="Delhivery B2B accounts"
          hint="Each account logs in with its own API username and password"
          actions={<>
            {accounts.length > 1 && (
              <Button size="sm" icon={<RefreshCw />} loading={busy === 'all'} onClick={connectAll}>Connect all</Button>
            )}
            <Button size="sm" variant="primary" icon={<Plus />}
              onClick={() => { setEditing({ env: 'test' }); setShowPw(false); setFormError(null); }}>
              Add account
            </Button>
          </>} />

        {loading ? <SkeletonRows rows={3} /> : error ? <ErrorState message={error} onRetry={load} /> :
          accounts.length === 0 ? (
            <EmptyState icon={<Truck />} title="No Delhivery accounts yet"
              message="Add the API username and password Delhivery gave you for each B2B account. Start with the test server."
              action={<Button variant="primary" size="sm" icon={<Plus />} onClick={() => setEditing({ env: 'test' })}>Add account</Button>} />
          ) : (
            <ul className="divide-y divide-line">
              {accounts.map(a => (
                <li key={a.id} className="px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-ink truncate">{a.name}</span>
                      <Badge tone={a.env === 'live' ? 'accent' : 'warning'}>{a.env === 'live' ? 'Live' : 'Test server'}</Badge>
                      <StatusPill a={a} />
                    </div>
                    <div className="text-xs text-ink-faint mt-0.5 truncate">
                      <span className="font-mono">{a.username}</span> · {ENV_HOST[a.env]} · last login {when(a.last_login_at)}
                    </div>
                    {!a.connected && a.last_error && (
                      <div className="text-xs text-danger-ink mt-0.5 break-words">{a.last_error}</div>
                    )}
                  </div>
                  {actions(a)}
                </li>
              ))}
            </ul>
          )}
      </Card>

      <Card>
        <div className="flex gap-2.5">
          <Info className="w-4 h-4 text-info shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-sm text-ink-soft space-y-1">
            <p className="font-medium text-ink">Getting API credentials</p>
            <p>Delhivery issues B2B API logins per account. Ask your Delhivery account manager (SPOC), or write to
              {' '}<span className="font-mono">b2b-tech@delhivery.com</span>, for an API username and password on the
              {' '}<b>test server</b> first, then live. The password is kept encrypted on this server and never sent back to the browser.</p>
          </div>
        </div>
      </Card>

      {editing && (
        <Modal onClose={() => setEditing(null)} title={editing.id ? 'Edit Delhivery account' : 'Add Delhivery account'}
          subtitle="We log in once now to check the details" size="md"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setEditing(null)}>Cancel</Button>
              <Button variant="primary" type="submit" form="dlv-form" loading={saving}>
                {editing.id ? 'Save' : 'Save and connect'}
              </Button>
            </div>
          }>
          <form id="dlv-form" onSubmit={save} className="space-y-3">
            <FormError message={formError} />
            <Field label="Account name" htmlFor="dlv-name" required hint="Your own label, e.g. the client or branch">
              <Input id="dlv-name" value={editing.name || ''} autoFocus
                onChange={e => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label="Delhivery server" hint={ENV_HOST[(editing.env || 'test') as Env]}>
              <Segmented<Env> label="Delhivery server" value={(editing.env || 'test') as Env}
                onChange={v => setEditing({ ...editing, env: v })} options={ENV_OPTIONS} />
            </Field>
            <Field label="API username" htmlFor="dlv-user" required>
              <Input id="dlv-user" value={editing.username || ''} autoComplete="off" spellCheck={false}
                onChange={e => setEditing({ ...editing, username: e.target.value })} />
            </Field>
            <Field label="API password" htmlFor="dlv-pw" required={!editing.id}
              hint={editing.id ? 'Leave empty to keep the saved password' : undefined}
              action={
                <button type="button" onClick={() => setShowPw(s => !s)}
                  className="text-xs text-ink-faint hover:text-ink inline-flex items-center gap-1 cursor-pointer">
                  {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}{showPw ? 'Hide' : 'Show'}
                </button>
              }>
              <Input id="dlv-pw" type={showPw ? 'text' : 'password'} value={editing.password || ''} autoComplete="new-password"
                onChange={e => setEditing({ ...editing, password: e.target.value })} />
            </Field>
            <Field label="Notes" htmlFor="dlv-notes">
              <Textarea id="dlv-notes" rows={2} value={editing.notes || ''}
                onChange={e => setEditing({ ...editing, notes: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}

      {tracking && (
        <Modal onClose={() => setTracking(null)} title="Test with an LR number"
          subtitle={`${tracking.name} · ${ENV_HOST[tracking.env]}`} size="md">
          <form onSubmit={runTrack} className="flex gap-2 items-end">
            <Field label="LR number" htmlFor="dlv-lr" className="flex-1">
              <Input id="dlv-lr" value={lr} autoFocus inputMode="numeric" onChange={e => setLr(e.target.value)} />
            </Field>
            <Button type="submit" variant="primary" loading={trackBusy} disabled={!lr.trim()}>Track</Button>
          </form>
          <p className="text-xs text-ink-faint mt-2">
            Calls <span className="font-mono">GET /v2/track/&lt;LR&gt;</span> with this account's token. Any answer other
            than "Unauthorized" means the login works, even "not found" for an LR from another account.
          </p>
          {trackResult && (
            <div className="mt-3">
              <div className="flex items-center gap-2 mb-1.5">
                <Badge tone={trackResult.ok ? 'positive' : 'danger'} dot>
                  {trackResult.http_status ? `HTTP ${trackResult.http_status}` : 'No answer'}
                </Badge>
                {trackResult.ms !== undefined && <span className="text-xs text-ink-faint">{trackResult.ms} ms</span>}
              </div>
              <pre className="text-xs bg-surface-sunken border border-line rounded-control p-2.5 overflow-auto max-h-72 whitespace-pre-wrap break-all">
                {JSON.stringify(trackResult.data, null, 2)}
              </pre>
            </div>
          )}
        </Modal>
      )}

      {removing && (
        <Modal onClose={() => setRemoving(null)} title="Remove this Delhivery account?" size="sm"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="danger" icon={<Trash2 />} loading={busy === removing.id} onClick={remove}>Remove</Button>
            </div>
          }>
          <p className="text-sm text-ink-soft">
            <b>{removing.name}</b> ({removing.username}) will be signed out and its saved password deleted.
            Nothing changes on Delhivery's side.
          </p>
        </Modal>
      )}

      {toast && <Toast message={toast.msg} tone={toast.tone} onDismiss={() => setToast(null)} />}
    </div>
  );
};
