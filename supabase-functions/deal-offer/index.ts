// deal-offer — PUBLIC. A buyer submits an offer from the deal page. Stored in crm_deal_offers and emailed to Mestate.
// Body: { token, name, amount, phone, email, message, website(honeypot) }. verify_jwt = false (unguessable deal token).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const line = (v: unknown, n: number) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, detail: 'POST only' }, 405);
  try {
    const b: any = await req.json().catch(() => ({}));
    if (line(b.website, 50)) return json({ ok: true }); // honeypot: bots fill it
    const token = line(b.token, 80).replace(/[^A-Za-z0-9_-]/g, ''), name = line(b.name, 80), amount = line(b.amount, 20);
    const phone = line(b.phone, 30), email = line(b.email, 120), message = line(b.message, 600);
    if (!token || !name || !amount) return json({ ok: false, detail: 'Name and offer are required.' }, 400);
    if (!phone && !email) return json({ ok: false, detail: 'Add a phone number or email.' }, 400);
    if (email && !EMAIL_RE.test(email)) return json({ ok: false, detail: 'That email does not look right.' }, 400);

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: p } = await db.from('crm_properties').select('id,address').or(`share_token.eq.${token},email_fields->>linkToken.eq.${token}`).limit(1).maybeSingle();
    if (!p) return json({ ok: false, detail: 'This deal link is out of date.' }, 404);

    const since = (ms: number) => new Date(Date.now() - ms).toISOString();
    const { data: recent } = await db.from('crm_deal_offers').select('name,amount,phone,email').eq('property_id', p.id).gte('created_at', since(3600e3));
    if ((recent || []).some((r) => r.name === name && r.amount === amount && r.phone === phone && r.email === email)) return json({ ok: true, duplicate: true });
    const { count } = await db.from('crm_deal_offers').select('id', { count: 'exact', head: true }).gte('created_at', since(3600e3));
    if ((recent || []).length >= 15 || (count || 0) >= 100) return json({ ok: false, detail: 'Too many offers right now. Please call or text us.' }, 429);

    const { error } = await db.from('crm_deal_offers').insert({ property_id: p.id, name, amount, phone, email, message });
    if (error) throw error;

    // Alert email. The offer is already saved, so a mail problem never loses it.
    const key = Deno.env.get('RESEND_API_KEY');
    if (key) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'MEstate Offers <mestate@mail.mestate.win>', to: ['contact@mestate.info'], ...(email ? { reply_to: email } : {}),
          subject: `New offer ${amount} on ${p.address}`,
          text: `Deal: ${p.address}\nOffer: ${amount}\nName: ${name}\nPhone: ${phone}\nEmail: ${email}\nNote: ${message}\n\nSee it in the CRM under Dispo.`,
        }),
      });
      if (!r.ok) console.error('offer alert email failed', r.status, await r.text());
    }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ ok: false, detail: 'Something went wrong.' }, 500);
  }
});
