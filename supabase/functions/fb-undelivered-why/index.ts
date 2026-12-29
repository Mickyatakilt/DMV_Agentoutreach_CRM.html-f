// Why did a text not arrive? Returns GoHighLevel's error for each message in the caller's own fb_undelivered() list.
// Read only. The list comes from the database with the caller's sign-in, so no ids are accepted from the browser.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('authorization') || '' } } });
    const { data: rows, error } = await caller.rpc('fb_undelivered');
    if (error) return json({ ok: false, reason: 'not_authorized' }, 401);
    const ids: string[] = (rows || []).slice(0, 60).map((r: any) => r.message_id);
    const reasons: Record<string, string> = {};
    if (!ids.length) return json({ ok: true, reasons });
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: cfg } = await admin.from('app_config').select('value').eq('key', 'ghl_token').single();
    for (let i = 0; i < ids.length; i += 4) {
      await Promise.all(ids.slice(i, i + 4).map(async (id) => {
        const r = await fetch(`https://services.leadconnectorhq.com/conversations/messages/${encodeURIComponent(id)}`, {
          headers: { Authorization: `Bearer ${cfg?.value}`, Version: '2021-04-15', Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (fb-undelivered-why)' },
        });
        if (!r.ok) return;
        const j = await r.json().catch(() => null);
        if (j) reasons[id] = String(j.message?.error || j.error || '');
      }));
    }
    return json({ ok: true, reasons });
  } catch (e) {
    return json({ ok: false, reason: 'exception', error: String((e as Error).message) }, 500);
  }
});
