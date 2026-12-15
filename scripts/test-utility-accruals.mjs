// node --experimental-strip-types scripts/test-utility-accruals.mjs
// Checks lib/utilityAccruals.ts on a made-up report laid out the way QuickBooks exports a
// Profit & Loss by class with a previous month beside it.
import assert from 'node:assert/strict'
const {parseUtilitySheet,suggestAccruals,monthOf,fpaMonths,compareToFpa,billedMonths,testEstimate}=await import('../src/lib/utilityAccruals.ts')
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
// ---- Against the FP&A model's closed months (made-up lines)
const ym=i=>`20${25+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`
// Oct 2025 to Oct 2026; pumping billed every third month; site 02 opened in Aug 2026
const F=[];for(let i=9;i<=21;i++){const month=`${ym(i)}-01`;F.push({month,qb_class:'01 - First St',gl:'70085',amount:100},{month,qb_class:'01 - First St',gl:'70088',amount:1000+i});if(i%3===0)F.push({month,qb_class:'01 - First St',gl:'70087',amount:900});if(i>=19)F.push({month,qb_class:'02 - Second St',gl:'70085',amount:50});F.push({month,qb_class:'Corporate',gl:'70085',amount:7},{month,qb_class:'01 - First St',gl:'70080',amount:5})}
const model=fpaMonths(F);assert.equal(model.length,13);assert.equal(model[0].month,'2026-10');assert.deepEqual(model[0].locations,['01 - First St','02 - Second St']);assert.deepEqual(model.at(-1).locations,['01 - First St'])
assert(model.every(m=>m.lines.every(l=>l.gl!=='70080')))
// The model fills the months no report covers, and a report wins where both have one
const two=(l,m,p)=>parseUtilitySheet(sheet(l,[m,p]));const nv=two({'01 - First St':[[0,0,0,0,0,0,0],[110,0,0,1021,0,0,0]]},'Nov 26','Oct 26')
const filled=suggestAccruals(nv,[nv,...model]);assert.deepEqual(filled.months,['2026-10','2026-09','2026-08']);assert.deepEqual(filled.rows[0].cells[0].before.map(b=>b.amount),[110,100,100]);assert.equal(filled.rows[0].cells[0].accrue,100);assert.equal(filled.rows[0].cells[3].accrue,1020)
const d=compareToFpa(nv,model);assert.deepEqual(d.months,['2026-10']);assert.equal(d.checked,14)
assert.deepEqual(d.differences.map(x=>[x.location.slice(0,2),x.gl,x.report,x.fpa]),[['01','70085',110,100],['01','70087',0,900],['02','70085',0,50]].filter(x=>!(x[1]==='70087'&&21%3)))
assert.equal(billedMonths(model,'2026-11','01 - First St','70087'),4);assert.equal(billedMonths(model,'2026-11','02 - Second St','70085'),null);assert.equal(billedMonths(model,'2026-10','01 - First St','70085'),12)
const t12=testEstimate(model);assert.equal(t12.months.length,10);const ph=t12.byUtility[0];assert.deepEqual([ph.actual,ph.estimate,ph.miss],[1000,1000,0]);const el=t12.byUtility[3];assert.equal(el.miss,20)
// A negative after a month that ran high is that month being corrected
const neg=(now,a,b,c)=>{const x=two(one(now,a),'Nov 26','Oct 26');return suggestAccruals(x,[x,two(one(b,c),'Sep 26','Aug 26')]).rows[0].cells[2]}
assert.deepEqual([neg(-200,200,200,200).accrue,neg(-200,200,200,200).over],[400,0]);assert.deepEqual([neg(-300,1000,200,200).accrue,neg(-300,1000,200,200).over],[0,800]);assert.equal(neg(-300,250,200,200).accrue,450);assert.equal(neg(0,1000,200,200).accrue,200)
assert(Object.is(suggestAccruals(fpaMonths([{month:'2026-10-01',qb_class:'01 - First St',gl:'70090',amount:-0.001}])[0],[]).rows[0].cells[5].booked,-0)===false)
// Low: far under the usual and last year, by enough to matter, and kept out of the accrual
const lo=(now,hist,ly)=>{const rs=[];hist.forEach((a,i)=>rs.push({month:`2026-${String(9-i).padStart(2,'0')}-01`,qb_class:'01 - First St',gl:'70088',amount:a}));if(ly!=null)rs.push({month:'2025-10-01',qb_class:'01 - First St',gl:'70088',amount:ly});rs.push({month:'2026-10-01',qb_class:'01 - First St',gl:'70088',amount:now});const m=fpaMonths(rs);return suggestAccruals(m[0],m).rows[0].cells[3]}
const L1=lo(400,[1000,1000,1000]);assert.deepEqual([L1.low,L1.short,L1.flagged,L1.accrue],[true,600,false,null])
assert.equal(lo(700,[1000,1000,1000]).low,false);assert.equal(lo(20,[100,100,100]).low,false) // close enough; too small to matter
assert.equal(lo(400,[1000,1000,1000],450).low,false);assert.equal(lo(400,[1000,1000,1000],950).low,true) // seasonal; not
assert.equal(lo(400,[1600,1000,1000]).low,false);assert.deepEqual([lo(400,[1200,1000,1000]).short,lo(400,[1200,1000,1000]).over],[400,200]) // last month ran over
assert.equal(lo(0,[1000,1000,1000]).low,false)
// Closed wash: no pumping is due, so a negative accrues nothing and a zero isn't missing. Other utilities still count.
const shutFrom=m=>(l,x)=>x>=m;const cl=(now,a,f)=>{const x=two(one(now,a),'Nov 26','Oct 26');return suggestAccruals(x,[x,two(one(200,200),'Sep 26','Aug 26')],f).rows[0].cells[2]}
assert.deepEqual([cl(-200,200,shutFrom('2026-07')).flagged,cl(-200,200,shutFrom('2026-07')).accrue],[true,0]);assert.equal(cl(0,200,shutFrom('2026-07')).flagged,false);assert.equal(cl(-200,200,()=>false).accrue,400)
// Reopened: the shut months aren't a usual month
assert.equal(cl(0,200,(l,m)=>m<'2026-11').accrue,null)
// The journal entry: a debit and a credit for each accrual, totals two rows down, in a file Excel's reader opens
const X=(await import('xlsx')).default;const {journalFile,gridFile}=await import('../src/lib/utilityExports.ts')
const jb=X.read(journalFile('2026-11',[{gl:'70088',location:1,amount:1200.1},{gl:'70089',location:1,amount:300.2},{gl:'70091',location:'A & B',amount:50}],X.CFB),{cellFormula:true,cellNF:true}),js=jb.Sheets.JE
const at=(...c)=>c.map(k=>js[k]?.v);assert.deepEqual(at('A1','A2','A3','D3'),['MightyWash Operations','Month End Utilities Review/Accrual','As of the month end',46356])
assert.deepEqual(at('A9','B9','C9','D9','E9'),['GL Account','Account Name','Location','Debit','Credit'])
assert.deepEqual(at('A10','B10','C10','D10','E10'),[70088,'Electric',1,1200.1,undefined]);assert.deepEqual(at('A11','B11','C11','D11','E11'),[undefined,'Utilities Payable',1,undefined,1200.1])
assert.deepEqual(at('A14','B14','C14'),[70091,'Water','A & B']);assert.deepEqual([at('D18','E18'),js.D18.f,js.E18.f],[[1550.3,1550.3],'SUM(D10:D15)','SUM(E10:E15)'])
assert.equal(X.read(journalFile('2028-02',[{gl:'70085',location:1,amount:1}],X.CFB)).Sheets.JE.D3.v,X.read(journalFile('2028-03',[{gl:'70085',location:1,amount:1}],X.CFB)).Sheets.JE.D3.v-31) // Feb 29, 2028
// The grid: each month beside the one before, with totals Excel works out; a wash with no month before is blank there
const gs=X.read(gridFile({month:'Nov 2026',prior:'Oct 2026'},['Phone','Electric'],[{location:'01 - First & Main',cells:[{booked:10.1,prior:9,flagged:false,low:false},{booked:-5,prior:20.5,flagged:true,low:false}]},{location:'02 - New',cells:[{booked:1,prior:null,flagged:false,low:false},{booked:2,prior:null,flagged:false,low:false}]}],X.CFB),{cellFormula:true}).Sheets['Utilities by location']
const g=(...c)=>c.map(k=>gs[k]?.v);assert.deepEqual(g('B4','D4','F4'),['Phone','Electric','Total']);assert.deepEqual(g('A5','B5','C5','F5','G5'),['Location','Nov 2026','Oct 2026','Nov 2026','Oct 2026'])
assert.deepEqual(g('A6','B6','C6','D6','E6','F6','G6'),['01 - First & Main',10.1,9,-5,20.5,5.1,29.5]);assert.deepEqual([gs.F6.f,gs.G6.f],['B6+D6','C6+E6']);assert.deepEqual(g('B7','C7','F7','G7'),[1,undefined,3,undefined])
assert.deepEqual(gs['!merges'].map(X.utils.encode_range),['B4:C4','D4:E4','F4:G4'])
// The month before comes through even where it isn't used for the estimate: a wash that just reopened
const ro=two(one(0,200),'Nov 26','Oct 26');const rc=suggestAccruals(ro,[ro],(l,m)=>m<'2026-11').rows[0].cells[2];assert.deepEqual([rc.prior,rc.before],[200,[]]);assert.equal(suggestAccruals(model.at(-1),model).rows[0].cells[0].prior,null)
// Two QuickBooks names for one wash are one line, under the name with the bills, and counted once
const tw=parseUtilitySheet(sheet({'08 - Annex':[[0,0,0,0,0,0,0],[0,0,0,0,0,0,0]],'08 - Main St':[[90,0,0,0,50,0,0],[90,0,0,700,50,0,0]],'09 - Ninth St':L['01 - First St']},['Nov 26','Oct 26']))
const tr=suggestAccruals(tw,[tw]).rows;assert.deepEqual(tr.map(r=>[r.location,r.booked,r.accrue]),[['08 - Main St',140,700],['09 - Ninth St',1940.5,0]])
assert.equal(compareToFpa(tw,[{...tw,month:'2026-10',months:['2026-10'],lines:tw.lines.filter(l=>l.month==='2026-10')}]).checked,14)
// To accrue: the page's table, FP&A months marked, blanks kept blank, notes last, a total Excel works out that skips "No estimate"
const {accrualsFile}=await import('../src/lib/utilityExports.ts')
const ab=accrualsFile({month:'Nov 2026',before:[{name:'Oct 2026',fpa:false},{name:'Sep 2026',fpa:true}]},[
  {location:'01 - First & Main',utility:'Pumping',booked:-100,before:[100,200],usual:150,accrue:250.5,notes:['Closed since Jul 2026','No pumping while closed']},
  {location:'02 - New',utility:'Water',booked:0,before:[80,null],usual:null,accrue:null,notes:[]},
  {location:'03 - Third',utility:'Gas',booked:0,before:[40,40],usual:40,accrue:40,notes:[]}],X.CFB)
const as=X.read(ab,{cellFormula:true}).Sheets['To accrue'],a=(...c)=>c.map(k=>as[k]?.v)
assert.deepEqual(a('A1','A3'),['Utilities to accrue, Nov 2026','Months marked (FP&A) come from the FP&A model, where no emailed report covers them.'])
assert.deepEqual(a('A5','B5','C5','D5','E5','F5','G5','H5'),['Location','Utility','Nov 2026','Oct 2026','Sep 2026 (FP&A)','Usual month','Accrue','Notes'])
assert.deepEqual(a('A6','B6','C6','D6','E6','F6','G6','H6'),['01 - First & Main','Pumping',-100,100,200,150,250.5,'Closed since Jul 2026; No pumping while closed'])
assert.deepEqual(a('C7','D7','E7','F7','G7','H7'),[0,80,undefined,undefined,'No estimate',undefined])
assert.deepEqual([a('A9','G9'),as.G9.f],[['Total',290.5],'SUM(G6:G8)'])
assert.equal(X.read(accrualsFile({month:'Nov 2026',before:[{name:'Oct 2026',fpa:false}]},[],X.CFB)).Sheets['To accrue'].A3,undefined)
// Both on one sheet: To accrue as in its own file, the grid two rows under its total, with its formulas and merges moved down
const {combinedFile}=await import('../src/lib/utilityExports.ts')
const gridArgs={names:{month:'Nov 2026',prior:'Oct 2026'},utilities:['Phone','Electric'],grid:[{location:'01 - First & Main',cells:[{booked:10.1,prior:9,flagged:false,low:false},{booked:-5,prior:20.5,flagged:true,low:false}]}]}
const accrualArgs={names:{month:'Nov 2026',before:[{name:'Oct 2026',fpa:false},{name:'Sep 2026',fpa:true}]},lines:[
  {location:'01 - First & Main',utility:'Pumping',booked:-100,before:[100,200],usual:150,accrue:250.5,notes:['A long note that runs on']},
  {location:'02 - New',utility:'Water',booked:0,before:[80,null],usual:null,accrue:null,notes:[]}]}
const cbk=X.read(combinedFile(accrualArgs,gridArgs,X.CFB),{cellFormula:true,cellStyles:true});assert.deepEqual(cbk.SheetNames,['Utility accruals'])
const cs=cbk.Sheets['Utility accruals'],cv=(...k)=>k.map(x=>cs[x]?.v)
assert.deepEqual(cv('A1','A5','G5','A6','G6','H6','A8','G8'),['Utilities to accrue, Nov 2026','Location','Accrue','01 - First & Main',250.5,'A long note that runs on','Total',250.5]);assert.equal(cs.G8.f,'SUM(G6:G7)')
assert.deepEqual(cv('A11','B14','D14','F14','A15','B15','C15','A16','B16','F16','G16'),['Utilities by location, Nov 2026 and Oct 2026','Phone','Electric','Total','Location','Nov 2026','Oct 2026','01 - First & Main',10.1,5.1,29.5]);assert.deepEqual([cs.F16.f,cs.G16.f],['B16+D16','C16+E16'])
assert.deepEqual(cs['!merges'].map(X.utils.encode_range),['B14:C14','D14:E14','F14:G14'])
// Utility (B) keeps its own width, the wider; Notes (H) keeps 45 while the grid stops short of it,
// and takes the grid's width once the grid reaches it (the page's grid always does)
assert.deepEqual([cs['!cols'][1].width,cs['!cols'][7].width,cs['!cols'].length],[22,45,8])
const wide=X.read(combinedFile(accrualArgs,{...gridArgs,utilities:['Phone','Electric','Gas','Water'],grid:[]},X.CFB),{cellStyles:true}).Sheets['Utility accruals']['!cols'];assert.deepEqual([wide[7].width,wide.length],[12,11])
// Nothing to accrue: a line saying so, and the grid right after it
const ce=X.read(combinedFile({...accrualArgs,lines:[]},gridArgs,X.CFB)).Sheets['Utility accruals'];assert.match(ce.A2.v,/^Nothing to accrue/);assert.deepEqual([ce.A5?.v,ce.A9?.v],['Utilities by location, Nov 2026 and Oct 2026','Location'])
console.log('all checks passed')
