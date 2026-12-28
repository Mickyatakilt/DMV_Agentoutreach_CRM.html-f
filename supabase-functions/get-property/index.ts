import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    let token = new URL(req.url).searchParams.get('token') || '';
    if (!token && req.method === 'POST') {
      try { const b = await req.json(); token = (b && b.token) || ''; } catch (_e) { /* ignore */ }
    }
    token = String(token || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
    if (!token) return json({ error: 'missing token' }, 400);

    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return json({ error: 'server not configured' }, 500);

    // Service role read, ONE row by unguessable token, marketing fields ONLY (no PII, no created_by).
    const q = url + '/rest/v1/crm_properties?or=(share_token.eq.' + token + ',email_fields->>linkToken.eq.' + token + ')' +
      '&select=address,header_photo,price,arv,beds,baths,sqft,basement,description,comps,comps_photos,notes,photos,photos_link,status,email_fields&limit=1';
    const r = await fetch(q, { headers: { apikey: key, Authorization: 'Bearer ' + key } });
    if (!r.ok) return json({ error: 'lookup failed' }, 502);
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'not found' }, 404);
    const p = rows[0];
    // Buyers only ever get the address as written for the email (the full one stays private).
    const pub = String(p.email_fields?.publicAddress || '');
    {
      // Also take the hidden house number out of any free text ("2404 Metts Dr" -> "Metts Dr").
      const m = String(p.address || '').match(/^\s*(\d+)[-A-Za-z0-9]*\s+([A-Za-z0-9]+)/);
      if (m && !new RegExp('(^|[^0-9])' + m[1] + '(?![0-9])').test(pub)) {
        const re = new RegExp('\\b' + m[1] + '(-?[A-Za-z])?(\\s|&nbsp;)+(?=' + m[2] + ')', 'gi');
        for (const k of ['description', 'comps', 'notes', 'basement']) if (p[k]) p[k] = String(p[k]).replace(re, '');
        for (const k of ['highlights', 'headline', 'subject', 'preview', 'compNote', 'cityState', 'rehab']) if (p.email_fields?.[k]) p.email_fields[k] = String(p.email_fields[k]).replace(re, '');
        for (const c of p.email_fields?.comps || []) if (c?.addr) c.addr = String(c.addr).replace(re, '');
      }
      const parts = String(p.address || '').split(',').map((s) => s.trim().replace(/\s*\d{5}(-\d{4})?$/, '').trim()).filter(Boolean);
      const street = /\S\s+(st|street|dr|drive|rd|road|ave|avenue|ln|lane|ct|court|blvd|way|pl|place|cir|circle|ter|terrace|hwy|pike|pkwy|trl|trail)\.?(\s+(n|s|e|w|ne|nw|se|sw))?$/i;
      const city = parts.length < 2 ? '' : parts.filter((s) => !/[\d#]/.test(s) && !street.test(s)).slice(-2).join(', ');
      // Blank box = the saved address with the last two house-number digits hidden (2404 -> 24xx).
      const full = String(p.address || '').trim();
      const masked = /^\d/.test(full) ? full.replace(/^(\d+)[A-Za-z]?(?![0-9A-Za-z])(\s*-\s*\d+[A-Za-z]?(?![0-9A-Za-z]))?/, (_all, n) => n.slice(0, -2) + 'xx') : '';
      p.address = pub || masked || city;
      if (!pub && city && !p.email_fields?.cityState) p.email_fields = { ...(p.email_fields || {}), cityState: city };
    }
    return json({ property: p }, 200);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
