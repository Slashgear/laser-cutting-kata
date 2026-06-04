import { html, raw } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";

type NavLink = { href: string; label: string; icon: string };

const NAV_LINKS: NavLink[] = [
  { href: "/dashboard", label: "Dashboard", icon: "◈" },
  { href: "/player", label: "Player", icon: "◉" },
  { href: "/admin", label: "Admin", icon: "⊛" },
  { href: "/visualizer", label: "Visualizer", icon: "◌" },
  { href: "/docs", label: "API Docs", icon: "⊞" },
];

const NAV_CSS = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --nav-h: 48px;
    --accent: #f97316;
    --bg-nav: #0d0d0d;
    --border: #1e1e1e;
  }
  nav.top-nav {
    position: fixed; top: 0; left: 0; right: 0; z-index: 1000;
    height: var(--nav-h);
    background: var(--bg-nav);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    padding: 0 20px;
    gap: 8px;
  }
  nav.top-nav .brand {
    font-family: 'Courier New', monospace;
    font-size: 0.8rem;
    letter-spacing: 3px;
    text-transform: uppercase;
    color: #fff;
    margin-right: 16px;
    white-space: nowrap;
  }
  nav.top-nav .brand span { color: var(--accent); }
  nav.top-nav a.nav-link {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 6px;
    font-family: system-ui, sans-serif;
    font-size: 0.78rem;
    font-weight: 500;
    color: #888;
    text-decoration: none;
    transition: color 0.15s, background 0.15s;
  }
  nav.top-nav a.nav-link:hover { color: #fff; background: #1a1a1a; }
  nav.top-nav a.nav-link.active { color: #fff; background: #1e1e1e; border-bottom: 2px solid var(--accent); }
  nav.top-nav a.nav-link .icon { font-size: 0.9rem; }
  .page-content { position: fixed; top: var(--nav-h); left: 0; right: 0; bottom: 0; }

  /* Auth gate */
  #auth-gate {
    position: fixed; inset: 0; z-index: 9000;
    background: #0a0a0a;
    display: flex; align-items: center; justify-content: center;
  }
  #auth-gate.hidden { display: none; }
  .gate-box {
    background: #111; border: 1px solid #222; border-radius: 8px;
    padding: 32px 36px; width: 340px; font-family: 'Courier New', monospace;
  }
  .gate-box h1 {
    font-size: 0.7rem; letter-spacing: 3px; text-transform: uppercase;
    color: #555; margin-bottom: 24px;
  }
  .gate-box label { font-size: 0.65rem; color: #555; letter-spacing: 1px; text-transform: uppercase; display: block; margin-bottom: 6px; }
  .gate-box input {
    width: 100%; background: #0a0a0a; border: 1px solid #333; border-radius: 4px;
    color: #e0e0e0; font-family: monospace; font-size: 0.85rem;
    padding: 8px 12px; margin-bottom: 16px;
  }
  .gate-box input:focus { outline: none; border-color: #555; }
  .gate-box button {
    width: 100%; background: #1a1a1a; border: 1px solid #333; border-radius: 4px;
    color: #e0e0e0; cursor: pointer; font-family: 'Courier New', monospace;
    font-size: 0.78rem; padding: 9px; transition: background 0.15s;
  }
  .gate-box button:hover { background: #222; border-color: #555; }
  #gate-error { color: #ef4444; font-size: 0.7rem; margin-top: 10px; min-height: 18px; }
`;

const AUTH_GATE_HTML = `
  <div id="auth-gate">
    <div class="gate-box">
      <h1>&#9649; Admin Access</h1>
      <label>Admin Token</label>
      <input type="password" id="gate-input" placeholder="Enter admin token…" />
      <button onclick="gateLogin()">Unlock</button>
      <div id="gate-error"></div>
    </div>
  </div>
  <script>
    (async function() {
      const stored = localStorage.getItem('admin_token');
      if (stored && await checkToken(stored)) return unlock(stored);
    })();
    async function checkToken(tok) {
      try {
        const r = await fetch('/admin/config', { headers: { Authorization: 'Bearer ' + tok } });
        return r.ok;
      } catch { return false; }
    }
    function unlock(tok) {
      localStorage.setItem('admin_token', tok);
      const gate = document.getElementById('auth-gate');
      if (gate) gate.classList.add('hidden');
    }
    async function gateLogin() {
      const tok = document.getElementById('gate-input').value.trim();
      const err = document.getElementById('gate-error');
      if (!tok) { err.textContent = 'Enter a token'; return; }
      err.textContent = 'Checking…';
      if (await checkToken(tok)) { unlock(tok); err.textContent = ''; }
      else { err.textContent = 'Invalid token'; }
    }
    document.getElementById('gate-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') gateLogin();
    });
  </script>
`;

type LayoutProps = {
  title: string;
  currentPath: string;
  pageStyle?: string;
  headExtra?: string;
  requireAdminAuth?: boolean;
  navLinks?: NavLink[];
  children: HtmlEscapedString | Promise<HtmlEscapedString>;
};

export function Layout({
  title,
  currentPath,
  pageStyle,
  headExtra,
  requireAdminAuth,
  navLinks,
  children,
}: LayoutProps) {
  const links = navLinks ?? NAV_LINKS;
  return html`<!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} — Laser Cutting Kata</title>
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <style>
          ${raw(NAV_CSS)}${raw(pageStyle ?? "")}
        </style>
        ${raw(headExtra ?? "")}
      </head>
      <body>
        ${requireAdminAuth ? raw(AUTH_GATE_HTML) : raw("")}
        <nav class="top-nav">
          <div class="brand">&#9649; <span>Laser</span> Cutting</div>
          ${raw(
            links
              .map(
                ({ href, label, icon }) =>
                  `<a href="${href}" class="nav-link${currentPath === href ? " active" : ""}">
            <span class="icon">${icon}</span>${label}
          </a>`,
              )
              .join(""),
          )}
        </nav>
        <div class="page-content">${children}</div>
      </body>
    </html>`;
}
