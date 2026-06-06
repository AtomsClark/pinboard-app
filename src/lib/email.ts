// Thin Resend wrapper. Falls back to console-logging the message body when
// RESEND_API_KEY is unset — handy for local dev and the first prod deploy
// before Resend DNS is verified.

interface Env {
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
}

export interface SendArgs {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(env: Env, args: SendArgs): Promise<{ ok: boolean; error?: string }> {
  const from = env.MAIL_FROM || 'pinboard <noreply@pinboard.club>';
  if (!env.RESEND_API_KEY) {
    console.log('[email:stub]', { from, ...args });
    return { ok: true };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [args.to],
        subject: args.subject,
        text: args.text,
        ...(args.html ? { html: args.html } : {}),
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error('[email] resend failed', res.status, body);
      return { ok: false, error: `resend ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    console.error('[email] resend threw', err);
    return { ok: false, error: String(err) };
  }
}

export function magicLinkEmail(url: string, email: string): SendArgs {
  return {
    to: email,
    subject: 'your pinboard sign-in link',
    text: `click to sign in: ${url}\n\nthis link is good for 30 minutes and one use.\n\nif you didn't ask for this, ignore it.`,
    html: `<p>click to sign in to pinboard:</p>
<p><a href="${url}">${url}</a></p>
<p style="color:#888;font-size:12px">good for 30 minutes, one use. if you didn't ask for this, ignore it.</p>`,
  };
}
