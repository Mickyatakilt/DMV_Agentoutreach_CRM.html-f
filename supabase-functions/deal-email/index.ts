// deal-email — OWNER ONLY. Turns a Dispo deal email into a GoHighLevel campaign. verify_jwt = true.
// Body: { action:'test'|'count'|'send', property_id, subject, html, to (test), expect_count (send) }.
// 'send' only goes out if this exact subject+html was tested first, the buyer count still matches, and it was never sent before.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const BUYER_TAG = 'dmv buyer email';
const FROM_NAME = 'Deals', FROM_EMAIL = 'deals@mestate-properties.mestate.win', REPLY_TO = 'contact@mestate.info';
const GHL_USER = 'cicygsFE9hAaddSfdZKk'; // Micky A
const TZ = 'America/New_York';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
class Fail extends Error { status = 0; constructor(m: string, status = 0) { super(m); this.status = status; } }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await db.auth.getUser(jwt);
    const who = u?.user?.email?.toLowerCase() || '';
    const { data: me } = who ? await db.from('app_users').select('is_owner,disabled').ilike('email', who).maybeSingle() : { data: null };
    if (!me?.is_owner || me.disabled) return json({ ok: false, detail: 'Only the owner can send buyer emails.' }, 403);

    const b: any = await req.json().catch(() => ({}));
    const action = String(b.action || '');
    const { data: cfg } = await db.from('app_config').select('key,value').in('key', ['ghl_token', 'ghl_location_id']);
    const c = Object.fromEntries((cfg || []).map((r) => [r.key, r.value]));
    if (!c.ghl_token || !c.ghl_location_id) throw new Fail('GoHighLevel is not set up.');
    const base = `https://services.leadconnectorhq.com/emails/locations/${c.ghl_location_id}/campaigns`;
    const ghl = async (method: string, path: string, body?: unknown, idem?: string) => {
      const r = await fetch(base + path, {
        method,
        headers: { Authorization: 'Bearer ' + c.ghl_token, Version: 'v3', Accept: 'application/json', 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const t = await r.text();
      if (!r.ok) {
        console.error('ghl', method, path, r.status, t);
        if (r.status === 401 || r.status === 403) throw new Fail('GoHighLevel refused: the CRM key needs the "Email campaigns" permissions. (' + t.slice(0, 160) + ')', r.status);
        throw new Fail(`GoHighLevel error ${r.status}: ${t.slice(0, 250)}`, r.status);
      }
      return t ? JSON.parse(t) : {};
    };
    const audience = async () => {
      const o = await ghl('GET', `/audience-options?source=tag&limit=50&query=${encodeURIComponent(BUYER_TAG)}`);
      const tag = (o.options || []).find((x: any) => String(x.label).trim().toLowerCase() === BUYER_TAG);
      if (!tag?.id) throw new Fail(`Could not find the GoHighLevel tag "${BUYER_TAG}".`);
      const e = await ghl('POST', '/recipients/estimate', { type: 'tag', tagIds: [tag.id] });
      return { tagId: tag.id as string, count: Number(e.count) || 0 };
    };
    const lastSent = async (id: number) => {
      const { data } = await db.from('crm_deal_sends').select('created_at').eq('property_id', id).eq('kind', 'send').order('id', { ascending: false }).limit(1).maybeSingle();
      return data?.created_at || null;
    };
    if (action === 'count') return json({ ok: true, count: (await audience()).count, tag: BUYER_TAG, last_sent: await lastSent(Number(b.property_id) || 0) });

    const pid = Number(b.property_id), subject = String(b.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200), html = String(b.html || '');
    if (!pid || !subject || !html || html.length > 300000) throw new Fail('Save the deal first, then try again.');
    const { data: p } = await db.from('crm_properties').select('id,address').eq('id', pid).maybeSingle();
    if (!p) throw new Fail('Deal not found. Save it first.');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(subject + '\n' + html));
    const hash = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');

    if (action === 'test') {
      const to = String(b.to || '').trim();
      if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(to)) throw new Fail('Type the email address for the test.');
      const made = await ghl('POST', '/emails', { name: `Deal ${pid}: ${subject}`.slice(0, 120), editorType: 'html', editorContent: html, timeZone: TZ, userId: GHL_USER });
      await ghl('PATCH', `/emails/${made.id}`, { subject, fromName: FROM_NAME, fromEmail: FROM_EMAIL, userId: GHL_USER });
      await ghl('POST', `/emails/${made.id}/test`, { emails: [to], subject, fromName: FROM_NAME, fromEmail: FROM_EMAIL, userId: GHL_USER }, crypto.randomUUID());
      await db.from('crm_deal_sends').insert({ property_id: pid, kind: 'test', campaign_id: made.id, content_hash: hash });
      return json({ ok: true });
    }

    if (action === 'send') {
      const { data: t } = await db.from('crm_deal_sends').select('campaign_id').eq('property_id', pid).eq('kind', 'test').eq('content_hash', hash).order('id', { ascending: false }).limit(1).maybeSingle();
      if (!t) throw new Fail('Send yourself a test of this exact email first.');
      if (!b.resend && await lastSent(pid)) throw new Fail('This deal was already emailed. Press Send again to confirm a repeat.');
      const a = await audience();
      if (a.count !== Number(b.expect_count)) throw new Fail('The buyer count changed. Press Send again.');
      // Claim before sending: the unique index stops a second send of the same email.
      const { data: claim, error } = await db.from('crm_deal_sends').insert({ property_id: pid, kind: 'send', campaign_id: t.campaign_id, content_hash: hash, recipient_count: a.count }).select('id').single();
      if (error) throw new Fail('This exact email was already sent for this deal.');
      try {
        await ghl('POST', `/emails/${t.campaign_id}/schedule`, {
          scheduleType: 'immediate', timeZone: TZ, userId: GHL_USER, scheduleConfig: {},
          emailMeta: { subject, fromName: FROM_NAME, fromEmail: FROM_EMAIL, replyToAddress: REPLY_TO },
          recipients: { type: 'tag', tagIds: [a.tagId] },
        }, 'deal-send-' + claim.id);
      } catch (e) {
        // A clear refusal from GoHighLevel means nothing went out. Anything else: keep the claim so it cannot double send.
        if (e instanceof Fail && e.status >= 400 && e.status < 500) await db.from('crm_deal_sends').delete().eq('id', claim.id);
        else throw new Fail('GoHighLevel did not answer. Check Campaigns in GoHighLevel before trying again.');
        throw e;
      }
      return json({ ok: true, count: a.count });
    }
    return json({ ok: false, detail: 'Unknown action.' }, 400);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return json({ ok: false, detail: e instanceof Fail ? e.message : 'Something went wrong.' }, 200);
  }
});
