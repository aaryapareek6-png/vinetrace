// staff-admin: the only way people are added or changed on the server
// (docs/Sync-Design.md). Same rules as the phone (mobile/src/lib/access.ts):
//   * Admins manage staff; only the main Admin manages co-admins;
//     nobody manages the main Admin but themselves.
//   * Everyone may change their own name and password.
//   * "bootstrap" sets up the first main Admin, only while nobody exists.
// Deploy: Supabase dashboard -> Edge Functions -> new function "staff-admin"
// -> paste this file -> Deploy. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// are provided by Supabase itself; never put the service key in the app.

import { createClient } from 'jsr:@supabase/supabase-js@2';

type Staff = {
  person_id: string;
  auth_user_id: string | null;
  username: string;
  full_name: string;
  duties: string;
  is_owner: boolean;
  is_admin: boolean;
  active: boolean;
};

const DUTIES = ['survey', 'approve', 'lab', 'buying', 'harvest', 'weighing', 'belt', 'packing', 'cold', 'containers', 'farmers', 'reports', 'prices'];
const MIN_PASSWORD = 6;
const MIN_ADMIN_PASSWORD = 8;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const refuse = (code: string, status = 400) => reply({ error: code }, status);

const norm = (u: unknown) => String(u ?? '').trim().toLowerCase();
const emailFor = (username: string) => `${norm(username)}@vinetrace.invalid`;
const usernameOk = (u: string) => u.length >= 3 && u.length <= 32 && /^[a-z0-9._-]+$/.test(u);
const dutiesText = (d: unknown) => DUTIES.filter((x) => String(d ?? '').split(',').map((s) => s.trim()).includes(x)).join(',');
const isAdmin = (s: Staff) => s.is_owner || s.is_admin;

/** May `me` change `target`? (access.ts mayEditPerson) */
function mayEdit(me: Staff, target: Staff): boolean {
  if (me.person_id === target.person_id) return true;
  if (!isAdmin(me)) return false;
  if (target.is_owner) return false;
  if (target.is_admin) return me.is_owner;
  return true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return refuse('method', 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return refuse('badRequest');
  }
  const action = String(body.action ?? '');

  // ---- First main Admin, only while the company has nobody ----
  if (action === 'bootstrap') {
    const { count, error } = await db.from('staff').select('person_id', { count: 'exact', head: true });
    if (error) return refuse('server', 500);
    if ((count ?? 0) > 0) return refuse('companyExists', 409);
    const username = norm(body.username);
    const password = String(body.password ?? '');
    const fullName = String(body.full_name ?? '').trim();
    const personId = String(body.person_id ?? '');
    if (!usernameOk(username) || !fullName || !personId) return refuse('badRequest');
    if (password.length < MIN_ADMIN_PASSWORD) return refuse('shortPassword');
    const made = await db.auth.admin.createUser({ email: emailFor(username), password, email_confirm: true });
    if (made.error || !made.data.user) return refuse('usernameTaken', 409);
    const { error: e2 } = await db.from('staff').insert({
      person_id: personId, auth_user_id: made.data.user.id, username, full_name: fullName, duties: '', is_owner: true,
    });
    if (e2) {
      await db.auth.admin.deleteUser(made.data.user.id);
      return refuse('companyExists', 409);
    }
    return reply({ ok: true });
  }

  // ---- Everything else: the caller must be an active staff member ----
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await db.auth.getUser(jwt);
  if (!who?.user) return refuse('notLoggedIn', 401);
  const { data: me } = await db.from('staff').select('*').eq('auth_user_id', who.user.id).eq('active', true).maybeSingle<Staff>();
  if (!me) return refuse('notAllowed', 403);

  if (action === 'create') {
    if (!isAdmin(me)) return refuse('notAllowed', 403);
    const makeAdmin = body.is_admin === true;
    if (makeAdmin && !me.is_owner) return refuse('notAllowed', 403);
    const username = norm(body.username);
    const password = String(body.password ?? '');
    const fullName = String(body.full_name ?? '').trim();
    const personId = String(body.person_id ?? '');
    if (!usernameOk(username) || !fullName || !personId) return refuse('badRequest');
    if (password.length < (makeAdmin ? MIN_ADMIN_PASSWORD : MIN_PASSWORD)) return refuse('shortPassword');
    const made = await db.auth.admin.createUser({ email: emailFor(username), password, email_confirm: true });
    if (made.error || !made.data.user) return refuse('usernameTaken', 409);
    const { error } = await db.from('staff').insert({
      person_id: personId, auth_user_id: made.data.user.id, username, full_name: fullName,
      duties: dutiesText(body.duties), is_admin: makeAdmin, active: true,
    });
    if (error) {
      await db.auth.admin.deleteUser(made.data.user.id);
      return refuse('usernameTaken', 409);
    }
    return reply({ ok: true });
  }

  const { data: target } = await db.from('staff').select('*').eq('person_id', String(body.person_id ?? '')).maybeSingle<Staff>();
  if (!target) return refuse('notFound', 404);
  if (!mayEdit(me, target)) return refuse('notAllowed', 403);
  const self = me.person_id === target.person_id;

  if (action === 'update') {
    const change: Partial<Staff> = {};
    if (typeof body.full_name === 'string' && body.full_name.trim()) change.full_name = body.full_name.trim();
    if (!self || isAdmin(me)) {
      if (typeof body.duties === 'string') change.duties = dutiesText(body.duties);
    }
    if (!self) {
      if (typeof body.active === 'boolean') change.active = body.active;
      if (typeof body.is_admin === 'boolean') {
        if (!me.is_owner) return refuse('notAllowed', 403);
        change.is_admin = body.is_admin;
      }
    }
    if (Object.keys(change).length === 0) return reply({ ok: true });
    const { error } = await db.from('staff').update(change).eq('person_id', target.person_id);
    if (error) return refuse('server', 500);
    return reply({ ok: true });
  }

  if (action === 'setPassword') {
    const password = String(body.password ?? '');
    if (password.length < (isAdmin(target) ? MIN_ADMIN_PASSWORD : MIN_PASSWORD)) return refuse('shortPassword');
    if (!target.auth_user_id) return refuse('notFound', 404);
    const { error } = await db.auth.admin.updateUserById(target.auth_user_id, { password });
    if (error) return refuse('server', 500);
    return reply({ ok: true });
  }

  return refuse('badRequest');
});
