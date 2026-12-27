import { launch } from '../lib/browser.mjs';
import { startServer, client } from '../lib/server.mjs';
import { demoAccount, weekOf } from '../lib/demo.mjs';
const D='2026-11-18', time=new Date(D+'T12:00:00');
const s=await startServer(); const api=await demoAccount(client(s.url),{lang:'en',today:time}); const b=await launch(); const c=await b.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}); await c.addCookies([{name:'sc_session',value:api.cookie.split('=')[1],url:s.url}]); const p=await c.newPage(); let passed=0;
const check=(name,ok)=>{if(!ok)throw Error(name);passed++;console.log('PASS '+name);};
try {
 await p.clock.setFixedTime(time);
 const day=(await api.get('day:'+D)).value; day.tasks=[{id:'room-one',text:'Room task',done:false}]; await api.put('day:'+D,day);
 await p.goto(s.url+'/day/'+D);
 const calendarLauncher = p.locator('.calendar-view > button');
 await calendarLauncher.press('Enter');
 await p.locator('.calendar-menu').getByRole('button', { name: 'Week', exact: true }).press('Enter');
 await p.waitForURL('**/week/'+weekOf(D));
 await p.locator('.week-cal-grid').waitFor();
 check('keyboard navigation from a closing calendar menu keeps focus in the destination', await p.locator('#main').evaluate(el => el === document.activeElement));
 for (const [label,path] of [['Month','month/'+D.slice(0,7)],['Week','week/'+weekOf(D)],['Day','day/'+D],['Agenda','agenda/'+D]]) {await p.goto(s.url+'/day/'+D); await p.locator('.calendar-view > button').click(); await p.locator('.calendar-menu').getByRole('button',{name:label,exact:true}).click(); await p.waitForURL('**/'+path); check('switch '+label,true);}
 await p.locator('.calendar-view > button').click();await p.getByLabel('Jump to date').fill('2027-02-19');await p.waitForURL('**/agenda/2027-02-19'); check('jump in agenda',true);
 await p.goto(s.url+'/agenda/'+D);await p.getByText('Room task',{exact:true}).waitFor();check('agenda includes day tasks',true);
 // a task put on a day for one due later stands on its day; a repeating one taken onto the day is there once
 {const before=(await api.get('day:'+D)).value, inbox=(await api.get('inbox')).value??{items:[]}; await api.put('day:'+D,{...before,tasks:[...before.tasks,{id:'later',text:'Due on Friday',done:false,due:'2026-11-20'},{id:'copy',text:'Water plants',done:false,due:D,plannedRepeat:{id:'plants',due:D,doneCount:0}}]});
 await api.put('inbox',{...inbox,items:[...inbox.items,{id:'plants',text:'Water plants',done:false,due:D,repeat:{every:1,unit:'week'}}]}); await p.reload(); await p.getByText('Due on Friday',{exact:true}).waitFor(); await p.waitForTimeout(300);
 check('agenda shows a day task due later, and a repeating one once',await p.getByText('Water plants',{exact:true}).count()===1); await api.put('day:'+D,before); await api.put('inbox',inbox); await p.reload(); await p.getByText('Room task',{exact:true}).waitFor();}
 const shown=()=>p.locator('.agenda-days :is(h2, .agenda-run li)').count(); await p.locator('.agenda-run').first().waitFor(); const before=await shown();await p.getByRole('button',{name:'Show more',exact:true}).click();await p.waitForFunction(()=>document.querySelectorAll('.agenda-days :is(h2, .agenda-run li)').length>14); check('more days',before===14&&await shown()===28);
 await p.goto(s.url+'/focus');await p.getByRole('button',{name:'Focus room',exact:true}).click(); await p.locator('.room-task-tab').hover();await p.locator('.room-task-body').waitFor();check('hover opens tasks',true);
 await p.mouse.move(10,10);await p.locator('.room-task-body').waitFor({state:'hidden'});check('leave closes tasks',true);
 await p.locator('.room-task-tab').press('Enter'); await p.getByRole('button',{name:'Focus on Room task',exact:true}).click();await p.locator('.room-controls').getByRole('button',{name:'Start focus',exact:true}).click();await p.waitForTimeout(700);check('focus attaches task',(await api.get('day:'+D)).value.focus.active.task.id==='room-one');
 await p.locator('.room-task-tab').hover(); await p.locator('.room-task-row input').click(); await p.waitForTimeout(800);check('tick persists',(await api.get('day:'+D)).value.tasks[0].done);
 await p.getByLabel('Capture a task').fill('Second room task'); await p.getByRole('button',{name:'Add task',exact:true}).click();await p.waitForTimeout(800);check('add persists',(await api.get('day:'+D)).value.tasks.some(t=>t.text==='Second room task'));
 // Escape closes the innermost layer first: the open task drawer, then the room.
 await p.keyboard.press('Escape');await p.locator('.room-task-body').waitFor({state:'hidden'});check('Escape closes task drawer first',await p.locator('.focus-room').isVisible());
 await p.keyboard.press('Escape');await p.locator('.focus-room').waitFor({state:'hidden'});check('Escape leaves room',true);
 console.log(`${passed} passed, 0 failed`);
} finally {await b.close();s.stop();}
