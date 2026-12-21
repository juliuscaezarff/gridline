// Server-rendered admin pages. They contain no player or race data: the
// dashboard shell lists panel titles only, and each panel fetches its data
// with the session cookie after the page loads.
const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

const mark =
  '<svg class="mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="12" fill="#0c111b"/><path fill="#ff342a" d="M5 46 22 17h30q12 0 4 13l-4 6H41l5 10H33l-8-17h17l2-4H29L17 46z"/></svg>'

function page({ title, bodyClass, head = '', body }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="robots" content="noindex" />
    <meta name="color-scheme" content="light dark" />
    <title>${escape(title)}</title>
    <link rel="icon" href="/mark.svg" />
    <link rel="stylesheet" href="/admin/static/admin.css" />${head}
  </head>
  <body class="${bodyClass}">
${body}
  </body>
</html>
`
}

export function loginPage({ error } = {}) {
  return page({
    title: 'Sign in · Gridline admin',
    bodyClass: 'login',
    body: `    <main>
      <form class="sign-in" method="post" action="/admin/login">
        <p class="brand">${mark}<span>Gridline</span></p>
        <h1>Admin</h1>
        <p class="lead">Private player and race stats.</p>
        ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}
        <input type="hidden" name="username" value="admin" autocomplete="username" />
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
        <button class="command" type="submit"><span>Sign in</span></button>
      </form>
    </main>`,
  })
}

export function dashboardPage(panels, styled) {
  const head = panels
    .filter((p) => styled(p.id))
    .map((p) => `\n    <link rel="stylesheet" href="/admin/static/panels/${p.id}.css" />`)
    .join('')
  const sections = panels
    .map(
      (
        p,
      ) => `      <section class="panel" id="panel-${p.id}" data-panel="${p.id}" data-refresh="${p.refresh}" aria-labelledby="${p.id}-title">
        <header class="panel-head">
          <h2 id="${p.id}-title">${escape(p.title)}</h2>
          <p class="updated" data-updated></p>
        </header>
        <div class="panel-body" aria-busy="true"><p class="note">Loading…</p></div>
      </section>`,
    )
    .join('\n')
  return page({
    title: 'Gridline admin',
    bodyClass: 'dashboard',
    head,
    body: `    <header class="top">
      <a class="brand" href="/admin">${mark}<span>Gridline</span><em>Admin</em></a>
      <div class="actions">
        <button class="tool" type="button" data-refresh-all aria-label="Refresh all panels">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" /></svg>
        </button>
        <form method="post" action="/admin/logout"><button class="ghost" type="submit">Sign out</button></form>
      </div>
    </header>
    <main class="panels">
${sections}
    </main>
    <footer class="foot"><p data-zone>Days follow this device’s timezone.</p></footer>
    <script type="module" src="/admin/static/app.js"></script>`,
  })
}
