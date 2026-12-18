// crm-email-inbound — Resend webhook (event email.received) for replies to r-<token>@mail.mestate.win.
// verify_jwt = false (Resend cannot send a JWT); protected by a secret in the URL (?s=) kept in app_config.email_inbound_secret.
// 1) fetch the full email from Resend  2) match it to the lead (old r-<token> address, else who replied + subject)  3) save it in crm_emails
// 4) copy it ONLY to the sender's own inbox (Micky -> contact@mestate.info, Biruk -> birukmestate@gmail.com). Mail with no owner is saved only, never emailed (only authentisign e-sign notices -> contact@mestate.info).
// Errors return 500 so Resend retries; nothing is swallowed.
// Reading a received email needs a Resend key that is allowed to READ: secret RESEND_READ_KEY (full access). Sending the copy uses RESEND_API_KEY.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const READ_KEY = Deno.env.get('RESEND_READ_KEY') || '';
const MAIL_DOMAIN = 'mail.mestate.win';
const INBOX: Record<string, string> = { micky: 'contact@mestate.info', biruk: 'birukmestate@gmail.com' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const bare = (v: string) => { const m = String(v || '').match(/<([^>]+)>/); return (m ? m[1] : String(v || '')).trim().toLowerCase(); };
const stripHtml = (h: string) => h.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, reason: 'post_only' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    const { data: cf } = await admin.from('app_config').select('value').eq('key', 'email_inbound_secret').limit(1);
    const secret = cf && cf[0] ? String(cf[0].value || '') : '';
    const given = new URL(req.url).searchParams.get('s') || '';
    if (!secret || given !== secret) return json({ ok: false, reason: 'bad_secret' }, 401);

    const ev: any = await req.json().catch(() => ({}));
    if (ev.type !== 'email.received') return json({ ok: true, ignored: ev.type || 'unknown' });
    const emailId = String(ev.data?.email_id || '');
    if (!emailId) return json({ ok: false, reason: 'no_email_id' }, 400);
    if (!READ_KEY && !RESEND_KEY) return json({ ok: false, reason: 'no_resend_key' }, 500);

    // already saved (Resend retries)?
    const { data: dup } = await admin.from('crm_emails').select('id').eq('provider', 'resend').eq('provider_id', emailId).limit(1);
    if (dup && dup.length) return json({ ok: true, duplicate: true });

    const r = await fetch('https://api.resend.com/emails/receiving/' + encodeURIComponent(emailId), { headers: { Authorization: 'Bearer ' + (READ_KEY || RESEND_KEY) }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return json({ ok: false, reason: 'fetch_failed', status: r.status, detail: (await r.text()).slice(0, 200) }, 500);
    const em: any = await r.json();
    const from = bare(em.from || ev.data?.from || '');
    const toList: string[] = (Array.isArray(em.to) ? em.to : ev.data?.to || []).map((x: string) => bare(x));
    const subject = String(em.subject || ev.data?.subject || '(no subject)').slice(0, 300);
    const html = String(em.html || '').slice(0, 200000);
    const text = String(em.text || (html ? stripHtml(html) : '')).slice(0, 40000);

    // match r-<token>@mail.mestate.win to the email we sent
    let token = '';
    for (const a of toList) { const m = a.match(new RegExp('^r-([a-f0-9]{12})@' + MAIL_DOMAIN.replace(/\./g, '\\.') + '$', 'i')); if (m) { token = m[1].toLowerCase(); break; } }
    let kind = 'unmatched', recordId = '', senderKey = '';
    if (token) {
      const { data: out } = await admin.from('crm_emails').select('record_kind,record_id,sender_key').eq('direction', 'out').eq('token', token).limit(1);
      if (out && out[0]) { kind = out[0].record_kind; recordId = out[0].record_id; senderKey = out[0].sender_key || ''; }
    }
    // Replies go to the clean address mestate@ (no code in it): find the email we sent to this person, preferring the same subject.
    if (!senderKey) {
      const norm = (x: string) => x.replace(/^((re|fwd?):\s*)+/i, '').trim().toLowerCase();
      const since = new Date(Date.now() - 120 * 86400000).toISOString();
      const { data: outs } = await admin.from('crm_emails').select('record_kind,record_id,sender_key,subject,token').eq('direction', 'out').eq('status', 'sent').ilike('to_addr', from.replace(/[\\%_]/g, '\\$&')).gte('created_at', since).order('created_at', { ascending: false }).limit(20);
      if (outs && outs.length) {
        const pick = outs.find((o: any) => norm(o.subject || '') === norm(subject)) || outs[0];
        kind = pick.record_kind; recordId = pick.record_id; senderKey = pick.sender_key || ''; token = pick.token || token;
      }
    }
    // The person may reply from a DIFFERENT address than the one we emailed (e.g. a teammate or assistant). Subject = property address,
    // so match by subject alone, but ONLY when all matching sent emails belong to exactly one lead and one sender. Never guess.
    if (!senderKey) {
      const norm2 = (x: string) => x.replace(/^((re|fwd?):\s*)+/i, '').trim().toLowerCase();
      const wanted = norm2(subject);
      if (wanted && wanted !== '(no subject)') {
        const since2 = new Date(Date.now() - 120 * 86400000).toISOString();
        const { data: outs2 } = await admin.from('crm_emails').select('record_kind,record_id,sender_key,subject,token').eq('direction', 'out').eq('status', 'sent').gte('created_at', since2).order('created_at', { ascending: false }).limit(1000);
        // exact subject, OR the inbound subject contains the street part of the subject we sent (e.g. 'Inquiry re: 5204 Morris St' vs '5204 Morris St, Philadelphia, PA 19144')
        const streetOf = (x: string) => norm2(x).split(',')[0].trim();
        const hits = (outs2 || []).filter((o: any) => { if (!o.sender_key) return false; const n = norm2(o.subject || ''); const st = streetOf(o.subject || ''); return n === wanted || (st.length >= 6 && /^\d/.test(st) && wanted.includes(st)); });
        const leads = new Set(hits.map((o: any) => o.record_kind + ':' + o.record_id));
        const senders = new Set(hits.map((o: any) => o.sender_key));
        if (hits.length && leads.size === 1 && senders.size === 1) { kind = hits[0].record_kind; recordId = hits[0].record_id; senderKey = hits[0].sender_key; token = hits[0].token || token; }
      }
    }
    // mail written straight to micky@ / biruk@ (not a reply to a CRM email) still goes ONLY to that person's own inbox
    if (!senderKey) { for (const a of toList) { const m = a.match(/^(micky|biruk)@mail\.mestate\.win$/i); if (m) { senderKey = m[1].toLowerCase(); break; } } }

    // Last resort: the reply quotes our original email, which carries the sender's signature. Biruk's signature (name / birukmestate@gmail.com)
    // and no sign of Micky's => it is Biruk's mail. It stays unlinked to a lead but goes ONLY to Biruk, never to contact@.
    if (!senderKey) {
      const bz = /birukmestate@gmail\.com|biruk\s+nega|(hello|hi|dear)\s+biruk/i.test(text);
      const mk = /micky\s+atakilt|managing\s+partner|contact@mestate\.info/i.test(text);
      if (bz && !mk) senderKey = 'biruk';
    }

    const { error: insErr } = await admin.from('crm_emails').insert({
      direction: 'in', record_kind: kind, record_id: recordId, sender_key: senderKey || null, from_addr: from, to_addr: toList[0] || '',
      subject, body_text: text, body_html: html || null, provider: 'resend', provider_id: emailId, token: token || 'none', status: 'received',
    });
    if (insErr) {
      if (String(insErr.message).includes('crm_emails_provider_uidx')) return json({ ok: true, duplicate: true });
      return json({ ok: false, reason: 'db_error', detail: insErr.message }, 500);
    }

    // copy to the sender's own inbox. No owner = nobody's email: it stays in the CRM (Inbox tab) and is NOT emailed to Mike.
    // Exception: e-sign notices from authentisign.com are Mike's own business mail and still go to contact@mestate.info. Everything else with no owner stays in the CRM only.
    const isEsign = /@([a-z0-9.-]+\.)?authentisign\.com$/i.test(from);
    const inbox = INBOX[senderKey] || (isEsign ? 'contact@mestate.info' : '');
    if (!inbox) return json({ ok: true, saved: true, copied: false, matched: false, to: 'none_unassigned' });
    const note = kind === 'unmatched' ? 'This email was sent to the CRM mail address but is not linked to a lead.' : 'Saved in the CRM on the lead you emailed. Reply here to answer from your own inbox.';
    const fr = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + (RESEND_KEY || READ_KEY), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'MEstate CRM <crm@' + MAIL_DOMAIN + '>', to: [inbox], reply_to: from, subject: 'Reply from ' + from + ': ' + subject,
        html: '<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:14px;color:#0f172a"><p style="color:#64748b;font-size:12px">' + esc(note) + '</p><p><b>From:</b> ' + esc(from) + '<br><b>Subject:</b> ' + esc(subject) + '</p><div style="border-left:3px solid #cbd5e1;padding-left:12px;white-space:pre-wrap">' + esc(text) + '</div></div>',
      }), signal: AbortSignal.timeout(20000),
    });
    if (!fr.ok) { console.error('crm-email-inbound: saved, but copy to inbox failed', fr.status, (await fr.text()).slice(0, 200)); return json({ ok: true, saved: true, copied: false }); }
    return json({ ok: true, saved: true, copied: true, matched: kind !== 'unmatched', to: senderKey });
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message) }, 500);
  }
});
