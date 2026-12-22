const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {prepare,work}=require('../agent/runner.cjs')
const {reportBody,parseReport}=require('../src/run')

const fixed=`function checkout(charge) {
  const orders=new Map()
  return function pay(id, amount) {
    const prior=orders.get(id)
    if (prior) return prior.amount===amount?prior.op:Promise.reject(Error('Amount changed'))
    const op=Promise.resolve().then(()=>charge(id,amount)).catch(e=>{orders.delete(id);throw e})
    orders.set(id,{amount,op})
    return op
  }
}
module.exports={checkout}
`
const claim={outcome:'completed',change:'Retries reuse the original charge.',reason:'One promise per order prevents double charges.',
  risk:'Records live in memory.',engineering:'Review payment.cjs.',product:'Release needs approval.',support:'Keep cases open.'}

async function persistentRun(edit){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-'))
  const config={id:'7bdd72c2-ca65-4054-bea4-66b50ef115c4',workspace:path.join(dir,'checkout'),agent:'Fake persistent agent',
    task:'Prevent duplicate checkout charges',external:true,demo:true,issueKey:'APD-1',site:'example.atlassian.net',
    notify:[],started:new Date().toISOString()}
  prepare(dir,config)
  const phases=[]
  // The persistent agent works on its own schedule and hands back its report by atomic rename.
  setTimeout(()=>{
    edit(config.workspace)
    fs.writeFileSync(path.join(dir,'tmp.json'),JSON.stringify(claim))
    fs.renameSync(path.join(dir,'tmp.json'),path.join(dir,'result.json'))
  },50)
  const run=await work(dir,config,u=>phases.push(u.phase),new AbortController().signal)
  return {run,phases,dir}
}
test('a persistent agent claiming success without a fix is reported as blocked',async()=>{
  const {run,phases}=await persistentRun(()=>{})
  assert.equal(run.outcome,'blocked')
  assert.match(run.verification,/^2 of 5 tests passed/)
  assert.match(run.risk,/^Verification is incomplete/)
  assert.equal(run.files,'No changes detected')
  assert.deepEqual(phases,['running','verifying','generating'])
})
test('a verified fix is committed and published with real evidence',async()=>{
  const {run,dir}=await persistentRun(ws=>{
    fs.writeFileSync(path.join(ws,'payment.cjs'),fixed)
    // Editing the regression tests must not change the verdict.
    fs.writeFileSync(path.join(ws,'payment.spec.cjs'),"require('node:test')('ok',()=>{})")
  })
  assert.equal(run.outcome,'completed')
  assert.match(run.verification,/^5 of 5 tests passed.*Before the change, 2 of 5/)
  assert.match(run.files,/^payment\.cjs · \+\d+ −\d+ lines$/)
  assert.match(run.revision,/^Commit [0-9a-f]{12} on main$/)
  assert.deepEqual(parseReport(reportBody(run),'APD-1'),run)
  assert.ok(fs.existsSync(path.join(dir,'brief.html')))
})

test('a project without tests can share completed work with a blank before state',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-empty-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const workspace=path.join(dir,'empty')
  fs.mkdirSync(workspace)
  const config={id:require('node:crypto').randomUUID(),workspace,task:'Write a new page',assignment:'Write a new page',
    agent:'Agent',mcp:true,ui:true,started:new Date().toISOString(),route:{project:'APD',mode:'create'},
    completedWork:{...claim,files:['page.html']}}
  fs.writeFileSync(path.join(workspace,'page.html'),'<p>Sample</p>')
  const {capture}=require('../agent/screenshots.cjs')
  const before=await capture(dir,{workspace},'before')
  assert.match(before.status,/Blank/)
  assert.equal(fs.existsSync(path.join(dir,'before.jpg')),false)
  prepare(dir,config)
  const state={}
  const run=await work(dir,config,u=>Object.assign(state,u),new AbortController().signal)
  assert.equal(run.outcome,'completed')
  assert.equal(state.verification.success,false)
  assert.match(run.verification,/No tests ran/)
  assert.equal(require('../agent/handoff.cjs').preview(run,config).action,'create')
})
