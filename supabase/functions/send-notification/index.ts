// send-notification — fan a `notifications` row out to email + Expo push.
//
// Invoked by the `notify_fanout` DB trigger (migration 031) via pg_net on every
// INSERT into public.notifications, OR directly with a JSON body of the same
// shape. It looks up the recipient's email + push tokens with the service role,
// sends a branded email over Gmail SMTP, and pushes to every registered device.
//
// Secrets (set with `supabase secrets set …`, see deploy notes):
//   SMTP_HOSTNAME   smtp.gmail.com
//   SMTP_PORT       465   (implicit TLS — 587/STARTTLS is unreliable on the
//                          Edge Runtime and fails with "Bad resource ID")
//   SMTP_USERNAME   sales@upshotbrandmedia.com
//   SMTP_PASSWORD   <gmail app password>
//   SMTP_FROM_NAME  Upshot Brand Media
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

type NotificationRecord = {
  id?: string;
  user_id: string;
  title: string;
  body: string;
  type: string;
  reference_id?: string | null;
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SMTP_HOSTNAME = Deno.env.get('SMTP_HOSTNAME') ?? 'smtp.gmail.com';
const SMTP_PORT = Number(Deno.env.get('SMTP_PORT') ?? '465');
const SMTP_USERNAME = Deno.env.get('SMTP_USERNAME') ?? 'tech@upshotbrandmedia.com';
const SMTP_PASSWORD = Deno.env.get('SMTP_PASSWORD') ?? '';
const SMTP_FROM_NAME = Deno.env.get('SMTP_FROM_NAME') ?? 'Upshot Brand Media';

const admin = createClient(SUPABASE_URL, SERVICE_KEY);

// The SMTP client (denomailer) can emit an *asynchronous* error from its
// background socket read loop — e.g. when Gmail resets the connection or the
// app password is rejected. That rejection escapes the normal try/catch and
// terminates the whole isolate (the request then fails with a 503 and the push
// never goes out). Swallow those stray errors so a mail hiccup can never take
// the worker — and the push — down with it.
globalThis.addEventListener('unhandledrejection', (e) => {
  e.preventDefault();
  console.error('unhandledrejection (suppressed):', (e as PromiseRejectionEvent).reason);
});
globalThis.addEventListener('error', (e) => {
  e.preventDefault();
  console.error('uncaught error (suppressed):', (e as ErrorEvent).error ?? (e as ErrorEvent).message);
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const LOGO_URL = 'https://vflwzsgezjnwetbcybdz.supabase.co/storage/v1/object/public/event-covers/brand/upshot-logo.png';
const WEBSITE_URL = 'https://upshotbrandmedia.com';
const STORE_URL = 'https://play.google.com/store/apps/details?id=upshot.ap';

function emailHtml(title: string, body: string): string {
  // Branded, email-client-safe template: table layout + inline styles only, so
  // it renders consistently in Gmail, Outlook and Apple Mail.
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(body);
  const year = new Date().getFullYear();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background:#f4f5f3;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <tr>
      <td align="center" style="padding:28px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e7e9e5;">
          <tr>
            <td style="background:#0E0E0E;padding:26px 28px;text-align:center;">
              <img src="${LOGO_URL}" alt="UPSHOT" height="34" style="height:34px;width:auto;display:inline-block;border:0;outline:none;text-decoration:none;" />
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 8px;">
              <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#0E0E0E;font-weight:700;">${safeTitle}</h1>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#3a3f39;">${safeBody}</p>
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="border-radius:12px;background:#C7F23A;">
                    <a href="${STORE_URL}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:700;color:#0E0E0E;text-decoration:none;border-radius:12px;">Open Upshot &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 0;">
              <div style="border-top:1px solid #eef0ec;padding-top:20px;">
                <p style="margin:0 0 6px;font-size:14px;line-height:1.55;color:#6b716a;">Discover events, workshops and meetups happening around you — and apply in a tap.</p>
                <p style="margin:0;font-size:14px;"><a href="${WEBSITE_URL}" style="color:#0E0E0E;font-weight:600;text-decoration:none;">upshotbrandmedia.com</a></p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 32px 30px;">
              <p style="margin:0;font-size:12px;line-height:1.5;color:#9AA09A;">You're receiving this because you have an Upshot account.<br/>&copy; ${year} Upshot Brand Media. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string),
  );
}

async function sendEmail(to: string, title: string, body: string): Promise<void> {
  if (!SMTP_USERNAME || !SMTP_PASSWORD) {
    console.warn('SMTP not configured; skipping email to', to);
    return;
  }
  const client = new SMTPClient({
    connection: {
      hostname: SMTP_HOSTNAME,
      port: SMTP_PORT,
      tls: SMTP_PORT === 465, // 587 negotiates STARTTLS; 465 is implicit TLS
      auth: { username: SMTP_USERNAME, password: SMTP_PASSWORD },
    },
  });
  try {
    await client.send({
      from: `${SMTP_FROM_NAME} <${SMTP_USERNAME}>`,
      to,
      subject: title,
      content: body, // plain-text fallback
      html: emailHtml(title, body),
    });
  } finally {
    // denomailer's close() may return void (not a promise), so wrap it rather
    // than calling .catch() on the result.
    try {
      await client.close();
    } catch { /* ignore close errors */ }
  }
}

async function sendPush(tokens: string[], title: string, body: string, data: Record<string, unknown>): Promise<void> {
  const valid = tokens.filter((t) => t && t.startsWith('ExponentPushToken'));
  if (valid.length === 0) return;
  const messages = valid.map((to) => ({
    to,
    title,
    body,
    sound: 'default',
    priority: 'high', // wake Android out of Doze so the notification shows immediately
    channelId: 'default_v2', // HIGH-importance channel the app registers (heads-up banner, even in foreground)
    data,
  }));
  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(messages),
  });
  if (!res.ok) console.error('Expo push failed', res.status, await res.text().catch(() => ''));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  let payload: { record?: NotificationRecord } & Partial<NotificationRecord>;
  try {
    payload = await req.json();
  } catch {
    return json(400, { error: 'Invalid JSON' });
  }

  // Accept both the DB-webhook shape ({ record }) and a flat notification body.
  const record: NotificationRecord | undefined = payload.record ?? (payload.user_id ? (payload as NotificationRecord) : undefined);
  if (!record?.user_id || !record.title) return json(400, { error: 'Missing notification fields' });

  // Recipient email + push tokens.
  const [{ data: profile }, { data: tokenRows }] = await Promise.all([
    admin.from('profiles').select('email, full_name').eq('id', record.user_id).single(),
    admin.from('push_tokens').select('token').eq('user_id', record.user_id),
  ]);

  const results: Record<string, string> = {};
  const data = { type: record.type, reference_id: record.reference_id ?? null };

  // Push FIRST — it's what the user sees on their phone, and it must not be held
  // hostage by a slow or failing email send.
  try {
    await sendPush((tokenRows ?? []).map((r) => r.token), record.title, record.body, data);
    results.push = `${(tokenRows ?? []).length} token(s)`;
  } catch (e) {
    results.push = `error: ${e instanceof Error ? e.message : String(e)}`;
    console.error('push error', e);
  }

  // Email second. Any failure here is isolated and never blocks the push above.
  if (profile?.email) {
    try {
      await sendEmail(profile.email, record.title, record.body);
      results.email = 'sent';
    } catch (e) {
      results.email = `error: ${e instanceof Error ? e.message : String(e)}`;
      console.error('email error', e);
    }
  } else {
    results.email = 'no-address';
  }

  // Always 200 so the pg_net trigger never retry-storms on a soft failure.
  return json(200, { ok: true, results });
});
