// slack-oauth — Slack redirects here after Mike clicks Allow on "Connect my Slack" (verify_jwt = false).
// Stores his user token (needed to read his own DMs). The token is never sent to the browser.
import { createClient } from 'jsr:@supabase/supabase-js@2';
const page = (t: string, ok: boolean) => new Response('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:-apple-system,Segoe UI,Arial;max-width:420px;margin:15vh auto;text-align:center"><h2 style="color:' + (ok ? '#16a34a' : '#dc2626') + '">' + t + '</h2><p>' + (ok ? 'You can close this tab and go back to the CRM Slack tab.' : 'Go back and try Connect my Slack again.') + '</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
Deno.serve(async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get('code') || '';
  if (u.searchParams.get('error')) return page('Slack was not connected (' + u.searchParams.get('error') + ')', false);
  if (!code) return page('Missing code', false);
  const cid = Deno.env.get('SLACK_CLIENT_ID') || '', sec = Deno.env.get('SLACK_CLIENT_SECRET') || '';
  if (!cid || !sec) return page('Slack client secret is not saved in Supabase yet', false);
  const redirect = u.origin + u.pathname.replace(/^\/functions\/v1/, '/functions/v1');
  const r = await fetch('https://slack.com/api/oauth.v2.access', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: cid, client_secret: sec, redirect_uri: 'https://jwctfsapxrdzznjaaufo.supabase.co/functions/v1/slack-oauth' }) });
  const j: any = await r.json().catch(() => ({}));
  if (!j.ok || !j.authed_user?.access_token) return page('Slack said: ' + (j.error || 'failed'), false);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const info: any = await (await fetch('https://slack.com/api/users.info?user=' + j.authed_user.id, { headers: { Authorization: 'Bearer ' + j.authed_user.access_token } })).json().catch(() => ({}));
  const { error } = await admin.from('crm_slack_user_tokens').upsert({ slack_user_id: j.authed_user.id, slack_user_name: info?.user?.real_name || info?.user?.name || null, team_id: j.team?.id || null, token: j.authed_user.access_token, scope: j.authed_user.scope || '' });
  if (error) return page('Could not save: ' + error.message, false);
  return page('Slack connected', true);
});
