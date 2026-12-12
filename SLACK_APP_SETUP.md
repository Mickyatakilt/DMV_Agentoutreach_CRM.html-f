# Slack ↔ CRM setup (about 5 minutes, admin only)

1. Go to https://api.slack.com/apps → **Create New App** → **From a manifest** → pick your workspace → paste the JSON below → Create.
2. **Install to Workspace** (Install App page) → Allow.
3. Copy two values and save them as Supabase secrets (Project → Edge Functions → Secrets):
   - `SLACK_BOT_TOKEN` = *Install App → Bot User OAuth Token* (starts with `xoxb-`)
   - `SLACK_SIGNING_SECRET` = *Basic Information → Signing Secret*
   - (optional) `CRM_URL` = the live CRM address, so Slack messages get an "Open in CRM" link
4. In Slack, in each channel you want in the CRM: type `/invite @MEstate CRM`.
5. Reload the CRM → **Slack** tab. It should say "Connected".

```json
{
  "display_information": { "name": "MEstate CRM", "description": "Two-way Slack inbox for the MEstate CRM" },
  "features": { "bot_user": { "display_name": "MEstate CRM", "always_online": true } },
  "oauth_config": { "scopes": { "bot": [
    "chat:write", "chat:write.customize", "channels:read", "groups:read", "im:read", "mpim:read",
    "channels:history", "groups:history", "im:history", "mpim:history", "users:read", "files:read"
  ] } },
  "settings": {
    "event_subscriptions": {
      "request_url": "https://jwctfsapxrdzznjaaufo.supabase.co/functions/v1/slack-events",
      "bot_events": [ "message.channels", "message.groups", "message.im", "message.mpim" ]
    },
    "org_deploy_enabled": false, "socket_mode_enabled": false, "token_rotation_enabled": false
  }
}
```
Note: Slack verifies the Request URL when you save the manifest; it only passes after `SLACK_SIGNING_SECRET` is set. If it fails, create the app, set the secrets, then re-save **Event Subscriptions**.
