// crm-email-send — sends ONE 1-to-1 email from the CRM through Resend. Recipients only ever see "MEstate <mestate@mail.mestate.win>".
// Body: { record_kind:'lead'|'task', record_id, sender_key:'micky'|'biruk', to, subject, body, client_id }. verify_jwt = true.
// sender_key decides WHO GETS THE REPLIES (micky -> contact@mestate.info, biruk -> his Gmail) and which signature is added; see crm-email-inbound.
// Replies go to mestate@mail.mestate.win; crm-email-inbound catches them and files them on the same lead.
// Never silent: every attempt writes a crm_emails row; a failure is stored with its error and returned to the browser.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const RESEND_KEY = Deno.env.get('RESEND_API_KEY') || '';
const GMAIL_BIRUK_PASS = (Deno.env.get('GMAIL_BIRUK_APP_PASSWORD') || '').replace(/\s+/g, '');
const MAIL_DOMAIN = 'mail.mestate.win';
const SENDERS: Record<string, { name: string; provider: 'resend' | 'gmail'; from: string }> = {
  // `name` is what the recipient sees as the sender (brand name, never a person). Change here to change it everywhere.
  micky: { name: 'MEstate', provider: 'resend', from: 'mestate@' + MAIL_DOMAIN },
  biruk: { name: 'MEstate', provider: 'resend', from: 'mestate@' + MAIL_DOMAIN },
};
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const oneLine = (v: unknown) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;
// Paragraphs (blank line = new paragraph, tight 14px gap); a single line break stays inside the paragraph.
// "Label: value" lines get a BOLD label (text before the colon). URLs (https://) are never treated as labels.
const toHtml = (t: string) => {
  const paras = t.replace(/\r/g, '').trim().split(/\n{2,}/).map((p) =>
    '<p style="margin:0 0 14px">' + p.split('\n').map((line) => {
      const e = esc(line);
      const m = e.match(/^([A-Za-z][A-Za-z0-9 \/&'()\u2019-]{0,38}):(\s.*|)$/);
      return m ? '<b>' + m[1] + ':</b>' + m[2] : e;
    }).join('<br>') + '</p>');
  return '<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:14.5px;line-height:1.5;color:#0f172a">' + paras.join('') + '</div>';
};
// ---- Signature (added to every email automatically; the browser sends the message WITHOUT a signature) ----
const LOGO = 'https://files.leadconnectorhq.com/file/6af34cda923b4bc1095d2a67/mestate-logo.png';
const SITE = 'https://www.mestate.info/';
const ADDRESS = '2300 Wilson Blvd, Arlington VA 22201';
const MAP = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(ADDRESS);
const PEOPLE: Record<string, { name: string; title: string; phone: string; email: string }> = {
  micky: { name: 'Micky Atakilt', title: 'Managing Partner', phone: '202-509-5722', email: 'contact@mestate.info' },
  biruk: { name: 'Biruk Nega', title: 'Acquisitions Manager', phone: '', email: 'birukmestate@gmail.com' },
};
function sigRow(icon: string, inner: string) { return '<tr><td style="padding:2px 8px 2px 0;font-size:13.5px">' + icon + '</td><td style="padding:2px 0;font-size:13.5px">' + inner + '</td></tr>'; }
function sigHtml(k: string): string {
  const p = PEOPLE[k]; if (!p) return '';
  const link = (href: string, t: string, color: string) => '<a href="' + href + '" style="color:' + color + ';text-decoration:underline">' + esc(t) + '</a>';
  return '<div style="font-family:Arial,Helvetica,sans-serif;color:#222222;font-size:13.5px;line-height:1.4;margin-top:14px">'
    + '<div style="margin:0 0 6px">--</div>'
    + '<div><a href="' + SITE + '"><img src="' + LOGO + '" alt="MEstate" width="72" style="display:block;width:72px;height:auto;border:0;margin:0 0 4px"></a>'
    + '<div style="font-size:15px;font-weight:bold;font-style:italic;margin:2px 0"><i>' + esc(p.name) + '</i></div>'
    + (p.title ? '<div style="font-size:13.5px;font-style:italic;margin:0 0 4px">' + esc(p.title) + '</div>' : '') + '</div>'
    + '<div style="border-top:2px solid #d4d4d4;width:260px;max-width:100%;margin:8px 0 6px"></div>'
    + '<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tbody>'
    + (p.phone ? sigRow('&#128222;', link('tel:+1' + p.phone.replace(/\D/g, ''), p.phone, '#222222')) : '')
    + sigRow('&#128205;', link(MAP, ADDRESS, '#222222'))
    + sigRow('&#9993;&#65039;', link('mailto:' + p.email, p.email, '#1a56c4'))
    + sigRow('&#127760;', link(SITE, SITE, '#1a56c4'))
    + '</tbody></table></div>';
}
function sigText(k: string): string {
  const p = PEOPLE[k]; if (!p) return '';
  return '\n\n--\n' + p.name + '\n' + (p.title ? p.title + '\n' : '') + (p.phone ? p.phone + '\n' : '') + ADDRESS + '\n' + p.email + '\n' + SITE + '\n';
}
function newToken(): string { const a = new Uint8Array(6); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, reason: 'post_only' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let rowId = '';
  try {
    const b: any = await req.json().catch(() => ({}));
    const kind = b.record_kind === 'task' ? 'task' : b.record_kind === 'lead' ? 'lead' : '';
    const recordId = oneLine(b.record_id).slice(0, 64);
    let sk = oneLine(b.sender_key);
    let sender = SENDERS[sk];
    const to = oneLine(b.to);
    const subject = oneLine(b.subject).slice(0, 300) || 'Message from MEstate'; // subject is optional
    const body = String(b.body ?? '').replace(/\r/g, '').slice(0, 20000);
    const clientId = oneLine(b.client_id).slice(0, 80);
    if (!kind || !recordId) return json({ ok: false, reason: 'bad_record' }, 400);
    if (!sender) return json({ ok: false, reason: 'bad_sender' }, 400);
    if (!EMAIL_RE.test(to)) return json({ ok: false, reason: 'bad_to', detail: 'That is not a valid email address.' }, 400);
    if (!body.trim()) return json({ ok: false, reason: 'empty', detail: 'Message is required.' }, 400);
    if (!clientId) return json({ ok: false, reason: 'no_client_id' }, 400);
    // Attachments: [{ filename, content(base64) }], max 10 files / 10 MB total. Only the file names are kept in the CRM history.
    const atts: { filename: string; content: string }[] = [];
    let attBytes = 0;
    for (const a of (Array.isArray(b.attachments) ? b.attachments.slice(0, 10) : [])) {
      const fn = oneLine(a?.filename).replace(/[\\/]/g, '_').slice(0, 120);
      const c = String(a?.content ?? '').replace(/\s+/g, '');
      if (!fn || !c) continue;
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(c)) return json({ ok: false, reason: 'bad_attachment', detail: 'An attachment could not be read.' }, 400);
      attBytes += Math.floor(c.length * 3 / 4);
      atts.push({ filename: fn, content: c });
    }
    if (attBytes > 10 * 1024 * 1024) return json({ ok: false, reason: 'too_big', detail: 'Attachments are over 10 MB in total.' }, 400);
    const attNote = atts.length ? '\n\n\u{1F4CE} Attached: ' + atts.map((a) => a.filename).join(', ') : '';

    // who is logged in (for the history line)
    let sentBy = '';
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (jwt) { const { data: u } = await admin.auth.getUser(jwt); sentBy = u?.user?.email || ''; }
    // Biruk's login always sends as Biruk, so his emails and replies stay in his own view (Mike, the owner, sees everything).
    if (sentBy.toLowerCase() === 'birukmestate@gmail.com') { sk = 'biruk'; sender = SENDERS[sk]; }

    // Claim the client_id first: a double click can never send twice.
    const token = newToken();
    // Clean address people see when they hit Reply. The CRM finds the lead from who replied + the subject (see crm-email-inbound); `token` is only an internal id.
    const replyTo = 'MEstate <mestate@' + MAIL_DOMAIN + '>';
    const { data: ins, error: insErr } = await admin.from('crm_emails').insert({
      direction: 'out', record_kind: kind, record_id: recordId, sender_key: sk, from_addr: sender.from, to_addr: to,
      subject, body_text: body + attNote, body_html: toHtml(body + attNote) + sigHtml(sk), provider: sender.provider, token, client_id: clientId,
      status: 'failed', error: 'sending…', sent_by: sentBy,
    }).select('id').single();
    if (insErr) {
      if (String(insErr.message).includes('crm_emails_client_uidx')) return json({ ok: true, duplicate: true });
      return json({ ok: false, reason: 'db_error', detail: insErr.message }, 500);
    }
    rowId = ins.id;

    let providerId = '';
    if (sender.provider === 'resend') {
      if (!RESEND_KEY) throw new Error('RESEND_API_KEY is not set');
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + RESEND_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: sender.name + ' <' + sender.from + '>', to: [to], subject, text: body.replace(/\s+$/, '') + sigText(sk), html: toHtml(body) + sigHtml(sk), reply_to: replyTo, ...(atts.length ? { attachments: atts } : {}) }),
        signal: AbortSignal.timeout(45000),
      });
      const t = await r.text();
      if (!r.ok) throw new Error('Resend ' + r.status + ': ' + t.slice(0, 300));
      providerId = (JSON.parse(t).id as string) || '';
    } else {
      if (!GMAIL_BIRUK_PASS) {
        await admin.from('crm_emails').update({ error: 'Gmail sender is not connected (no app password saved).' }).eq('id', rowId);
        return json({ ok: false, reason: 'gmail_not_connected', detail: 'That Gmail sender is not connected.' }, 409);
      }
      const tr = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: sender.from, pass: GMAIL_BIRUK_PASS }, connectionTimeout: 15000, socketTimeout: 20000 });
      const info = await tr.sendMail({ from: '"' + sender.name + '" <' + sender.from + '>', to, subject, text: body.replace(/\s+$/, '') + sigText(sk), html: toHtml(body) + sigHtml(sk), replyTo, attachments: atts.map((a) => ({ filename: a.filename, content: a.content, encoding: 'base64' })) });
      providerId = String(info.messageId || '');
    }
    const { error: upErr } = await admin.from('crm_emails').update({ status: 'sent', error: null, provider_id: providerId || null }).eq('id', rowId);
    if (upErr) console.error('crm-email-send: sent but could not mark row', rowId, upErr.message);
    return json({ ok: true, id: rowId, provider: sender.provider, token });
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 400);
    if (rowId) await admin.from('crm_emails').update({ status: 'failed', error: msg }).eq('id', rowId);
    return json({ ok: false, reason: 'send_failed', detail: msg }, 502);
  }
});
