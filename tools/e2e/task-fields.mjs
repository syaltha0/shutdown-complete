// Privacy (CLASS), location (LOCATION) and link (URL) in the task editor and row meta line.
import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const s = await startServer(), api = await demoAccount(client(s.url), { lang: 'en' }), b = await launch();
const c = await b.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' });
await c.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: s.url }]);
const p = await c.newPage();
const check = (ok, label) => { if (!ok) throw Error('FAIL ' + label); console.log('PASS ' + label); };
const settle = () => p.waitForTimeout(1200);

try {
  const inbox = (await api.get('inbox')).value;
  await api.put('inbox', { ...inbox, items: [
    { id: 'f1', text: 'Field task', done: false, created: '2026-01-01T00:00:00Z' },
  ] });
  await p.goto(`${s.url}/tasks`);
  await p.getByText('Field task').first().waitFor();

  // Open editor and expand Advanced
  await p.locator('.tk-row').first().locator('.tk-open').click();
  await p.locator('.tk-advanced summary').click();

  // Privacy: default Public, switch to Private
  const privGroup = p.getByRole('group', { name: 'Privacy' });
  await privGroup.waitFor();
  check(await privGroup.getByRole('button', { name: 'Public' }).getAttribute('aria-pressed') === 'true', 'default privacy is Public');
  await privGroup.getByRole('button', { name: 'Private' }).click();

  // Location and valid URL
  const locInput = p.getByLabel('Location', { exact: true });
  await locInput.fill('Room 4, East');
  const urlInput = p.locator('#tk-url');
  await urlInput.fill('https://example.com/spec');
  await settle();

  // Clickable link in editor with safe attributes
  const anchor = p.locator('a.tk-url-open');
  check(await anchor.count() === 1, 'valid https URL renders a clickable link');
  check(await anchor.getAttribute('href') === 'https://example.com/spec', 'link href matches');
  check(await anchor.getAttribute('target') === '_blank', 'link opens in new tab');
  check(await anchor.getAttribute('rel') === 'noopener noreferrer', 'link has noopener noreferrer');

  // Row meta line shows neutral icons for location and link, nothing special for privacy
  const row = p.locator('.tk-row').first();
  check(await row.locator('.tk-has[aria-label="Location"]').count() === 1, 'row shows location icon');
  check(await row.locator('.tk-has[aria-label="Link"]').count() === 1, 'row shows link icon');

  // Persisted in inbox doc
  const saved = (await api.get('inbox')).value.items.find((t) => t.id === 'f1');
  check(saved.privacy === 'PRIVATE', 'privacy saved');
  check(saved.location === 'Room 4, East', 'location saved');
  check(saved.url === 'https://example.com/spec', 'url saved');

  // Unsafe URL is never rendered as a link
  await urlInput.fill('javascript:alert(1)');
  await settle();
  check(await p.locator('a.tk-url-open').count() === 0, 'javascript: URL is never rendered as a link');
  check(await row.locator('.tk-has[aria-label="Link"]').count() === 0, 'javascript: URL shows no link icon');
} finally { await b.close(); s.stop(); }
