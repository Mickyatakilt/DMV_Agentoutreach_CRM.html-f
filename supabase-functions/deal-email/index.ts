// deal-email — OWNER ONLY. Turns a Dispo deal email into a GoHighLevel campaign. verify_jwt = true.
// Body: { action:'test'|'count'|'send', property_id, subject, html, to (test), expect_count (send) }.
// 'send' only goes out if this exact subject+html was tested first, the buyer count still matches, and it was never sent before.
// test/send/resend refuse an email that is missing anything saved on the deal (see missingFrom).
// 'unopened_check' works out who got this deal's last email and did not open THAT email (in batches, call until done).
// 'resend_unopened' sends to exactly those people. 'send' with resend:true sends to everyone again.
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
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
class Fail extends Error { status = 0; constructor(m: string, status = 0) { super(m); this.status = status; } }

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const squash = (s: string) => decode(s.replace(/<[^>]*>/g, ' ')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const money = (v: unknown) => {
  const m = String(v ?? '').replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)([km])?$/i);
  return m && +m[1] ? String(Math.round(+m[1] * (!m[2] ? 1 : /k/i.test(m[2]) ? 1000 : 1000000))) : String(v ?? '');
};
// Plain boxes are typed text, so "<" in them is a character, not a tag.
const plain = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// Every filled box on the saved deal must be in the email, in its own place. Returns the names of what is not.
function missingFrom(p: any, html: string): string[] {
  const body = html.replace(/<style[\s\S]*?<\/style>/gi, '');
  const lines = body.replace(/<[^>]*>/g, '\n').split('\n').map((x) => decode(x).trim()).filter(Boolean);
  const seen = lines.map(plain).join(''), raw = decode(body), e = p.email_fields || {}, out: string[] = [];
  const filled = (v: unknown) => String(v ?? '').trim() !== '';
  // A number must sit right next to its own label: "3" then "BEDS", "ASKING" then "$450,000".
  const beside = (name: string, v: unknown, label: string, before: boolean) => {
    if (!filled(v)) return;
    const ok = lines.some((x, i) => x === label && plain(lines[before ? i - 1 : i + 1]) === plain(v) &&
      String(lines[before ? i - 1 : i + 1]).replace(/[^\d.]/g, '') === String(v).replace(/[^\d.]/g, ''));
    if (!ok) out.push(name);
  };
  const after = (heading: string) => {
    const i = seen.indexOf(plain(heading)), end = seen.indexOf('interestedinthisdeal', i);
    return i < 0 ? '' : seen.slice(i, end < 0 ? undefined : end);
  };
  const text = (name: string, v: unknown, where = seen) => {
    if (filled(v) && String(v).split('\n').map(plain).filter(Boolean).some((x) => !where.includes(x))) out.push(name);
  };
  const rich = (name: string, v: unknown, heading: string) => {
    const where = after(heading);
    const parts = String(v ?? '').split(/<br\s*\/?>|<\/?(?:p|li|ul|ol|div)[^>]*>|\n/i).map(squash).filter(Boolean);
    if (parts.some((x) => !where.includes(x))) out.push(name);
  };
  const file = (name: string, v: unknown) => {
    const u = String(v ?? '').trim();
    if (/^https?:\/\//i.test(u) && !raw.includes('"' + u + '"')) out.push(name);
  };
  beside('price', money(p.price), 'ASKING', false); beside('ARV', money(p.arv), 'PROJECTED ARV', false);
  beside('beds', p.beds, 'BEDS', true); beside('baths', p.baths, 'BATHS', true); beside('square feet', p.sqft, 'SQ FT', true);
  beside('basement', p.basement, 'BASEMENT', true); beside('rehab level', e.rehab, 'REHAB', true);
  rich('description', p.description, 'PROPERTY DETAILS'); rich('comps text', p.comps, 'COMPARABLE SALES'); rich('notes', p.notes, 'DEAL NOTES');
  text('headline', e.headline); text('highlights', e.highlights, after('DEAL HIGHLIGHTS')); text('comp note', e.compNote);
  text('city', e.cityState); text('address', e.publicAddress);
  for (const c of e.comps || []) { text('comp address', c?.addr); text('comp price', money(c?.price)); }
  file('front photo', p.header_photo); file('photos link', p.photos_link);
  for (const u of p.photos || []) file('photos', u);
  for (const u of p.comps_photos || []) file('comp pictures', u);
  return [...new Set(out)];
}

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
    const used = async (campaign: string) => !!(await db.from('crm_deal_sends').select('id').eq('kind', 'send').eq('campaign_id', campaign).limit(1).maybeSingle()).data;
    const lastSent = async (id: number) => {
      const { data } = await db.from('crm_deal_sends').select('created_at').eq('property_id', id).eq('kind', 'send').order('id', { ascending: false }).limit(1).maybeSingle();
      return data?.created_at || null;
    };
    const api = async (method: string, path: string, version: string, body?: unknown): Promise<any> => {
      for (let n = 0; ; n++) {
        const r = await fetch('https://services.leadconnectorhq.com' + path, {
          method, headers: { Authorization: 'Bearer ' + c.ghl_token, Version: version, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
        });
        if (r.ok) return await r.json();
        if (r.status === 429 && n < 5) { await wait(3000); continue; }
        console.error('ghl', method, path, r.status, await r.text());
        throw new Fail('Could not read who opened from GoHighLevel. Nothing was sent.');
      }
    };
    // Buyer-tag contacts we may email (no opted-out, bad or missing address).
    const buyers = async (extra: unknown[] = []) => {
      const ids: string[] = [];
      let after: unknown;
      for (let page = 0; page < 60; page++) {
        const list = (await api('POST', '/contacts/search', '2021-07-28', {
          locationId: c.ghl_location_id, pageLimit: 500, filters: [{ field: 'tags', operator: 'eq', value: BUYER_TAG }, ...extra], ...(after ? { searchAfter: after } : {}),
        })).contacts || [];
        for (const x of list) {
          const off = String(x.dndSettings?.Email?.status || '').toLowerCase();
          if (x.email && x.validEmail !== false && x.dnd !== true && off !== 'active' && off !== 'permanent') ids.push(x.id);
        }
        if (list.length < 500) return ids;
        after = list[list.length - 1].searchAfter;
        if (!after) break;
      }
      throw new Fail('The buyer list was too big to read. Nothing was sent.');
    };
    // The last send to everyone, plus any "unopened" follow-ups after it.
    const lastRound = async (id: number) => {
      const { data } = await db.from('crm_deal_sends').select('campaign_id,content_hash,created_at,recipient_count').eq('property_id', id).eq('kind', 'send').order('created_at', { ascending: true }).limit(200);
      // A send that failed can leave a row behind. GoHighLevel still calls that campaign a draft, so skip it.
      const rows: any[] = [];
      for (const r of data || []) {
        const camp = await ghl('GET', `/emails/${r.campaign_id}`);
        if (String(camp.status).toLowerCase() !== 'draft') rows.push({ ...r, subject: camp.subject });
      }
      let start = -1;
      rows.forEach((r: any, i: number) => { if (!String(r.content_hash).startsWith('unopened:')) start = i; });
      if (start < 0) throw new Fail('This deal has not been sent to buyers yet.');
      return rows.slice(start);
    };
    // One GoHighLevel message per person per send: { contactId: [messageId, ...] }.
    // Two deals can share a subject, so the email must also carry this deal's own buyer link.
    const recipients = async (rounds: any[], tokens: string[]) => {
      const got: Record<string, string[]> = {};
      for (const round of rounds) {
        const subject = round.subject;
        // Sends made by hand in GoHighLevel (before this button) have no buyer link in them.
        const byHand = String(round.content_hash).includes('ghl:');
        const t = new Date(round.created_at).getTime();
        const q = `/conversations/messages/export?locationId=${c.ghl_location_id}&channel=Email&limit=500&startDate=${new Date(t - 600000).toISOString()}&endDate=${new Date(t + 6 * 3600000).toISOString()}`;
        let cursor = '', found = 0;
        for (let page = 0; ; page++) {
          if (page >= 60) throw new Fail('Too many emails to read for that day. Nothing was sent.');
          const j = await api('GET', q + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), '2021-04-15');
          for (const m of j.messages || []) {
            if (m.source !== 'campaign' || m.subject !== subject || !m.contactId) continue;
            if (!byHand && !tokens.some((k) => String(m.body || '').includes('/deal?' + k))) continue;
            (got[m.contactId] ||= []).push(m.id);
            found++;
          }
          cursor = j.nextCursor || '';
          if (!cursor || !(j.messages || []).length) break;
        }
        // GoHighLevel skips some addresses, but far fewer records than that means the list is not complete.
        if (!found || found < 0.75 * Number(round.recipient_count || 0)) throw new Fail(`GoHighLevel only shows ${found} of ${round.recipient_count} buyers for that email. It may still be sending. Try again later. Nothing was sent.`);
      }
      return got;
    };
    const roundKey = (rounds: any[]) => rounds.map((r) => r.campaign_id).join(',');
    const loadJob = async (id: number) => (await db.from('crm_deal_opens').select('send_key,data,updated_at').eq('property_id', id).maybeSingle()).data;
    const saveJob = async (id: number, send_key: string, data: unknown) => {
      const { error } = await db.from('crm_deal_opens').upsert({ property_id: id, send_key, data, updated_at: new Date().toISOString() });
      if (error) throw new Fail('Could not save the open check. Nothing was sent.');
    };
    if (action === 'count') return json({ ok: true, count: (await audience()).count, tag: BUYER_TAG, last_sent: await lastSent(Number(b.property_id) || 0) });

    if (action === 'unopened_check') {
      const began = Date.now(), id = Number(b.property_id) || 0;
      const rounds = await lastRound(id), key = roundKey(rounds), old = await loadJob(id);
      // Right after a send the list is incomplete and nobody has had time to open.
      if (Date.now() - new Date(rounds[rounds.length - 1].created_at).getTime() < 2 * 3600000) throw new Fail('That email went out less than 2 hours ago. Give people time to open it, then try again.');
      let job: any = old && old.send_key === key ? old.data : null;
      if (!job || b.fresh) {
        // A list read while the email was still going out can be partial, so only reuse one read hours later.
        const lastAt = new Date(rounds[rounds.length - 1].created_at).getTime();
        let got = job?.got, readAt = job?.readAt || 0;
        if (!got || readAt - lastAt < 6 * 3600000) {
          const { data: deal } = await db.from('crm_properties').select('share_token,email_fields').eq('id', id).maybeSingle();
          const tokens = [deal?.email_fields?.linkToken, deal?.share_token].filter(Boolean).map((k: string) => encodeURIComponent(k));
          readAt = Date.now();
          got = await recipients(rounds, tokens);
        }
        const opened = new Set<string>(job?.opened || []);
        // Only someone who opened some email since then can have opened this one, so only those need a look.
        const active = await buyers([{ field: 'lastEmailOpenedDate', operator: 'range', value: { gte: new Date(rounds[0].created_at).toISOString() } }]);
        job = { got, readAt, opened: [...opened], todo: active.filter((x) => got[x] && !opened.has(x)), ready: null };
        await saveJob(id, key, job);
      }
      // Reading the lists takes time too, and the whole call must end well inside the server limit.
      const opened = new Set<string>(job.opened), stop = began + 90000;
      while (job.todo.length && Date.now() < stop) {
        const batch = job.todo.slice(0, 8), started = Date.now();
        await Promise.all(batch.map(async (contact: string) => {
          for (const mid of job.got[contact]) {
            const m = (await api('GET', `/conversations/messages/email/${mid}`, '2021-04-15')).emailMessage;
            if (['opened', 'clicked'].includes(String(m?.status).toLowerCase())) { opened.add(contact); return; }
          }
        }));
        job.todo = job.todo.slice(batch.length);
        await wait(Math.max(0, 1000 - (Date.now() - started)));
      }
      job.opened = [...opened];
      if (job.todo.length) { await saveJob(id, key, job); return json({ ok: true, done: false, left: job.todo.length }); }
      // Almost no opens means the open tracking cannot be trusted, and everyone would get it again.
      if (Object.keys(job.got).length > 20 && opened.size < 0.02 * Object.keys(job.got).length) throw new Fail('GoHighLevel shows almost nobody opened that email, which looks wrong. Nothing was sent.');
      const can = new Set(await buyers());
      job.ready = Object.keys(job.got).filter((x) => can.has(x) && !opened.has(x));
      await saveJob(id, key, job);
      return json({ ok: true, done: true, total: Object.keys(job.got).length, opened: opened.size, count: job.ready.length, sent_at: rounds[0].created_at });
    }

    const pid = Number(b.property_id), subject = String(b.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200), html = String(b.html || '');
    if (!pid || !subject || !html || html.length > 300000) throw new Fail('Save the deal first, then try again.');
    const { data: p } = await db.from('crm_properties').select('*').eq('id', pid).maybeSingle();
    if (!p) throw new Fail('Deal not found. Save it first.');
    const gone = missingFrom(p, html);
    if (gone.length) throw new Fail('NOT sent. The email is missing: ' + gone.join(', ') + '. Refresh the CRM and try again.');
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
      if (await used(t.campaign_id)) throw new Fail('That test was already sent out. Send yourself a new test first.');
      if (!b.resend && await lastSent(pid)) throw new Fail('This deal was already emailed. Press Send again to confirm a repeat.');
      const a = await audience();
      if (a.count !== Number(b.expect_count)) throw new Fail('The buyer count changed. Press Send again.');
      // Claim before sending: the unique index stops a second send of the same email.
      const { data: claim, error } = await db.from('crm_deal_sends').insert({ property_id: pid, kind: 'send', campaign_id: t.campaign_id, content_hash: b.resend ? hash + ':' + t.campaign_id : hash, recipient_count: a.count }).select('id').single();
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
        else {
          // Not known whether it went out: keep the row (no double send) but mark the count unknown.
          await db.from('crm_deal_sends').update({ recipient_count: null }).eq('id', claim.id);
          throw new Fail('GoHighLevel did not answer. Check Campaigns in GoHighLevel before trying again.');
        }
        throw e;
      }
      return json({ ok: true, count: a.count });
    }
    if (action === 'tested' || action === 'resend_unopened') {
      const { data: t } = await db.from('crm_deal_sends').select('campaign_id').eq('property_id', pid).eq('kind', 'test').eq('content_hash', hash).order('id', { ascending: false }).limit(1).maybeSingle();
      // A campaign that already went out cannot be sent again, so it needs a new test (a new draft).
      const tested = !!t && !(await used(t.campaign_id));
      if (action === 'tested') return json({ ok: true, tested });
      if (!tested) throw new Fail('Send yourself a test of this exact email first.');
      const rounds = await lastRound(pid), job = await loadJob(pid);
      if (!job || job.send_key !== roundKey(rounds) || !job.data.ready || Date.now() - new Date(job.updated_at).getTime() > 900000) throw new Fail('Press the button again to recheck who opened.');
      const ids: string[] = job.data.ready;
      if (!ids.length) throw new Fail('Everyone opened that email. Nothing to send.');
      if (ids.length !== Number(b.expect_count)) throw new Fail('The count changed. Press the button again.');
      const { data: claim, error } = await db.from('crm_deal_sends').insert({ property_id: pid, kind: 'send', campaign_id: t!.campaign_id, content_hash: 'unopened:' + hash + ':' + t!.campaign_id, recipient_count: ids.length }).select('id').single();
      if (error) throw new Fail('That test was already sent out. Send yourself a new test first.');
      try {
        await ghl('POST', `/emails/${t!.campaign_id}/schedule`, {
          scheduleType: 'immediate', timeZone: TZ, userId: GHL_USER, scheduleConfig: {},
          emailMeta: { subject, fromName: FROM_NAME, fromEmail: FROM_EMAIL, replyToAddress: REPLY_TO },
          recipients: { type: 'contact', contactIds: ids },
        }, 'deal-resend-' + claim.id);
      } catch (e) {
        if (e instanceof Fail && e.status >= 400 && e.status < 500) await db.from('crm_deal_sends').delete().eq('id', claim.id);
        else {
          // Not known whether it went out: keep the row (no double send) but mark the count unknown.
          await db.from('crm_deal_sends').update({ recipient_count: null }).eq('id', claim.id);
          throw new Fail('GoHighLevel did not answer. Check Campaigns in GoHighLevel before trying again.');
        }
        throw e;
      }
      return json({ ok: true, count: ids.length });
    }
    return json({ ok: false, detail: 'Unknown action.' }, 400);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return json({ ok: false, detail: e instanceof Fail ? e.message : 'Something went wrong.' }, 200);
  }
});
