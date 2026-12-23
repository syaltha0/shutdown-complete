import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { securityHeaders } from '../src/hardening.mjs';

test('security headers keep the referrer policy selected by a route', async () => {
  const app = new Hono();
  app.use('*', securityHeaders());
  app.get('/confirmation', (c) => c.html('Confirm', 200, { 'Referrer-Policy': 'no-referrer' }));
  app.get('/home', (c) => c.html('Home'));

  const confirmation = await app.request('/confirmation');
  assert.equal(confirmation.headers.get('Referrer-Policy'), 'no-referrer');
  assert.ok(confirmation.headers.has('Content-Security-Policy'));
  assert.equal((await app.request('/home')).headers.get('Referrer-Policy'), 'same-origin');
});

test('link entry pages and publication responses are private even on errors', async () => {
  const app = new Hono();
  app.use('*', securityHeaders());
  app.get('/ics/:name', (c) => c.notFound());
  app.get('*', (c) => c.html('Planner'));

  for (const path of ['/register', '/reset', '/verify', '/ics/missing.ics']) {
    const response = await app.request(path);
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer', path);
    assert.equal(response.headers.get('Cache-Control'), 'no-store', path);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff', path);
  }
});
