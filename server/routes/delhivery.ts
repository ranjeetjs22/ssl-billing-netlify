import { Router, Request, Response } from 'express';
import * as db from '../db.js';
import { authMiddleware, requireAdmin } from '../auth.js';
import * as dlv from '../delhivery.js';

/**
 * Delhivery B2B accounts: the connections the Delhivery hub works through.
 * Admin only, because each row holds a Delhivery login.
 */
export const delhiveryRouter = Router();
delhiveryRouter.use('/delhivery', authMiddleware, requireAdmin);

const ENVS = Object.keys(dlv.ENVIRONMENTS);

async function findAccount(id: string) {
  return db.selectOne(dlv.TABLE, { id: `eq.${id}` });
}

/** What the screen shows after a connect attempt: no token, only the outcome. */
const attempt = (r: dlv.RawResult, ok: boolean, error?: string) => ({
  ok, error: error || null, http_status: r.status, ms: r.ms, url: r.url,
});

delhiveryRouter.get('/delhivery/environments', (_req: Request, res: Response) => {
  res.json(Object.entries(dlv.ENVIRONMENTS).map(([key, url]) => ({ key, url })));
});

delhiveryRouter.get('/delhivery/accounts', async (_req: Request, res: Response) => {
  try {
    const rows = await db.select(dlv.TABLE, { order: 'name.asc' });
    res.json(rows.map(dlv.publicAccount));
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

/** Save an account and try the login straight away. */
delhiveryRouter.post('/delhivery/accounts', async (req: Request, res: Response) => {
  try {
    const name = String(req.body?.name || '').trim();
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const env = String(req.body?.env || 'test');
    if (!name || !username || !password) {
      return res.status(400).json({ detail: 'Enter a name, the Delhivery API username and its password.' });
    }
    if (!ENVS.includes(env)) return res.status(400).json({ detail: `Environment must be one of: ${ENVS.join(', ')}.` });

    const rows = await db.select(dlv.TABLE);
    if (rows.some((r: any) => r.env === env && String(r.username).toLowerCase() === username.toLowerCase())) {
      return res.status(409).json({ detail: `The ${env} username "${username}" is already connected.` });
    }

    const row = await db.insert(dlv.TABLE, {
      name, env, username,
      password_enc: await dlv.encrypt(password),
      notes: String(req.body?.notes || '').trim(),
      created_at: new Date().toISOString(),
    });
    const l = await dlv.login(row);
    const fresh = await findAccount(row.id);
    res.status(201).json({ account: dlv.publicAccount(fresh || row), login: attempt(l.result, l.ok, l.error) });
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

/** Edit name/environment/username; a new password is optional. Changing the login drops the old token. */
delhiveryRouter.put('/delhivery/accounts/:id', async (req: Request, res: Response) => {
  try {
    const acc = await findAccount(req.params.id);
    if (!acc) return res.status(404).json({ detail: 'This Delhivery account could not be found.' });

    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (req.body?.name !== undefined) patch.name = String(req.body.name).trim() || acc.name;
    if (req.body?.notes !== undefined) patch.notes = String(req.body.notes).trim();
    if (req.body?.env !== undefined) {
      if (!ENVS.includes(String(req.body.env))) return res.status(400).json({ detail: `Environment must be one of: ${ENVS.join(', ')}.` });
      patch.env = String(req.body.env);
    }
    if (req.body?.username !== undefined && String(req.body.username).trim()) patch.username = String(req.body.username).trim();
    if (req.body?.password) patch.password_enc = await dlv.encrypt(String(req.body.password));

    const loginChanged = ['env', 'username', 'password_enc'].some(k => k in patch && patch[k] !== acc[k]);
    if (loginChanged) Object.assign(patch, { token_enc: null, token_expires_at: null, last_error: null });

    const row = await db.update(dlv.TABLE, { id: `eq.${acc.id}` }, patch);
    res.json(dlv.publicAccount(row || { ...acc, ...patch }));
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

delhiveryRouter.delete('/delhivery/accounts/:id', async (req: Request, res: Response) => {
  try {
    const acc = await findAccount(req.params.id);
    if (acc) {
      await dlv.logout(acc).catch(() => null);
      await db.remove(dlv.TABLE, { id: `eq.${acc.id}` });
    }
    res.json({ deleted: true });
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

/** Log in now (fresh token), whatever the state of the current one. */
delhiveryRouter.post('/delhivery/accounts/:id/connect', async (req: Request, res: Response) => {
  try {
    const acc = await findAccount(req.params.id);
    if (!acc) return res.status(404).json({ detail: 'This Delhivery account could not be found.' });
    const l = await dlv.login(acc);
    const fresh = await findAccount(acc.id);
    res.json({ account: dlv.publicAccount(fresh || acc), login: attempt(l.result, l.ok, l.error) });
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

/** Connect every account at once; one failure does not stop the others. */
delhiveryRouter.post('/delhivery/connect-all', async (_req: Request, res: Response) => {
  try {
    const rows = await db.select(dlv.TABLE, { order: 'name.asc' });
    const results = await Promise.all(rows.map(async (acc: any) => {
      const l = await dlv.login(acc).catch((e: any) => ({ ok: false, error: e.message, result: null as any }));
      return { id: acc.id, ok: l.ok, error: l.error || null };
    }));
    const fresh = await db.select(dlv.TABLE, { order: 'name.asc' });
    res.json({ results, accounts: fresh.map(dlv.publicAccount) });
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

delhiveryRouter.post('/delhivery/accounts/:id/disconnect', async (req: Request, res: Response) => {
  try {
    const acc = await findAccount(req.params.id);
    if (!acc) return res.status(404).json({ detail: 'This Delhivery account could not be found.' });
    const r = await dlv.logout(acc);
    const fresh = await findAccount(acc.id);
    res.json({ account: dlv.publicAccount(fresh || acc), logout_status: r?.status ?? null });
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});

/**
 * POC: track one LR through a given account. It proves the stored token works
 * against a real endpoint, not just the login.
 */
delhiveryRouter.get('/delhivery/accounts/:id/track/:lrnum', async (req: Request, res: Response) => {
  try {
    const acc = await findAccount(req.params.id);
    if (!acc) return res.status(404).json({ detail: 'This Delhivery account could not be found.' });
    const lr = encodeURIComponent(String(req.params.lrnum).trim());
    const r = await dlv.call(acc, 'GET', `/v2/track/${lr}`);
    res.json({ ok: r.ok, http_status: r.status, ms: r.ms, data: r.data });
  } catch (err: any) {
    res.status(500).json({ detail: err.message });
  }
});
