// Explicit inbox choices must win over a capture default and the currently open list.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { launch } from '../lib/browser.mjs';
import { client, startServer } from '../lib/server.mjs';
import { demoAccount } from '../lib/demo.mjs';

const server = await startServer(), browser = await launch();
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice('--shots='.length);
try {
  if (shots) await mkdir(shots, { recursive: true });
  for (const lang of ['tr', 'en']) {
    const tr = lang === 'tr';
    const api = await demoAccount(client(server.url), { lang, history: 0 });
    const list = tr ? 'İş planı' : 'Editorial team';
    await api.put('inbox', { lists: [{ id: 'work', name: 'Work' }, { id: 'other', name: 'Other' }, { id: 'team', name: list }], items: [] });
    await api.put('settings', { ...(await api.get('settings')).value, defaultCaptureList: 'work' });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
    await ctx.addCookies([{ name: 'sc_session', value: api.cookie.split('=')[1], url: server.url }]);
    const p = await ctx.newPage();
    const inbox = tr ? '#"Gelen kutusu"' : '#Inbox';
    const save = async (input, title, list) => {
      const saved = p.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/inbox')
        && r.request().postDataJSON().value.items.some(t => t.text === title));
      await input.press('Enter');
      assert((await saved).ok());
      const item = (await api.get('inbox')).value.items.find(t => t.text === title);
      assert.equal(item.list, list, title + ' goes to the intended list');
    };
    await p.goto(server.url + '/tasks/all');
    const field = p.locator('#tk-new');
    const group = p.getByRole('listbox', { name: tr ? 'Listeler' : 'Lists', exact: true });
    const partial = tr ? '#iş' : '#edi';
    await field.fill('Keyboard ' + partial);
    assert.equal(await group.getByRole('option').count(), 1, 'the trailing list prefix offers a match');
    assert.match(await p.locator('#tk-add-help').innerText(), /Work/, 'unconfirmed partial names show the actual destination');
    await field.press('ArrowDown');
    assert.equal(await field.getAttribute('aria-activedescendant'), await group.getByRole('option').getAttribute('id'));
    await field.press('Enter');
    assert.equal(await field.inputValue(), 'Keyboard #"' + list + '" ');
    assert.equal(await group.count(), 0);
    await save(field, 'Keyboard', 'team');
    await field.fill('Selected inbox ' + inbox);
    await save(field, 'Selected inbox', undefined);
    await field.fill('Default list');
    await save(field, 'Default list', 'work');
    const open = () => p.locator('.tabbar').getByRole('button', { name: tr ? 'Görev ekle' : 'Add task', exact: true }).click();
    const quick = p.locator('dialog.quick-capture');
    const editor = quick.getByRole('textbox');
    await open();
    const prefix = tr ? 'Dosyaları düzenle ' : 'Review the files ';
    await editor.fill(prefix + '#');
    assert.equal(await group.getByRole('option').count(), 4);
    if (shots) await quick.screenshot({ path: shots + '/' + lang + '-lists.png' });
    await p.evaluate(axe.source);
    const issues = await quick.evaluate(async el => (await window.axe.run(el, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'],
    })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
    assert.deepEqual(issues, []);
    await editor.press('Escape');
    assert.equal(await group.count(), 0);
    assert(await quick.isVisible(), 'first Escape dismisses the list only');
    assert.equal(await editor.inputValue(), prefix + '#');
    await editor.fill(prefix + partial);
    assert.match(await quick.locator('.capture-preview').innerText(), /Work/);
    assert.match(await quick.locator('.capture-preview').innerText(), tr ? /Liste seçmezsen/ : /Without a selection/);
    if (shots) await quick.screenshot({ path: shots + '/' + lang + '-partial.png' });
    await group.getByRole('option', { name: list, exact: true }).tap();
    assert.equal(await editor.inputValue(), prefix + '#"' + list + '" ');
    assert(await editor.evaluate(el => el === document.activeElement), 'tap keeps the keyboard target');
    await save(editor, prefix.trim(), 'team');
    await open();
    await editor.fill('Phone ' + inbox);
    assert((await quick.locator('.capture-preview').innerText()).includes(tr ? '#Gelen kutusu' : '#Inbox'));
    await save(editor, 'Phone', undefined);
    await open();
    await editor.fill('Missing #Gone');
    assert.match(await quick.locator('.capture-preview').innerText(), /Work/);
    await save(editor, 'Missing', 'work');
    await p.setViewportSize({ width: 1280, height: 880 });
    await p.goto(server.url + '/tasks/other');
    await field.fill('From list ' + inbox);
    await save(field, 'From list', undefined);
    await field.fill('Local list');
    await save(field, 'Local list', 'other');
    for (const prefix of ['Task: ', tr ? 'görev ' : 'task ']) {
      const title = prefix.includes(':') ? 'Command' : 'Natural';
      await p.keyboard.press('Control+k');
      const command = p.locator('.command-palette input');
      await command.fill(prefix + title + ' ' + inbox);
      await save(command, title, undefined);
    }
    await p.keyboard.press('Control+k');
    const command = p.locator('.command-palette input');
    const raw = 'An idea tomorrow ~40m #Other';
    await command.fill('Capture: ' + raw);
    await save(command, raw, 'work');
    const undone = p.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/api/doc/inbox')
      && !r.request().postDataJSON().value.items.some(t => t.text === raw));
    await p.locator('.undo-note').getByRole('button', { name: tr ? 'Geri al' : 'Undo', exact: true }).click();
    assert((await undone).ok());
    assert(!(await api.get('inbox')).value.items.some(t => t.text === raw), 'undo removes the literal capture');
    console.log('PASS', lang, 'explicit inbox, capture defaults, missing list and active list in all entry points');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
