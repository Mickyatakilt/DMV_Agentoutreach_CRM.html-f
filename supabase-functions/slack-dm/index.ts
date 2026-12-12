// slack-dm — CRM -> status + import of Mike's DMs with Biruk, Zablon and their group chat (verify_jwt = true, staff only).
// Uses the user token saved by slack-oauth. ONLY conversations with the people in DM_NAMES are copied.
import { createClient } from 'jsr:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const NAMES = [/biruk/i, /zablon/i];
const CLIENT_ID = Deno.env.get('SLACK_CLIENT_ID') || '';
async function sl(tok: string, m: string, p: Record<string, string>) { const r = await fetch('https://slack.com/api/' + m + '?' + new URLSearchParams(p), { headers: { Authorization: 'Bearer ' + tok }, signal: AbortSignal.timeout(20000) }); return await r.json().catch(() => ({ ok: false })); }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  let p: any = {}; try { p = await req.json(); } catch { /* */ }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const { data: ud } = await admin.auth.getUser(jwt);
  if (!ud?.user) return json({ error: 'Not authenticated' }, 401);
  const { data: me } = await admin.from('app_users').select('role, disabled').eq('id', ud.user.id).maybeSingle();
  if (!me || me.disabled || me.role === 'recipient') return json({ error: 'Access denied' }, 403);
  const { data: toks } = await admin.from('crm_slack_user_tokens').select('*');
  const connectUrl = 'https://slack.com/oauth/v2/authorize?client_id=' + encodeURIComponent(CLIENT_ID) + '&user_scope=' + encodeURIComponent('im:history,im:read,mpim:history,mpim:read,users:read,chat:write') + '&redirect_uri=' + encodeURIComponent('https://jwctfsapxrdzznjaaufo.supabase.co/functions/v1/slack-oauth');
  if (p.action === 'status') return json({ connected: !!(toks && toks.length), who: toks && toks[0] ? toks[0].slack_user_name : null, connect_url: CLIENT_ID ? connectUrl : null });
  if (p.action === 'send') {
    const channel = String(p.channel || ''), text = String(p.text || '').trim();
    if (!channel || !text) return json({ error: 'Write a message first.' }, 400);
    if (!toks || !toks.length) return json({ error: 'Slack login is not connected yet.' }, 200);
    const { data: known } = await admin.from('crm_slack_messages').select('id').eq('channel_id', channel).eq('via', 'user').limit(1);
    if (!known || !known.length) return json({ error: 'That conversation is not one of your copied DMs.' }, 403);
    if (p.client_id) { const { data: d } = await admin.from('crm_slack_messages').select('id').eq('client_id', String(p.client_id)).limit(1); if (d && d.length) return json({ ok: true, duplicate: true }); }
    const t0 = toks[0];
    const r = await fetch('https://slack.com/api/chat.postMessage', { method: 'POST', headers: { Authorization: 'Bearer ' + t0.token, 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ channel, text: text.slice(0, 3900) }), signal: AbortSignal.timeout(15000) });
    const j: any = await r.json().catch(() => ({ ok: false }));
    if (!j.ok) return json({ error: 'Slack: ' + (j.error === 'missing_scope' ? 'reply permission missing. Click Connect my Slack again and Allow.' : j.error) }, 200);
    const { data: ref } = await admin.from('crm_slack_messages').select('channel_name,channel_type').eq('channel_id', channel).limit(1);
    await admin.from('crm_slack_messages').insert({ channel_id: channel, channel_name: ref && ref[0] ? ref[0].channel_name : channel, channel_type: ref && ref[0] ? ref[0].channel_type : 'im', ts: String(j.ts), direction: 'out', slack_user_id: t0.slack_user_id, slack_user_name: t0.slack_user_name, sent_by: t0.slack_user_name, body: text, via: 'user', client_id: p.client_id ? String(p.client_id) : null, read_at: new Date().toISOString() });
    return json({ ok: true });
  }
  if (p.action !== 'sync') return json({ error: 'Unknown action' }, 400);
  if (!toks || !toks.length) return json({ error: 'Slack login is not connected yet.', code: 'not_connected' }, 200);
  const days = Math.min(30, Math.max(1, Number(p.days) || 7)), oldest = String(Math.floor(Date.now() / 1000) - days * 86400);
  const report: any[] = []; let added = 0;
  const nameCache = new Map<string, string>();
  for (const t of toks) {
    const tok = t.token as string, mike = t.slack_user_id as string;
    const nm = async (id: string) => { if (nameCache.has(id)) return nameCache.get(id)!; const u: any = await sl(tok, 'users.info', { user: id }); const n = u?.user?.profile?.display_name || u?.user?.real_name || u?.user?.name || id; nameCache.set(id, n); return n; };
    const convs: any[] = []; let cursor = '';
    for (let i = 0; i < 6; i++) { const j: any = await sl(tok, 'users.conversations', { types: 'im,mpim', limit: '200', exclude_archived: 'true', ...(cursor ? { cursor } : {}) }); if (!j.ok) return json({ error: 'Slack: ' + j.error + (j.error === 'missing_scope' ? ' (reconnect Slack)' : '') }, 502); convs.push(...(j.channels || [])); cursor = j.response_metadata?.next_cursor || ''; if (!cursor) break; }
    for (const c of convs) {
      let label = '', members: string[] = [], type = 'im';
      if (c.is_im) { label = await nm(c.user); members = [label]; }
      else { type = 'group'; const mm: any = await sl(tok, 'conversations.members', { channel: c.id, limit: '50' }); const ids = (mm.members || []).filter((x: string) => x !== mike); members = []; for (const id of ids) members.push(await nm(id)); label = members.join(', '); }
      const ok = c.is_im ? NAMES.some((re) => re.test(label)) : NAMES.every((re) => members.some((n) => re.test(n)));
      if (!ok) continue; // never touch other DMs
      const h: any = await sl(tok, 'conversations.history', { channel: c.id, oldest, limit: '200' });
      if (!h.ok) { report.push({ conv: label, error: h.error }); continue; }
      let n = 0;
      for (const m of (h.messages || []).reverse()) {
        if (m.subtype && !['file_share', 'thread_broadcast'].includes(m.subtype)) continue;
        const who = m.user ? await nm(m.user) : (m.username || 'Slack'), mine = m.user === mike;
        let body = String(m.text || '').replace(/<@([UW][A-Z0-9]+)>/g, '@user').replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        if (Array.isArray(m.files) && m.files.length) body += (body ? '\n' : '') + m.files.map((f: any) => '[file: ' + (f.name || 'attachment') + ']').join(' ');
        const { error } = await admin.from('crm_slack_messages').insert({ channel_id: c.id, channel_name: label, channel_type: type, ts: String(m.ts), thread_ts: null, direction: mine ? 'out' : 'in', slack_user_id: m.user || null, slack_user_name: who, sent_by: mine ? who : null, body, via: 'user', read_at: (mine || !p.fresh) ? new Date().toISOString() : null });
        if (!error) { n++; added++; }
      }
      report.push({ conv: label, type, added: n });
    }
  }
  return json({ ok: true, added, conversations: report });
});
