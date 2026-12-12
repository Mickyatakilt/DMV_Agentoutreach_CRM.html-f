// slack-api — CRM -> Slack (verify_jwt = true; also checks the caller is an enabled, non-recipient CRM user).
// actions: status | channels | send | start_thread | backfill
import { createClient } from 'jsr:@supabase/supabase-js@2';

const TOKEN = Deno.env.get('SLACK_BOT_TOKEN') || '';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

async function sl(method: string, body?: Record<string, unknown>, get = false) {
  const url = 'https://slack.com/api/' + method;
  const r = get
    ? await fetch(url + '?' + new URLSearchParams(body as Record<string, string>), { headers: { Authorization: 'Bearer ' + TOKEN }, signal: AbortSignal.timeout(15000) })
    : await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(15000) });
  return await r.json().catch(() => ({ ok: false, error: 'bad_response' }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let p: any; try { p = await req.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json({ error: 'Not authenticated' }, 401);
  const { data: ud, error: ue } = await admin.auth.getUser(jwt);
  if (ue || !ud?.user) return json({ error: 'Invalid session' }, 401);
  const { data: me } = await admin.from('app_users').select('role, disabled, name, email').eq('id', ud.user.id).maybeSingle();
  if (!me || me.disabled || me.role === 'recipient') return json({ error: 'Access denied' }, 403);
  const who = me.name || me.email || 'CRM';
  const action = String(p.action || '');

  if (!TOKEN) return json({ error: 'Slack is not connected yet (bot token missing).', code: 'no_token' }, 200);

  if (action === 'status') {
    const a = await sl('auth.test', {});
    return json({ ok: !!a.ok, team: a.team, bot: a.user, error: a.error });
  }
  if (action === 'channels') {
    const out: any[] = []; let cursor = '';
    for (let i = 0; i < 5; i++) {
      const j = await sl('conversations.list', { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200', ...(cursor ? { cursor } : {}) }, true);
      if (!j.ok) return json({ error: 'Slack: ' + j.error }, 502);
      for (const c of j.channels || []) out.push({ id: c.id, name: c.name, member: !!c.is_member, private: !!c.is_private });
      cursor = j.response_metadata?.next_cursor || ''; if (!cursor) break;
    }
    out.sort((a, b) => Number(b.member) - Number(a.member) || a.name.localeCompare(b.name));
    return json({ channels: out });
  }
  // post a message (new, or inside a thread). Saved in the CRM right away.
  async function post(channel: string, text: string, thread_ts: string | null, kind: string | null, rid: string | null, client_id: string | null) {
    if (client_id) { const { data: d } = await admin.from('crm_slack_messages').select('id').eq('client_id', client_id).limit(1); if (d && d.length) return { ok: true, duplicate: true } as any; }
    // post as the CRM person's name when the app has the chat:write.customize scope, else prefix the name
    let j: any = await sl('chat.postMessage', { channel, text, username: who, ...(thread_ts ? { thread_ts } : {}) });
    if (!j.ok && (j.error === 'missing_scope')) j = await sl('chat.postMessage', { channel, text: '*' + who + ':* ' + text, ...(thread_ts ? { thread_ts } : {}) });
    if (!j.ok) return j;
    const ci: any = await sl('conversations.info', { channel }, true);
    const ctype = ci?.channel?.is_im ? 'im' : (ci?.channel?.is_private || ci?.channel?.is_mpim) ? 'group' : 'channel';
    let cname = ci?.channel?.name || channel;
    if (ctype === 'im' && ci?.channel?.user) { const u: any = await sl('users.info', { user: ci.channel.user }, true); cname = u?.user?.profile?.display_name || u?.user?.real_name || cname; }
    await admin.from('crm_slack_messages').insert({
      channel_id: channel, channel_name: cname, channel_type: ctype, ts: String(j.ts), thread_ts: thread_ts, direction: 'out', sent_by: who,
      slack_user_name: who, body: text, record_kind: kind, record_id: rid, client_id, read_at: new Date().toISOString(),
    });
    return j;
  }

  if (action === 'send') {
    const channel = String(p.channel || ''), text = String(p.text || '').trim();
    if (!channel || !text) return json({ error: 'Pick a conversation and write a message.' }, 400);
    const thread_ts = p.thread_ts ? String(p.thread_ts) : null;
    const kind = p.record_kind === 'lead' || p.record_kind === 'task' ? p.record_kind : null;
    const j = await post(channel, text.slice(0, 3900), thread_ts, kind, kind ? String(p.record_id || '') : null, p.client_id ? String(p.client_id) : null);
    if (!j.ok) return json({ error: 'Slack: ' + (j.error === 'not_in_channel' ? 'the CRM bot is not in that channel. In Slack type /invite @MEstate CRM there.' : j.error) }, 502);
    return json({ ok: true });
  }
  // open (or re-use) the Slack thread for one lead/task
  if (action === 'start_thread') {
    const kind = p.record_kind === 'task' ? 'task' : 'lead', rid = String(p.record_id || ''), channel = String(p.channel || '');
    if (!rid || !channel) return json({ error: 'Pick a channel first.' }, 400);
    const { data: ex } = await admin.from('crm_slack_threads').select('*').eq('record_kind', kind).eq('record_id', rid).limit(1);
    if (ex && ex[0]) return json({ ok: true, thread: ex[0], existing: true });
    const { data: rec } = await admin.from(kind === 'task' ? 'jv_leads' : 'leads').select('*').eq('id', rid).maybeSingle();
    if (!rec) return json({ error: (kind === 'task' ? 'Task' : 'Lead') + ' not found' }, 404);
    const lines = ['*' + who + '* opened a thread for this ' + (kind === 'task' ? 'task' : 'lead') + ':', '*' + (rec.address || rec.location || 'No address') + '*'];
    if (rec.name) lines.push('Owner: ' + rec.name);
    if (rec.phone) lines.push('Phone: ' + rec.phone);
    const price = rec.offer || rec.asking_price; if (price) lines.push((kind === 'task' ? 'Asking: ' : 'Offer: ') + price);
    const crm = Deno.env.get('CRM_URL'); if (crm) lines.push('<' + crm + '?open=' + kind + '&id=' + rid + '|Open in CRM>');
    lines.push('_Reply in this thread; it shows on the lead in the CRM._');
    const j = await sl('chat.postMessage', { channel, text: lines.join('\n') });
    if (!j.ok) return json({ error: 'Slack: ' + (j.error === 'not_in_channel' ? 'the CRM bot is not in that channel. In Slack type /invite @MEstate CRM there.' : j.error) }, 502);
    const ci: any = await sl('conversations.info', { channel }, true);
    const { data: th, error } = await admin.from('crm_slack_threads').insert({ record_kind: kind, record_id: rid, channel_id: channel, channel_name: ci?.channel?.name || channel, thread_ts: String(j.ts), created_by: who }).select().single();
    if (error) return json({ error: error.message }, 500);
    await admin.from('crm_slack_messages').insert({ channel_id: channel, channel_name: ci?.channel?.name || channel, channel_type: ci?.channel?.is_private ? 'group' : 'channel', ts: String(j.ts), thread_ts: String(j.ts), direction: 'out', sent_by: who, slack_user_name: who, body: lines.join('\n'), record_kind: kind, record_id: rid, read_at: new Date().toISOString() });
    return json({ ok: true, thread: th });
  }
  // pull recent history of a channel the bot is in (messages from before the CRM was connected)
  if (action === 'backfill') {
    const channel = String(p.channel || ''); if (!channel) return json({ error: 'Missing channel' }, 400);
    const j = await sl('conversations.history', { channel, limit: '50' }, true);
    if (!j.ok) return json({ error: 'Slack: ' + j.error }, 502);
    const ci: any = await sl('conversations.info', { channel }, true);
    const ctype = ci?.channel?.is_im ? 'im' : (ci?.channel?.is_private || ci?.channel?.is_mpim) ? 'group' : 'channel';
    const names = new Map<string, string>(); let n = 0;
    for (const m of (j.messages || []).reverse()) {
      if (m.subtype && m.subtype !== 'file_share') continue;
      const isBot = !!(m.bot_id || m.bot_profile);
      let nm = isBot ? (m.username || m.bot_profile?.name || 'Bot') : '';
      if (!isBot && m.user) { if (!names.has(m.user)) { const u: any = await sl('users.info', { user: m.user }, true); names.set(m.user, u?.user?.profile?.display_name || u?.user?.real_name || m.user); } nm = names.get(m.user)!; }
      const { error } = await admin.from('crm_slack_messages').insert({ channel_id: channel, channel_name: ci?.channel?.name || channel, channel_type: ctype, ts: String(m.ts), thread_ts: m.thread_ts ? String(m.thread_ts) : null, direction: isBot ? 'out' : 'in', slack_user_id: m.user || null, slack_user_name: nm, sent_by: isBot ? nm : null, body: String(m.text || '').replace(/<@([UW][A-Z0-9]+)>/g, '@user').replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)'), read_at: new Date().toISOString() });
      if (!error) n++;
    }
    return json({ ok: true, added: n });
  }
  return json({ error: 'Unknown action' }, 400);
});
