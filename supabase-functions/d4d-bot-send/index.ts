// d4d-bot-send — sends the D4D text-bot queue (d4d_bot_queue). Called every minute by pg_cron.
// Plan per lead (max_step): step 1 = opener (queued from the CRM button), step 2 = 24h follow-up. New leads (max_step 2) then get a
// HAND-OFF row (kind 'handoff') 24h after text 2: if the seller still has not replied, the lead is assigned to Zablon (app_config d4d_bot_handoff_to),
// follow-up today, CRM popup (bot_handoffs, audience 'd4d') + one email to him. Leads queued earlier with max_step 3 keep the old plan (text 3 on day 3).
// Separate from the probate Seller Bot sender (ghl-bot-send); it only reads/writes d4d_bot_queue.
// Replies are handled by the SEPARATE D4D bot: every contact is tagged d4d-bot ONLY, so the GHL workflow "D4D Bot" (trigger: customer replied + tag d4d-bot)
// answers them through ghl-ai-reply-d4d / ai-trainer-d4d. The Seller Bot workflow (tag seller-bot) never sees them.
// Safety: send only 9:30am-7pm New York; claim row before sending; DND / opt-out tag / paused / replied / number changed => cancel;
// if anything cannot be verified the row is NOT sent.
// v2: never overwrites an existing GHL contact; stuck-row sweep uses claimed_at; circle tick re-reads the lead right before writing (optimistic on updated_at).
// v3: the queued number may be ANY number of the lead that is not marked wrong (CRM dropdown); optional app_config d4d_bot_from_number.
// v4: 2 texts then hand-off to Zablon (see above).
// v5: (a) GHL owner: the GHL contact is assigned to app_config d4d_bot_ghl_assignee (Zablon's GHL user id) when text 1 goes out and at the hand-off, ONLY if the contact has no owner yet; failure => alert, text still goes out.
//     (b) hand-off guard: skipped (cancelled) if the lead is marked dead/sold/closed/not interested; an existing CRM assignee other than the hand-off person is kept (popup + email go to that person).
// v6 (2026-10-22): D4D is a SEPARATE bot from the Seller Bot: BOT_TAGS is now ['d4d-bot'] only (v5 also added seller-bot). A contact that still carries seller-bot / jv-bot is NOT texted (cancelled) so two bots can never answer one seller.
// v7 (2026-10-26): per-batch "send from" number: a queue row's from_number (picked in the CRM from the GHL number list) is used for the text and carried to the follow-ups; blank = app_config d4d_bot_from_number, else GHL's default number.
// v17 (Mike): SECOND NUMBER. app_config d4d_bot_second_number = 'on' (anything else = off). When the no-reply hand-off comes due, a lead with another
// untexted number gets that number first (opener + one follow-up). The FIRST number's hand-off row is never removed: it is only postponed (note
// 'second number ...'), so the lead still reaches a person if anything goes wrong. That note is the only thing that switches the new code on.
// v18 (Mike): timing text 1 -> 48h follow-up -> 24h second number -> 48h its follow-up -> 48h hand-off (one number: hand-off 48h after the follow-up).
//     The second number must be a known wireless number.
// v19: a second-number text that fails no longer hands off early: the hand-off still waits 48h after the first follow-up.
// v8 (2026-11-02, Mike): the hand-off email never goes to contact@mestate.info (bot-DOWN alerts only): notify_email unless it is that address, else the login email. Nothing else changed.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const GHL = 'https://services.leadconnectorhq.com';
const UA = 'Mozilla/5.0 (d4d-bot-send)';
const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const MAIL_FROM = Deno.env.get('RESEND_FROM') || 'MEstate <contact@mestate.info>';
const APP_URL = Deno.env.get('APP_URL') || 'https://mickyatakilt.github.io/DMV_Agentoutreach_CRM.html-f/DMV_Agent_Outreach_CRM.html';
const ALERT_ONLY_ADDR = 'contact@mestate.info';   // v8: bot-down alerts only, never hand-offs
const handoffAddr = (u: any): string => [u && u.notify_email, u && u.email].map((x: any) => String(x || '').trim()).find((x: string) => x && x.toLowerCase() !== ALERT_ONLY_ADDR) || '';
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const BAD_TAG = /(?<![a-z0-9])(dnd|dnc|do[ _-]?not[ _-]?(text|contact|call|disturb)|opt[ _-]?out|unsubscribe[d]?|wrong[ _-]?number|not[ _-]?interested|stop[ _-]?(text|texting|contact))(?![a-z0-9])/i;
const DEAD_STATUS = /dead|sold|closed|not interested|do not|dnc|wrong number|listed|under contract/i;
const BOT_TAGS = ['d4d-bot'];
const OTHER_BOT_TAGS = ['seller-bot', 'jv-bot'];
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function nyMinutes(d = new Date()): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(d);
  const h = Number(p.find((x) => x.type === 'hour')!.value) % 24, m = Number(p.find((x) => x.type === 'minute')!.value);
  return h * 60 + m;
}
const inWindow = () => { const m = nyMinutes(); return m >= 9 * 60 + 30 && m < 19 * 60; };
const d10 = (s: unknown) => String(s || '').replace(/\D/g, '').slice(-10);
function isDnd(ct: any): boolean {
  if (!ct) return false;
  if (ct.dnd === true) return true;
  const s = ct.dndSettings || {};
  for (const k of Object.keys(s)) { const st = s[k] && s[k].status; if (st === 'active' && (k === 'SMS' || k === 'All' || k === 'all' || k === 'Call')) return true; }
  return false;
}
function render(tpl: string, address: string): string {
  return tpl.replace(/\{address\}/g, address).replace(/\s+/g, ' ').trim();
}
// same derivation as the CRM's plGet(): phones jsonb, or main phone + "Backup N" lines in notes
function plGet(l: any): any[] {
  if (Array.isArray(l.phones) && l.phones.length) return l.phones;
  const list: any[] = [], seen: Record<string, number> = {};
  const add = (raw: string, role: string) => { const d = d10(raw); if (d.length !== 10 || seen[d]) return; seen[d] = 1; list.push({ n: d, role, texts: 0, calls: 0, status: '' }); };
  add(String(l.phone || '').split('/')[0], 'main');
  String(l.notes || '').split('\n').forEach((line) => {
    let m = line.match(/^\s*Backup\s*\d+\s*\(wireless\):\s*(.+)$/i);
    if (m) { add(m[1].trim(), 'backup'); return; }
    m = line.match(/^\s*Other cells \(backup\):\s*(.+)$/i);
    if (m) m[1].split(',').forEach((n) => { if (n.trim()) add(n.trim(), 'backup'); });
  });
  return list;
}
// numbers skiptrace marked as cell phones (the "(wireless):" lines in the notes); the main number is skiptrace's best cell
function wirelessSet(l: any): Set<string> {
  const out = new Set<string>();
  String(l.notes || '').split('\n').forEach((line) => {
    const m = line.match(/^\s*(?:Backup\s*\d+\s*\(wireless\)|Other cells \(backup\)):\s*(.+)$/i);
    if (m) m[1].split(',').forEach((n) => { if (d10(n).length === 10) out.add(d10(n)); });
  });
  plGet(l).forEach((p) => { if (p.role === 'main') out.add(d10(p.n)); });
  return out;
}
const secondCandidates = (l: any, first: string): any[] => { const w = wirelessSet(l); return plGet(l).filter((p) => p.status !== 'wrong' && d10(p.n).length === 10 && d10(p.n) !== d10(first) && !(Number(p.texts) > 0) && w.has(d10(p.n))); };
async function sendMail(to: string[], subject: string, h: any): Promise<boolean> {
  if (!RESEND_KEY || !to.length) return false;
  const link = h.lead_id ? APP_URL + '?open=lead:' + parseInt(h.lead_id, 10) : APP_URL;
  const body = `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
    <h2 style="margin:0 0 6px">🚗 D4D lead needs a call</h2>
    <div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:14px 16px;font-size:14.5px;margin:12px 0 18px">
      <b>${esc(h.name || '(no name)')}</b>${h.phone ? ' &middot; ' + esc(h.phone) : ''}
      <div style="margin-top:6px;color:#92400e"><b>Why:</b> ${esc(h.reason)}</div>
      ${h.transcript ? '<div style="margin-top:8px;color:#475569;font-size:13px;white-space:pre-wrap">' + esc(h.transcript) + '</div>' : ''}
    </div>
    <p style="margin:0"><a href="${esc(link)}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14.5px">Open in CRM</a></p>
    <p style="color:#94a3b8;font-size:11.5px;margin-top:20px">This is the only email for this hand-off. It stays in the CRM until someone clicks Handled.</p>
  </div>`;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: MAIL_FROM, to, subject, html: body }) });
  return r.ok;
}

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const alert = async (kind: string, detail: string) => { try { await admin.from('bot_alerts').insert({ kind, detail: detail.slice(0, 500) }); } catch (_e) { /* never let alerting break sending */ } };
  try {
    const { data: cf } = await admin.from('app_config').select('key,value').in('key', ['ghl_token', 'ghl_location_id', 'bot_webhook_secret', 'bot_enabled', 'bot_mode', 'd4d_bot_enabled', 'd4d_bot_templates', 'd4d_bot_from_number', 'd4d_bot_handoff_to', 'd4d_bot_ghl_assignee', 'd4d_bot_second_number']);
    const c: any = Object.fromEntries((cf || []).map((r: any) => [r.key, r.value]));
    const url = new URL(req.url);
    const given = url.searchParams.get('secret') || req.headers.get('x-sweep-secret') || '';
    if (!c.bot_webhook_secret || given !== c.bot_webhook_secret) return json({ ok: false, reason: 'bad_secret' }, 401);
    if (c.d4d_bot_enabled === 'off') return json({ ok: true, skipped: 'd4d_bot_enabled off' });
    let tpl: any = {};
    try { tpl = JSON.parse(c.d4d_bot_templates || '{}'); } catch (_e) { /* defaults below */ }
    const fromNumber = String(c.d4d_bot_from_number || '').trim();
    const handoffTo = String(c.d4d_bot_handoff_to || 'Zablon').trim();
    const ghlAssignee = String(c.d4d_bot_ghl_assignee || '').trim();
    const H: any = { Authorization: 'Bearer ' + c.ghl_token, Version: '2021-07-28', Accept: 'application/json', 'User-Agent': UA };
    // give the GHL contact an owner (only if it has none yet); never blocks a send
    const assignGhl = async (contactId: string, ct: any) => {
      if (!ghlAssignee || (ct && ct.assignedTo)) return;
      try {
        const ar = await fetch(GHL + '/contacts/' + encodeURIComponent(contactId), { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ assignedTo: ghlAssignee }), signal: AbortSignal.timeout(20000) });
        if (!ar.ok) await alert('d4d_ghl_assign_error', 'Contact ' + contactId + ' could not be assigned in GHL (' + ar.status + ')');
      } catch (_e) { await alert('d4d_ghl_assign_error', 'Contact ' + contactId + ' GHL assignment timed out'); }
    };

    // a row stuck in 'sending' for 10+ min (since it was CLAIMED) = a run died mid-send; never resend, a human checks the GHL thread
    const { error: sweepErr } = await admin.from('d4d_bot_queue').update({ status: 'failed', note: 'stuck while sending, NOT resent - check GHL thread' }).eq('status', 'sending').lt('claimed_at', new Date(Date.now() - 10 * 60 * 1000).toISOString());
    if (sweepErr) await alert('d4d_sweep_error', sweepErr.message);

    // reply sweep (runs any hour): a seller who replied after our first text gets no more scripted follow-ups / no hand-off (the D4D bot has the conversation)
    const { data: waitFu } = await admin.from('d4d_bot_queue').select('id,lead_id,phone,contact_id,created_at').eq('status', 'pending').gte('step', 2).not('contact_id', 'is', null).limit(200);
    for (const w of waitFu || []) {
      const { data: s1 } = await admin.from('d4d_bot_queue').select('sent_at').eq('lead_id', w.lead_id).eq('phone', w.phone).eq('step', 1).eq('status', 'sent').limit(1);
      const since = (s1 && s1[0] && s1[0].sent_at) || w.created_at;
      const { data: rep } = await admin.from('bot_replies').select('id').eq('contact_id', w.contact_id).neq('incoming', '').not('incoming', 'is', null).gt('created_at', since).limit(1);
      if (rep && rep.length) await admin.from('d4d_bot_queue').update({ status: 'cancelled', note: 'seller replied' }).eq('id', w.id).eq('status', 'pending');
    }

    const { data: due, error: dueErr } = await admin.from('d4d_bot_queue').select('*').eq('status', 'pending').lte('send_at', new Date().toISOString()).order('send_at', { ascending: true }).limit(10);
    if (dueErr) { await alert('d4d_read_error', dueErr.message); return json({ ok: false, error: dueErr.message }); }
    const out: any[] = [];
    if (!(due || []).length) return json({ ok: true, processed: 0 });
    if (!inWindow()) return json({ ok: true, processed: 0, waiting: (due || []).length, note: 'outside 9:30am-7pm NY' });
    if (c.bot_enabled === 'off' || c.bot_mode !== 'live') return json({ ok: true, processed: 0, waiting: (due || []).length, note: 'bot off / not live' });

    for (const m of due || []) {
      const { data: claimed, error: claimErr } = await admin.from('d4d_bot_queue').update({ status: 'sending', claimed_at: new Date().toISOString() }).eq('id', m.id).eq('status', 'pending').select('id');
      if (claimErr) { await alert('d4d_claim_error', 'Row #' + m.id + ': ' + claimErr.message); out.push({ id: m.id, status: 'claim_error' }); continue; }
      if (!claimed || !claimed.length) continue;
      const marked = m.kind === 'handoff' && String(m.note || '').startsWith('second number');   // the postponed hand-off row
      const isSecond = m.kind !== 'handoff' && String(m.note || '').startsWith('second number');
      let firstRow: any = null;                                         // the first number's hand-off row, for second-number texts
      const done = async (status: string, note: string) => {
        const { error: e } = await admin.from('d4d_bot_queue').update({ status, note, sent_at: status === 'sent' ? new Date().toISOString() : null }).eq('id', m.id).eq('status', 'sending');
        if (e) await alert('d4d_status_error', 'Row #' + m.id + ' result ' + status + ' not saved: ' + e.message);
        out.push({ id: m.id, step: m.step, kind: m.kind, status, note });
        // the second number could not be texted: bring the postponed hand-off forward, but never before 48h after the first number's follow-up
        if (firstRow && status !== 'sent') {
          const { data: f2 } = await admin.from('d4d_bot_queue').select('sent_at').eq('lead_id', m.lead_id).eq('phone', firstRow.phone).eq('step', 2).eq('status', 'sent').limit(1);
          const at = Math.max(Date.now(), f2 && f2[0] && f2[0].sent_at ? new Date(f2[0].sent_at).getTime() + 48 * 3600 * 1000 : 0);
          await admin.from('d4d_bot_queue').update({ send_at: new Date(at).toISOString() }).eq('id', firstRow.id).eq('status', 'pending');
        }
        // the hand-off row is finished: nothing else may still go out for this lead
        if (marked) await admin.from('d4d_bot_queue').update({ status: 'cancelled', note: 'hand-off done' }).eq('lead_id', m.lead_id).eq('status', 'pending');
      };
      try {
        const { data: lrows, error: lerr } = await admin.from('leads').select('id,name,address,phone,notes,phones,ghl_contact_id,deleted,activity_log,status,assigned_to').eq('id', m.lead_id).limit(1);
        if (lerr || !lrows || !lrows.length) { await done('failed', 'could not read the lead'); continue; }
        const lead: any = lrows[0];
        if (lead.deleted) { await done('cancelled', 'lead was removed'); continue; }
        if (isSecond) {
          const { data: mk, error: mkErr } = await admin.from('d4d_bot_queue').select('id,phone,contact_id,status').eq('lead_id', m.lead_id).eq('kind', 'handoff').neq('phone', m.phone).order('id', { ascending: true }).limit(1);
          if (mkErr) { await done('failed', 'could not check the second-number plan, not sent'); continue; }
          firstRow = (mk || [])[0] || null;
          // whatever stopped the first number's hand-off (reply, opt-out, real hand-off) also stops the second number
          if (!firstRow || firstRow.status !== 'pending') { await done('cancelled', 'first number plan was stopped'); continue; }
          if (c.d4d_bot_second_number !== 'on') { await done('cancelled', 'second number switched off'); continue; }
          if (DEAD_STATUS.test(String(lead.status || ''))) { await done('cancelled', 'lead status is "' + lead.status + '", not texted'); continue; }
        }
        const list = plGet(lead);
        const chosen = list.find((p) => p.status !== 'wrong' && d10(p.n) === d10(m.phone));
        if (!chosen && !marked) { await done('cancelled', 'this number was removed or marked wrong on the lead'); continue; }
        if (m.kind === 'handoff' && DEAD_STATUS.test(String(lead.status || ''))) { await done('cancelled', 'lead status is "' + lead.status + '", no hand-off'); continue; }

        // GHL contact: use the lead's. If the lead has none, the number must NOT already exist in GHL (we never overwrite or tag an existing contact); then create a new one.
        // a second number never reuses the lead's GHL contact (that one holds the first number)
        let contactId: string = m.contact_id || (firstRow ? '' : lead.ghl_contact_id) || '';
        if (!contactId) {
          const e164 = '+1' + d10(m.phone);
          let found = false;
          try {
            const dr = await fetch(GHL + '/contacts/search/duplicate?locationId=' + encodeURIComponent(c.ghl_location_id) + '&number=' + encodeURIComponent(e164), { headers: H, signal: AbortSignal.timeout(20000) });
            if (!dr.ok && dr.status !== 404) { await done('failed', 'could not check GHL for an existing contact (' + dr.status + '), not sent'); continue; }
            if (dr.ok) { const dj: any = await dr.json().catch(() => ({})); found = !!(dj && dj.contact && dj.contact.id); }
          } catch (_e) { await done('failed', 'could not check GHL for an existing contact, not sent'); continue; }
          if (found) { await done('failed', 'a GHL contact already exists for this number but is not linked to the lead - link it in the CRM first, not sent'); continue; }
          const full = String(lead.name || '').replace(/^D4D Lead\s*[—-]\s*/i, '').trim();
          const parts = full.split(/\s+/).filter(Boolean);
          const body: any = { locationId: c.ghl_location_id, phone: e164 };
          if (parts.length) { body.firstName = parts[0]; if (parts.length > 1) body.lastName = parts.slice(1).join(' '); }
          if (lead.address) body.address1 = String(lead.address).slice(0, 200);
          const cr = await fetch(GHL + '/contacts/', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
          const cj: any = await cr.json().catch(() => ({}));
          contactId = cj?.contact?.id || cj?.id || '';
          if (!cr.ok || !contactId) { await done('failed', 'could not create the GHL contact (' + cr.status + ')'); continue; }
          await admin.from('leads').update({ ghl_contact_id: contactId }).eq('id', lead.id).is('ghl_contact_id', null);
        }
        if (contactId !== m.contact_id) await admin.from('d4d_bot_queue').update({ contact_id: contactId }).eq('id', m.id);

        // opt-out / paused (any reason) => never text, never hand off
        const { data: st } = await admin.from('bot_contacts').select('paused,paused_reason').eq('contact_id', contactId).limit(1);
        if (st && st[0] && st[0].paused) { await done('cancelled', 'contact paused: ' + String(st[0].paused_reason || '')); continue; }

        // live GHL checks: phone matches, DND, opt-out tags. If we cannot verify, we do NOT send.
        let ct: any;
        try {
          const r0 = await fetch(GHL + '/contacts/' + encodeURIComponent(contactId), { headers: H, signal: AbortSignal.timeout(20000) });
          const j0: any = await r0.json().catch(() => ({}));
          ct = j0.contact || j0;
          if (!r0.ok || !ct || !ct.id) { await done('failed', 'could not read the GHL contact, not sent'); continue; }
        } catch (_e) { await done('failed', 'could not verify the GHL contact, not sent'); continue; }
        if (isDnd(ct)) {
          await admin.from('bot_contacts').upsert({ contact_id: contactId, paused: true, paused_reason: 'GHL DND is on', updated_at: new Date().toISOString() }, { onConflict: 'contact_id' });
          await done('cancelled', 'GHL DND is on'); continue;
        }
        const tags: string[] = Array.isArray(ct.tags) ? ct.tags.map((t: any) => String(t)) : [];
        const bad = tags.find((t) => BAD_TAG.test(t));
        if (bad) { await done('cancelled', 'GHL tag "' + bad + '"'); continue; }
        // D4D is separate from the Seller / JV bots: a contact that carries another bot's tag would be answered by two bots, so it is not texted
        const otherBot = tags.find((t) => OTHER_BOT_TAGS.includes(t.toLowerCase().trim()));
        if (otherBot) { await done('cancelled', 'contact has the "' + otherBot + '" tag (another bot); remove it (d4d-bot-retag) so only the D4D bot answers'); continue; }
        if (ct.phone && d10(ct.phone) !== d10(m.phone)) { await done('cancelled', 'GHL contact phone does not match the number chosen for this lead'); continue; }

        // follow-ups and the hand-off: the seller must not have replied since we started
        if (m.step >= 2) {
          const { data: s1 } = await admin.from('d4d_bot_queue').select('sent_at').eq('lead_id', m.lead_id).eq('phone', m.phone).eq('step', 1).eq('status', 'sent').limit(1);
          const since = (s1 && s1[0] && s1[0].sent_at) || m.created_at;
          const { data: rep, error: repErr } = await admin.from('bot_replies').select('id').eq('contact_id', contactId).neq('incoming', '').not('incoming', 'is', null).gt('created_at', since).limit(1);
          if (repErr) { await done('failed', 'could not check for a reply, not sent'); continue; }
          if (rep && rep.length) { await done('cancelled', 'seller replied'); continue; }
          try {
            const rs = await fetch(GHL + '/conversations/search?locationId=' + encodeURIComponent(c.ghl_location_id) + '&contactId=' + encodeURIComponent(contactId), { headers: H, signal: AbortSignal.timeout(20000) });
            const js: any = await rs.json().catch(() => ({}));
            if (!rs.ok) { await done('failed', 'could not check the GHL conversation, not sent'); continue; }
            const cv = (js.conversations || [])[0];
            if (cv && String(cv.lastMessageDirection || '').toLowerCase() === 'inbound') { await done('cancelled', 'seller replied (GHL conversation)'); continue; }
          } catch (_e) { await done('failed', 'could not check the GHL conversation, not sent'); continue; }
        }

        // the first number opted out or was blocked since we started: the second number is not texted either
        if (firstRow && firstRow.contact_id) {
          const { data: p0 } = await admin.from('bot_contacts').select('paused').eq('contact_id', firstRow.contact_id).limit(1);
          if (p0 && p0[0] && p0[0].paused) { await done('cancelled', 'first number opted out or is paused'); continue; }
          try {
            const r1 = await fetch(GHL + '/contacts/' + encodeURIComponent(firstRow.contact_id), { headers: H, signal: AbortSignal.timeout(20000) });
            const j1: any = await r1.json().catch(() => ({}));
            const c1 = j1.contact || j1;
            if (!r1.ok || !c1 || !c1.id) { await done('failed', 'could not verify the first number, not sent'); continue; }
            if (isDnd(c1) || (Array.isArray(c1.tags) && c1.tags.some((t: any) => BAD_TAG.test(String(t))))) { await done('cancelled', 'first number is DND / opted out'); continue; }
          } catch (_e) { await done('failed', 'could not verify the first number, not sent'); continue; }
          // a reply on the first number that was never logged still shows in the GHL conversation
          try {
            const r2 = await fetch(GHL + '/conversations/search?locationId=' + encodeURIComponent(c.ghl_location_id) + '&contactId=' + encodeURIComponent(firstRow.contact_id), { headers: H, signal: AbortSignal.timeout(20000) });
            const j2: any = await r2.json().catch(() => ({}));
            if (!r2.ok) { await done('failed', 'could not check the first conversation, not sent'); continue; }
            const cv1 = (j2.conversations || [])[0];
            if (cv1 && String(cv1.lastMessageDirection || '').toLowerCase() === 'inbound') { await done('cancelled', 'seller replied on the first number (GHL conversation)'); continue; }
          } catch (_e) { await done('failed', 'could not check the first conversation, not sent'); continue; }
        }
        // a reply on the other number stops everything
        if (firstRow || marked) {
          const { data: others } = await admin.from('d4d_bot_queue').select('contact_id').eq('lead_id', m.lead_id).eq('status', 'sent');
          const ids = [...new Set([firstRow && firstRow.contact_id, ...(others || []).map((x: any) => x.contact_id)].filter((x: any) => x && x !== contactId))];
          if (ids.length) {
            const { data: rep0, error: rep0Err } = await admin.from('bot_replies').select('id').in('contact_id', ids).neq('incoming', '').not('incoming', 'is', null).limit(1);
            if (rep0Err) { await done('failed', 'could not check for a reply, not sent'); continue; }
            if (rep0 && rep0.length) { await done('cancelled', 'seller replied on the other number'); continue; }
          }
        }

        // ---- SECOND NUMBER: before handing off, try one more number (once per lead) ----
        if (m.kind === 'handoff' && !marked && c.d4d_bot_second_number === 'on' && (Number(m.max_step) || 2) <= 2) {
          const { data: any2, error: a2e } = await admin.from('d4d_bot_queue').select('phone').eq('lead_id', m.lead_id).neq('phone', m.phone).limit(1);
          let next: any = null;
          if (!a2e && !(any2 && any2.length)) {
            for (const p of secondCandidates(lead, m.phone)) {
              const { data: used, error: uErr } = await admin.from('d4d_bot_queue').select('id').in('phone', [p.n, d10(p.n), '+1' + d10(p.n)]).limit(1);
              if (!uErr && !(used && used.length)) { next = p; break; }
            }
          }
          const { data: first } = next ? await admin.from('d4d_bot_queue').select('message').eq('lead_id', m.lead_id).eq('phone', m.phone).eq('step', 1).eq('status', 'sent').limit(1) : { data: null };
          const opener = first && first[0] && first[0].message;
          if (opener) {
            const { data: ins2, error: ie } = await admin.from('d4d_bot_queue').insert({ lead_id: m.lead_id, phone: next.n, contact_id: null, name: m.name, address: m.address, created_by: m.created_by, max_step: 2, from_number: m.from_number || null, step: 1, kind: 'text', message: opener, note: 'second number', send_at: new Date().toISOString() }).select('status');
            // the database can silently cancel a blocked number on insert: then hand off now
            if (!ie && ins2 && ins2[0] && ins2[0].status === 'pending') {
              const { error: pe } = await admin.from('d4d_bot_queue').update({ status: 'pending', claimed_at: null, note: 'second number in progress', send_at: new Date(Date.now() + 168 * 3600 * 1000).toISOString() }).eq('id', m.id).eq('status', 'sending');
              if (pe) await alert('d4d_handoff_error', 'Lead ' + m.lead_id + ': hand-off could not be postponed: ' + pe.message);
              out.push({ id: m.id, step: m.step, kind: m.kind, status: 'postponed', note: 'trying the second number' });
              continue;
            }
            if (ie) await alert('d4d_next_step_error', 'Lead ' + m.lead_id + ' second number not scheduled (handing off instead): ' + ie.message);
          }
        }

        // never hand off sooner than 48h after our last follow-up (second number unusable, or a row scheduled under the old 24h timing)
        if (m.kind === 'handoff' && !marked && (Number(m.max_step) || 2) <= 2) {
          const { data: s2 } = await admin.from('d4d_bot_queue').select('sent_at').eq('lead_id', m.lead_id).eq('phone', m.phone).eq('step', 2).eq('status', 'sent').limit(1);
          const due = s2 && s2[0] && s2[0].sent_at ? new Date(s2[0].sent_at).getTime() + 48 * 3600 * 1000 : 0;
          if (due > Date.now()) {
            await admin.from('d4d_bot_queue').update({ status: 'pending', claimed_at: null, send_at: new Date(due).toISOString() }).eq('id', m.id).eq('status', 'sending');
            out.push({ id: m.id, step: m.step, kind: m.kind, status: 'postponed', note: 'waiting 48h after the follow-up' });
            continue;
          }
        }

        // ---- HAND-OFF (no text): seller never replied to the scripted texts -> assign the lead to the hand-off person ----
        if (m.kind === 'handoff') {
          const stamp = new Date().toISOString(), todayStr = stamp.slice(0, 10);
          const { data: texts } = await admin.from('d4d_bot_queue').select('message,sent_at').eq('lead_id', m.lead_id).in('phone', marked ? (await admin.from('d4d_bot_queue').select('phone').eq('lead_id', m.lead_id)).data!.map((x: any) => x.phone) : [m.phone]).eq('status', 'sent').neq('kind', 'handoff').order('sent_at', { ascending: true });
          const n = (texts || []).length;
          const reason = 'D4D: no reply after ' + n + ' text' + (n === 1 ? '' : 's') + ' - needs a call';
          const transcript = (texts || []).map((t: any) => 'Us (' + String(t.sent_at || '').slice(0, 16).replace('T', ' ') + ' UTC): ' + t.message).join('\n');
          const noteBlock = '🚗 D4D BOT HANDOFF (' + todayStr + '): ' + reason + '\n\nTexts sent:\n' + transcript;
          let patched = false, assignee = handoffTo;
          for (let attempt = 0; attempt < 3 && !patched; attempt++) {
            const { data: fr, error: fe } = await admin.from('leads').select('id,notes,activity_log,updated_at,assigned_to').eq('id', m.lead_id).limit(1);
            if (fe || !fr || !fr.length) break;
            const cur: any = fr[0];
            const existingOwner = String(cur.assigned_to || '').trim();
            assignee = existingOwner || handoffTo;   // keep an existing CRM owner, otherwise the hand-off person
            const log = (Array.isArray(cur.activity_log) ? cur.activity_log.slice() : []).concat([{ at: stamp, by: 'D4D Text Bot', note: 'Hand-off to ' + assignee + ': ' + reason, type: 'Bot Handoff' }]);
            const patch: any = { follow_up_date: todayStr, notes: noteBlock + (cur.notes ? '\n\n---\n' + cur.notes : ''), activity_log: log, updated_at: stamp, updated_by: 'D4D Text Bot' };
            if (!existingOwner) { patch.assigned_to = handoffTo; patch.assigned_by = 'Auto (D4D bot)'; patch.assigned_at = stamp; }
            let q: any = admin.from('leads').update(patch).eq('id', m.lead_id);
            q = cur.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', cur.updated_at);
            const { data: upd, error: ue } = await q.select('id');
            if (ue) { await alert('d4d_handoff_error', 'Lead ' + m.lead_id + ': ' + ue.message); break; }
            if (upd && upd.length) patched = true;
          }
          if (!patched) { await done('failed', 'could not update the lead for the hand-off'); await alert('d4d_handoff_error', 'Lead ' + m.lead_id + ' hand-off failed: lead not updated'); continue; }
          await assignGhl(contactId, ct);
          const rec: any = { lead_id: m.lead_id, ghl_contact_id: contactId, name: lead.name, phone: '+1' + d10(m.phone), reason, transcript, audience: 'd4d', assigned_to: assignee, assigned_by: 'Auto (D4D bot)', assigned_at: stamp };
          const { data: ins, error: hErr } = await admin.from('bot_handoffs').insert(rec).select('id').limit(1);
          if (hErr) { await alert('d4d_handoff_error', 'Lead ' + m.lead_id + ' assigned but popup row failed: ' + hErr.message); }
          try {
            const { data: us } = await admin.from('app_users').select('name,email,notify_email').eq('disabled', false).ilike('name', assignee).limit(1);
            const addr = us && us[0] ? handoffAddr(us[0]) : '';
            if (addr) {
              const ok = await sendMail([addr], '🚗 D4D hand-off: ' + (lead.name || m.phone) + ' - ' + reason, rec);
              if (ok && ins && ins[0]) await admin.from('bot_handoffs').update({ emailed_to: addr, emailed_at: new Date().toISOString() }).eq('id', ins[0].id);
            }
          } catch (_e) { await alert('d4d_handoff_error', 'Lead ' + m.lead_id + ' hand-off email failed'); }
          await done('sent', 'handed off to ' + assignee);
          continue;
        }

        // tag so the "D4D Bot" workflow answers replies; if tagging fails we do not send
        const needTags = BOT_TAGS.filter((t) => !tags.some((x) => x.toLowerCase() === t));
        if (needTags.length) {
          const tr = await fetch(GHL + '/contacts/' + encodeURIComponent(contactId) + '/tags', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ tags: needTags }), signal: AbortSignal.timeout(20000) });
          if (!tr.ok) { await done('failed', 'could not add tags (' + tr.status + '), not sent'); continue; }
        }
        // GHL owner = Zablon (only when the contact has none yet) so the conversation lands in his inbox
        if (m.step === 1) await assignGhl(contactId, ct);

        let sentOk = false, note = '';
        try {
          const msgBody: any = { type: 'SMS', contactId, message: m.message };
          const rowFrom = String(m.from_number || fromNumber || '').trim();
          if (rowFrom) msgBody.fromNumber = rowFrom;
          const r = await fetch(GHL + '/conversations/messages', { method: 'POST', headers: { ...H, Version: '2021-04-15', 'Content-Type': 'application/json' }, body: JSON.stringify(msgBody), signal: AbortSignal.timeout(25000) });
          if (r.ok) sentOk = true; else note = 'GHL ' + r.status + ': ' + (await r.text()).slice(0, 150);
        } catch (_e) { await done('failed', 'GHL send timed out - NOT resent, check GHL thread'); continue; }
        if (!sentOk) { await done('failed', note); continue; }
        await done('sent', '');

        // tick the Texts circle for this step on the lead's chosen number + activity log.
        // Re-read the lead right before writing and only write if it did not change in between (retry up to 3x).
        let ticked = false;
        for (let attempt = 0; attempt < 3 && !ticked; attempt++) {
          const nowIso = new Date().toISOString();
          const { data: fr, error: fe } = await admin.from('leads').select('id,phone,notes,phones,activity_log,updated_at').eq('id', m.lead_id).limit(1);
          if (fe || !fr || !fr.length) break;
          const cur: any = fr[0];
          const fresh = plGet(cur);
          const p = fresh.find((x) => d10(x.n) === d10(m.phone));
          if (p) {
            if (!Array.isArray(p.tx)) { p.tx = []; for (let i = 0; i < 3; i++) p.tx.push(i < (p.texts || 0) ? 1 : 0); }
            while (p.tx.length < 3) p.tx.push(0);
            p.tx[m.step - 1] = 1;
            p.texts = p.tx.reduce((a: number, b: number) => a + (b ? 1 : 0), 0);
          }
          const log = Array.isArray(cur.activity_log) ? cur.activity_log.slice() : [];
          log.push({ at: nowIso, by: 'D4D Text Bot', note: (m.step === 1 ? 'Opener text sent' : 'Follow-up text ' + m.step + ' sent') + ' to ' + d10(m.phone), type: 'Text attempt' });
          let q: any = admin.from('leads').update({ phones: fresh, activity_log: log, updated_at: nowIso, updated_by: 'D4D Text Bot' }).eq('id', m.lead_id);
          q = cur.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', cur.updated_at);
          const { data: upd, error: ue } = await q.select('id');
          if (ue) { await alert('d4d_tick_error', 'Lead ' + m.lead_id + ' circle not ticked: ' + ue.message); break; }
          if (upd && upd.length) ticked = true;
        }
        if (!ticked) await alert('d4d_tick_error', 'Lead ' + m.lead_id + ' text ' + m.step + ' was SENT but the circle could not be ticked (tick it by hand)');

        // schedule what comes next: text 2 after 24h; then (plan of 2 texts) the hand-off 24h after text 2, or (old plan of 3) text 3 on day 3
        const maxStep = Number(m.max_step) || 2;
        const next: any = { lead_id: m.lead_id, phone: m.phone, contact_id: contactId, name: m.name, address: m.address, created_by: m.created_by, max_step: maxStep, from_number: m.from_number || null, ...(isSecond ? { note: 'second number' } : {}) };
        if (m.step === 1) {
          Object.assign(next, { step: 2, kind: 'text', message: render(tpl.step2 || '', m.address || ''), send_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString() });
        } else if (m.step === 2 && firstRow) {
          // second number finished: the postponed hand-off runs 48h from now (no second hand-off row)
          await admin.from('d4d_bot_queue').update({ send_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString() }).eq('id', firstRow.id).eq('status', 'pending');
        } else if (m.step === 2 && maxStep <= 2) {
          Object.assign(next, { step: 3, kind: 'handoff', message: 'HAND-OFF to ' + handoffTo, send_at: new Date(Date.now() + (c.d4d_bot_second_number === 'on' && secondCandidates(lead, m.phone).length ? 24 : 48) * 3600 * 1000).toISOString() });
        } else if (m.step === 2) {
          const { data: s1 } = await admin.from('d4d_bot_queue').select('sent_at').eq('lead_id', m.lead_id).eq('phone', m.phone).eq('step', 1).eq('status', 'sent').limit(1);
          const base = (s1 && s1[0] && s1[0].sent_at) ? new Date(s1[0].sent_at).getTime() : Date.now();
          Object.assign(next, { step: 3, kind: 'text', message: render(tpl.step3 || '', m.address || ''), send_at: new Date(Math.max(base + 72 * 3600 * 1000, Date.now() + 12 * 3600 * 1000)).toISOString() });
        }
        if (next.step && next.message && next.message.trim()) {
          const { error: ie } = await admin.from('d4d_bot_queue').insert(next);
          if (ie) await alert('d4d_next_step_error', 'Lead ' + m.lead_id + ' step ' + next.step + ' not scheduled: ' + ie.message);
        }
      } catch (e) {
        await done('failed', 'exception: ' + String((e as Error).message).slice(0, 150));
      }
    }
    return json({ ok: true, processed: out.length, out });
  } catch (e) {
    await alert('d4d_exception', String((e as Error).message));
    return json({ ok: false, error: String((e as Error).message) });
  }
});
