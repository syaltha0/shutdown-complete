import test from 'node:test';
import assert from 'node:assert/strict';
import {taskIcs,parseTodo} from '../src/vtodo.mjs';
test('waiting fields round trip without changing due or status',()=>{const t={id:'waiting',text:'Wait',done:false,due:'2026-12-01',waiting:true,waitingNote:'Ali; reply\nsoon',review:'2026-11-18'};const ics=taskIcs(t),p=parseTodo(ics);for(const k of ['due','waiting','waitingNote','review'])assert.equal(p[k],t[k]);assert.ok(!ics.includes('STATUS:IN-PROCESS'));});
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const source='const uid = () => "test-step"; const React = { createElement() {} }; const createRoot = null, OverlayDialog = null, useState = null;\n'+readFileSync(new URL('../../client/src/lib/taskDeferral.tsx',import.meta.url),'utf8').replace(/^import .*$/gm,'');
const code=ts.transpileModule(source,{fileName:'taskDeferral.tsx',compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
const {deferred,postponed,decideMoves}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('deferral counts three moves and preserves task and block identity',async()=>{let t={id:'stable',text:'Task',done:false};for(let i=1;i<=3;i++){const r=await decideMoves([t],{});t=r.moving[0];assert.equal(t.deferCount,i);assert.equal(t.id,'stable');}assert.equal(postponed(t,'2026-11-01','2026-11-02'),true);assert.equal(postponed(t,'2026-11-02','2026-11-01'),false);assert.equal(deferred(t).deferCount,4);});
test('deferral count survives CalDAV',()=>assert.equal(parseTodo(taskIcs({id:'d',text:'Task',done:false,deferCount:3})).deferCount,3));
test('waiting edits preserve foreign calendar properties',()=>{const original={id:'foreign',text:'Task',done:false};const raw=taskIcs(original).replace('END:VTODO','X-OTHER-APP:opaque\r\nEND:VTODO');const changed=taskIcs({...original,davRaw:raw,davBase:original,waiting:true,waitingNote:'Reply',review:'2026-11-18'});assert.ok(changed.includes('X-OTHER-APP:opaque'));assert.equal(parseTodo(changed).waiting,true);});
test('a pinned task round-trips as X-PINNED', async () => {
  const ics = taskIcs({ id: 'p', text: 'Pinned', done: false, pinned: true });
  assert.ok(ics.includes('X-PINNED:TRUE'));
  assert.equal(parseTodo(ics).pinned, true);
  assert.equal(parseTodo(taskIcs({ id: 'q', text: 'Plain', done: false })).pinned, undefined);
  assert.equal(parseTodo(ics.replace('X-PINNED:TRUE', 'X-PINNED:FALSE')).pinned, false);
});
