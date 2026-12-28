// The one page of the sign-in: a box for the news key. No script, no cookies, nothing loaded from elsewhere.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:light-dark(#fff,#111);color:light-dark(#111,#f2f2f2);font:17px/1.5 -apple-system,system-ui,sans-serif}
main{width:100%;max-width:400px}
h1{font-size:28px;line-height:1.15;margin:0 0 12px}
p{margin:0 0 16px}
label{display:block;font-weight:600;margin:24px 0 8px}
input{width:100%;height:48px;padding:0 14px;font:inherit;border:1px solid light-dark(#888,#777);border-radius:12px;background:transparent;color:inherit}
button{width:100%;height:48px;margin:12px 0 24px;border:0;border-radius:24px;background:light-dark(#111,#f2f2f2);color:light-dark(#fff,#111);font:inherit;font-weight:600;cursor:pointer}
:focus-visible{outline:3px solid #dc143c;outline-offset:2px}
a{color:inherit}
.error{color:light-dark(#b00020,#ff8a96);font-weight:600}
small{display:block;font-size:14px;color:light-dark(#555,#aaa)}
</style>
</head>
<body><main>${body}</main></body>
</html>`;

export function signInPage(fields: Record<string, string>, host: string, error?: string): string {
  const hidden = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join('');
  const local = /^(localhost|127\.0\.0\.1)$/.test(host) ? `<p>This sends you back to an app on this computer. Go on only if you just started this in Claude Code.</p>` : '';
  return shell(
    'Connect Mera News',
    `<h1>Connect Mera News to Claude</h1>
<p>Paste your Mera News key. You then go back to <strong>${esc(host)}</strong>.</p>${local}
<form method="post" action="/authorize">${hidden}
<label for="key">Mera News key</label>
<input id="key" name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required maxlength="200"${error ? ' aria-invalid="true" aria-describedby="error"' : ''} autofocus>
${error ? `<p class="error" id="error" role="alert">${esc(error)}</p>` : ''}
<button>Connect</button>
</form>
<p>No key yet? <a href="https://mera.news/en/api-key" target="_blank" rel="noopener">Ask for one by email</a></p>
<small>Claude sends what you search for to Mera News and gets headlines back. <a href="https://mera.news/privacy" target="_blank" rel="noopener">Privacy policy</a></small>`,
  );
}

export const errorPage = (message: string) => shell('Mera News', `<h1>This link does not work</h1><p>${esc(message)}</p>`);
