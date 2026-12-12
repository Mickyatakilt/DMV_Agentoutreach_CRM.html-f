// slack-events — Slack Events API webhook (verify_jwt = false; protected by Slack's signing-secret HMAC).
// Saves every message the CRM bot can see (channels it was invited to, group chats, DMs to the bot) into crm_slack_messages.
// A reply inside a thread started from a lead/task is linked to that lead automatically.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SIGNING = Deno.env.get('SLACK_SIGNING_SECRET') || '';
const TOKEN = Deno.env.get('SLACK_BOT_TOKEN') || '';
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function verify(req: Request, raw: string): Promise<boolean> {
  const ts = req.headers.get('x-slack-request-timestamp') || '';
  const sig = req.headers.get('x-slack-signature') || '';
  if (!SIGNING || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(SIGNING), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hex(await crypto.subtle.sign('HMAC', key, enc.encode('v0:' + ts + ':' + raw)));
  const want = 'v0=' + mac;
  if (want.length !== sig.length) return false;
  let d = 0; for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return d === 0;
}
async function slack(method: string, params: Record<string, string>) {
  const r = await fetch('https://slack.com/api/' + method + '?' + new URLSearchParams(params), { headers: { Authorization: 'Bearer ' + TOKEN }, signal: AbortSignal.timeout(8000) });
  return await r.json().catch(() => ({}));
}
const userCache = new Map<string, string>();
async function userName(id: string) {
  if (!id) return '';
  if (userCache.has(id)) return userCache.get(id)!;
  const j: any = await slack('users.info', { user: id });
  const n = j?.user?.profile?.display_name || j?.user?.real_name || j?.user?.name || id;
  userCache.set(id, n); return n;
}
// swap <@U123> mentions and <#C123|name> / <url|label> for readable text
async function clean(text: string) {
  let t = String(text || '');
  const ids = [...new Set([...t.matchAll(/<@([UW][A-Z0-9]+)>/g)].map((m) => m[1]))];
  for (const id of ids) t = t.split('<@' + id + '>').join('@' + await userName(id));
  t = t.replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1').replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)').replace(/<(https?:[^>]+)>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return t;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const raw = await req.text();
  if (!(await verify(req, raw))) return json({ ok: false, reason: 'bad_signature' }, 401);
  let ev: any; try { ev = JSON.parse(raw); } catch { return json({ ok: false }, 400); }
  if (ev.type === 'url_verification') return new Response(String(ev.challenge || ''), { headers: { 'Content-Type': 'text/plain' } });
  if (ev.type !== 'event_callback') return json({ ok: true });
  const m = ev.event || {};
  if (m.type !== 'message') return json({ ok: true, ignored: m.type });
  // keep normal messages + file shares; skip edits/deletes/joins/etc.
  if (m.subtype && !['file_share', 'thread_broadcast'].includes(m.subtype)) return json({ ok: true, ignored: m.subtype });
  if (m.bot_id || m.bot_profile) return json({ ok: true, ignored: 'bot' }); // our own posts are saved when we send them

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    const channel = String(m.channel || '');
    const ctype = m.channel_type === 'im' ? 'im' : (m.channel_type === 'group' || m.channel_type === 'mpim') ? 'group' : 'channel';
    let cname = '';
    if (ctype === 'im') cname = await userName(String(m.user || '')); // DM named after the person
    else { const c: any = await slack('conversations.info', { channel }); cname = c?.channel?.name || channel; }
    const { data: kn } = await admin.from('crm_slack_messages').select('channel_name').eq('channel_id', channel).eq('via', 'user').limit(1);
    const viaUser = !!(kn && kn.length); if (viaUser) cname = kn![0].channel_name || cname;
    let kind: string | null = null, rid: string | null = null;
    if (m.thread_ts) {
      const { data: th } = await admin.from('crm_slack_threads').select('record_kind,record_id').eq('channel_id', channel).eq('thread_ts', String(m.thread_ts)).limit(1);
      if (th && th[0]) { kind = th[0].record_kind; rid = th[0].record_id; }
    }
    let body = await clean(m.text || '');
    if (Array.isArray(m.files) && m.files.length) body += (body ? '\n' : '') + m.files.map((f: any) => '[file: ' + (f.name || 'attachment') + ']').join(' ');
    const { data: mineRows } = await admin.from('crm_slack_user_tokens').select('slack_user_id').eq('slack_user_id', String(m.user || '')).limit(1);
    const isMine = !!(mineRows && mineRows.length);
    const { error } = await admin.from('crm_slack_messages').insert({
      channel_id: channel, channel_name: cname, channel_type: ctype, ts: String(m.ts), thread_ts: m.thread_ts ? String(m.thread_ts) : null,
      direction: isMine ? 'out' : 'in', slack_user_id: String(m.user || ''), slack_user_name: await userName(String(m.user || '')), sent_by: isMine ? await userName(String(m.user || '')) : null, body, via: viaUser ? 'user' : null, record_kind: kind, record_id: rid, read_at: isMine ? new Date().toISOString() : null,
    });
    if (error && !String(error.message).includes('duplicate')) { console.error('slack-events insert', error.message); return json({ ok: false, error: error.message }, 500); }
    return json({ ok: true, linked: !!kind });
  } catch (e) {
    console.error('slack-events', (e as Error).message);
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
