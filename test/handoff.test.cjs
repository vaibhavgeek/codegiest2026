const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {routeTask,teamRoutes,resolveRoute,ensureIssue,projectBinding,notifyTeams,preview,resumable}=require('../agent/handoff.cjs')
const {trace,eventStream}=require('../agent/evidence.cjs')
const {deliver}=require('../agent/cli.cjs')
const {save}=require('../agent/runner.cjs')
const {validEvidence,parseReport}=require('../src/run')
const {liveAnswer}=require('../web/live')
const {jiraClient}=require('../agent/jira.cjs')
const {randomUUID}=require('node:crypto')
const routes=teamRoutes('{"Engineering":["user1"],"Support":["user2","user2"]}')
const task='Fix duplicate checkout charges'
const basic=()=>({id:randomUUID(),agent:'Test runner',task,started:new Date().toISOString(),finished:new Date().toISOString(),
  issueKey:null,files:'payment.cjs',revision:'working tree',verification:'5 of 5 tests passed.',...require('../agent/replay/report.json')})
const project=async path=>{
  if(path==='project/APD')return {key:'APD',id:'1',issueTypes:[{id:'2',name:'Task'}]}
  if(path==='myself')return {accountId:'owner'}
  throw Error('Unexpected request '+path)
}
test('One named issue or URL wins, conflicts and other sites stop delivery',()=>{
  assert.equal(routeTask('Fix APD-13 on mobile').issueKey,'APD-13')
  assert.equal(routeTask('https://demo.atlassian.net/browse/apd-3').issueKey,'APD-3')
  assert.equal(routeTask('Support UTF-8').mode,'create')
  assert.throws(()=>routeTask('Fix APD-1, APD-2'),/Multiple/)
  assert.throws(()=>routeTask('APD-1','APD-5'),/Multiple/)
  assert.throws(()=>routeTask('https://other.atlassian.net/browse/APD-3',null,'APD','demo.atlassian.net'),/another site/)
  assert.throws(()=>teamRoutes('{"Support":["a@b.com"]}'))
})
test('Exact matching checks all pages and fails closed on ambiguous summaries or API errors',async()=>{
  const match={key:'APD-6',fields:{summary:task.toUpperCase()}}
  const route=routeTask(task)
  const found=await resolveRoute(async(_,body)=>body.nextPageToken?{issues:[match]}:{issues:[],nextPageToken:'more'},route,task)
  assert.equal(found.issueKey,'APD-6')
  assert.equal((await resolveRoute(async()=>({issues:[]}),route,task)).mode,'create')
  await assert.rejects(resolveRoute(async()=>({issues:[match,match]}),route,task),/Ambiguous/)
  await assert.rejects(resolveRoute(async()=>{throw Error('403')},route,task),/403/)
})
test('unfinished, cancelled and crashed runs stay local, previously held reports can resume',()=>{
  const config={route:routeTask(task)}
  for(const outcome of ['completed','blocked','failed']){
    const run={...basic(),outcome}
    assert.equal(preview(run,config).action,'create')
    assert.equal(resumable({phase:'ready',handoffAction:'hold',outcome}),true)
    assert.equal(resumable({phase:'verifying',outcome}),false)
  }
  for(const state of [{outcome:'cancelled'},{outcome:'failed',problem:'Agent crashed'}]){
    assert.equal(preview({...basic(),...state},config).action,'hold')
    assert.equal(resumable({...state,phase:'delivery pending'}),false)
  }
})
for(const create of [false,true])test('Unverified work '+(create?'creates one Jira issue':'uses the named issue')+' and queues team actions after evidence',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'am-handoff-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const run=basic()
  run.verification=create?'No tests ran. Work is unverified.':'1 of 2 tests passed.'
  if(!create)run.outcome='blocked'
  if(!create)run.issueKey='APD-4'
  const config={id:run.id,workspace:dir,route:routeTask(task,run.issueKey),issueKey:run.issueKey,
    notify:[],routes,site:'demo.atlassian.net',...(create?{projectBinding:await projectBinding(project,'APD')}:{})}
  const state={id:run.id,outcome:run.outcome,verification:{success:false}}
  const progress=data=>{Object.assign(state,data);save(path.join(dir,'state.json'),state)}
  progress({})
  save(path.join(dir,'run.json'),run)
  const steps=[]
  eventStream(steps)(JSON.stringify({type:'item.completed',item:{type:'command_execution',command:'echo SENSITIVE',exit_code:0}})+'\n')
  const evidence=trace(config,{revision:'b123'},null,{summary:run.verification},run,steps)
  assert.doesNotMatch(JSON.stringify(evidence),/SENSITIVE/)
  save(path.join(dir,'evidence.json'),evidence)
  let created=0,posted=0,property
  const messages=[],comments=[]
  const jira=async(url,body,method)=>{
    if(url==='issue'){
      created++
      assert.equal(body.fields.summary,task)
      assert.ok(JSON.stringify(body.fields.description).includes(run.verification))
      return {key:'APD-4'}
    }
    if(url.startsWith('issue/APD-4?'))return {id:'7',key:'APD-4',fields:{}}
    if(url.startsWith('issue/APD-4/comment?'))return {comments,total:comments.length}
    if(url==='issue/APD-4/comment'){
      posted++
      comments.push({...body,author:{accountId:'owner'},id:'9'})
      return {id:'9'}
    }
    if(url==='comment/9/properties/amagent-evidence'){
      assert.equal(method,'PUT')
      property=body
      return
    }
    if(url==='issue/APD-4/notify'){
      assert.ok(property)
      messages.push(body)
      return
    }
    return project(url)
  }
  await assert.rejects(deliver(dir,{...config,replay:true},null,progress,null,jira),/finished work report/)
  assert.equal(created+posted,0)
  await deliver(dir,config,null,progress,null,jira)
  await deliver(dir,config,null,progress,null,jira)
  assert.equal(created,Number(create))
  assert.equal(posted,1)
  assert.equal(parseReport(comments[0].body,'APD-4').verification,run.verification)
  assert.equal(parseReport(comments[0].body,'APD-4').outcome,run.outcome)
  assert.ok(messages.every(m=>m.textBody.includes(run.verification)))
  assert.equal(messages.length,2)
  assert.equal(messages[1].to.users.length,1)
  assert.ok(messages[1].textBody.includes(run.support))
  assert.deepEqual(state.teamDelivery,{Engineering:'queued',Support:'queued'})
  const stored=parseReport(comments[0].body,'APD-4')
  assert.ok(validEvidence(property,stored))
  assert.equal(validEvidence(property,{...stored,id:randomUUID()}),false)
  const data={run:{...stored,evidence:property,ref:1}}
  assert.match(liveAnswer('Show execution trace',data).text,/Workspace command · exit 0/)
  assert.match(liveAnswer('What environment did it use?',data).text,/Node v/)
})
test('A lost create response can be recovered without another issue POST',async()=>{
  const run=basic(),journal={}
  const config={route:routeTask(task),projectBinding:await projectBinding(project,'APD')}
  let count=0,indexed=false
  const jira=async url=>{
    if(url==='issue'){count++;throw Error('timeout')}
    if(url==='search/jql')return {issues:indexed?[{key:'APD-3',fields:{project:{id:'1'},creator:{accountId:'owner'},labels:['amagent-'+run.id]}}]:[]}
    return project(url)
  }
  await assert.rejects(ensureIssue(jira,run,config,journal,()=>{}),/unconfirmed/)
  indexed=true
  assert.equal(await ensureIssue(jira,run,config,journal,()=>{}),'APD-3')
  assert.equal(count,1)
})
test('Accepted notification has an empty response, uncertain notifications are never auto-repeated',async()=>{
  const client=jiraClient('demo.atlassian.net',{email:'me',token:'dummy'},async()=>new Response(null,{status:204}))
  await client('issue/APD-2/notify',{})
  const journal={}
  let count=0
  const send=()=>notifyTeams(async()=>{count++;throw Error('timeout')},basic(),{routes},'url',journal,()=>{})
  await assert.rejects(send(),/timeout/)
  await assert.rejects(send(),/unconfirmed/)
  assert.equal(count,1)
})
test('Jira Cloud property creation and updates need no JSON response',async()=>{
  for(const status of [200,201]){
    const jira=jiraClient('demo.atlassian.net',{email:'me',token:'dummy'},async(url,opts)=>{
      assert.equal(opts.method,'PUT')
      assert.equal(JSON.parse(opts.body).id,'sample')
      return new Response(null,{status})
    })
    await jira('comment/123/properties/amagent-evidence',{id:'sample'},'PUT')
  }
})
