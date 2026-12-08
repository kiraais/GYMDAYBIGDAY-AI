import { randomUUID } from 'node:crypto';
import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';

const reloadScript = `
  let revision;
  async function checkForChanges() {
    try {
      const response = await fetch('/__dev/revision', { cache: 'no-store' });
      if (!response.ok) return;
      const current = await response.text();
      if (revision && revision !== current) window.location.reload();
      revision = current;
    } catch {
      // The backend can be temporarily unavailable while Node restarts it.
    } finally {
      setTimeout(checkForChanges, 1000);
    }
  }
  checkForChanges();
`;

export function setupLiveReload(app, publicDirectory) {
  let revision = randomUUID();
  watch(publicDirectory, { recursive: true, persistent: false }, () => {
    revision = randomUUID();
  });

  app.get(['/','/index.html'], async (req, res) => {
    const html = await readFile(new URL('index.html', publicDirectory), 'utf8');
    res.set('Cache-Control', 'no-store').type('html')
      .send(html.replace('</head>', '  <script src="/__dev/reload.js" defer></script>\n</head>'));
  });
  app.get('/__dev/reload.js', (req, res) => {
    res.set('Cache-Control', 'no-store').type('text/javascript').send(reloadScript);
  });
  app.get('/__dev/revision', (req, res) => {
    res.set('Cache-Control', 'no-store').type('text').send(revision);
  });
}
