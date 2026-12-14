// node --experimental-strip-types scripts/test-utility-accruals.mjs
// Checks lib/utilityAccruals.ts on a made-up report laid out the way QuickBooks exports a
// Profit & Loss by class with a previous month beside it.
import assert from 'node:assert/strict'
const {parseUtilitySheet,suggestAccruals,monthOf}=await import('../src/lib/utilityAccruals.ts')
const A=['70085 · Phone','70086 · Internet','70087 · Pumping','70088 · Electric','70089 · Garbage & Recycling','70090 · Gas','70091 · Water/Storm/Sewer']
const L={'01 - First St':[[100,0,400,1000.5,90,50,300],[100,0,300,900.25,90,50,310]],'02 - Second St':[[90,140,200,800,120,45,250],[90,140,200,700,120,60,240]],'03 - Third St':[[90,210,-200,500.1,80,60,110],[90,210,200,-75.5,80,90,550]]}
const sheet=(L,[m,p],{str=false,bad=false}={})=>{const pad=['','','','',''];const c=Object.keys(L);const v=n=>str?(n<0?`-${Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2})}`:n.toLocaleString('en-US',{minimumFractionDigits:2})):n
const rows=[[...pad,...c.flatMap(x=>[x,'']),'TOTAL',''],[...pad,...c.flatMap(()=>[m,p]),m,p],['','','','Ordinary Income/Expense'],['','','','','70083 · Uniform',...c.flatMap(()=>[v(-570),v(-68)]),0,0],['','','','70084 · Utilities']]
A.forEach((a,i)=>rows.push(['','','','',a,...c.flatMap(x=>[v(L[x][0][i]),v(L[x][1][i])]),v(c.reduce((s,x)=>s+L[x][0][i],0)),v(c.reduce((s,x)=>s+L[x][1][i],0))]))
const t=(x,k)=>Math.round(L[x][k].reduce((a,b)=>a+b,0)*100)/100;rows.push(['','','','Total 70084 · Utilities',...[],'',...c.flatMap((x,i)=>[v(t(x,0)+(bad&&i===1?5:0)),v(t(x,1))]),0,0]);rows.push(['','','Total Expense','','',...c.flatMap(()=>[v(1),v(1)])]);return rows}
assert.equal(monthOf('Nov 26'),'2026-11');assert.equal(monthOf('November 2026'),'2026-11');assert.equal(monthOf('$ Change'),null);assert.equal(monthOf('01 - First St'),null)
for(const str of [false,true]){const r=parseUtilitySheet(sheet(L,['Nov 26','Oct 26'],{str}));assert.equal(r.month,'2026-11');assert.deepEqual(r.months,['2026-11','2026-10']);assert.deepEqual(r.locations,Object.keys(L));assert.equal(r.lines.length,42);assert.deepEqual(r.mismatches,[])
const tot=(l,m)=>Math.round(r.lines.filter(x=>x.location===l&&x.month===m).reduce((a,x)=>a+x.amount,0)*100)/100
assert.deepEqual([tot('01 - First St','2026-11'),tot('01 - First St','2026-10'),tot('02 - Second St','2026-11'),tot('02 - Second St','2026-10'),tot('03 - Third St','2026-11')],[1940.5,1750.25,1645,1550,850.1])
const s=suggestAccruals(r,[r]);const f=s.rows.flatMap(x=>x.cells.filter(c=>c.flagged).map(c=>[x.location.slice(0,2),c.gl,c.booked,c.usual,c.accrue]));assert.deepEqual(f,[['03','70087',-200,200,400]])}
assert.deepEqual(parseUtilitySheet(sheet(L,['Nov 26','Oct 26'],{bad:true})).mismatches,['02 - Second St'])
assert.equal(parseUtilitySheet([['QuickBooks Desktop Export Tips'],['Many preferences']]),null);assert.equal(parseUtilitySheet([]),null)
// Headings that don't line up with the columns are refused rather than misread
assert.throws(()=>parseUtilitySheet([['','01 - First St','','',''],['','Nov 26','Oct 26','Nov 26','Oct 26'],['70085 · Phone',1,2,3,4]]))
// Older reports add history; the newest report that has a month wins for it.
const one=(cur,prev)=>({'03 - Third St':[[0,0,cur,0,0,0,0],[0,0,prev,0,0,0,0]]})
const nov=parseUtilitySheet(sheet(one(0,-100),['Nov 26','Oct 26'])),sep=parseUtilitySheet(sheet(one(4000,2000),['Sep 26','Aug 26'])),octEarly=parseUtilitySheet(sheet(one(999,999),['Oct 26','Sep 26']))
const p=suggestAccruals(nov,[nov,sep,octEarly]);assert.deepEqual(p.months,['2026-10','2026-09','2026-08']);const c=p.rows[0].cells[2];assert.deepEqual([c.before.map(b=>b.amount),c.usual,c.accrue],[[-100,4000,2000],2000,2000])
// Nothing to go on: flagged, but no made-up number. Never any bill: not flagged.
const q=suggestAccruals(nov,[nov]).rows[0].cells;assert.deepEqual([q[2].flagged,q[2].accrue,q[0].flagged],[true,null,false])
// A wash that wasn't on last month's report
const neu=suggestAccruals(nov,[parseUtilitySheet(sheet({'01 - First St':L['01 - First St']},['Sep 26','Aug 26']))]);assert.equal(neu.rows[0].cells[2].before.length,1)
console.log('all checks passed')
