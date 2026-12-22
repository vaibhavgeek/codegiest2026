const test=require('node:test')
const assert=require('node:assert/strict')
const {chat,loadImages}=require('../src/dialogue')
const {audience}=require('../src/viewer')
const {reportBody,parseReport}=require('../src/run')
const {capture,needsUI,publishImages,source}=require('../agent/screenshots.cjs')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const run={...require('../agent/replay/report.json'),issueKey:'DEV-1',task:'Show chart',agent:'Worker',id:randomUUID(),
  started:new Date().toISOString(),finished:new Date().toISOString(),verification:'5 passed',files:'index.html',revision:'abc',commentId:'9',ref:3}
const data={key:'DEV-1',run,viewer:'Tina',updated:'now',relation:'Assignee',comments:[
  {id:'7',text:'[Support] Ticket record'},{id:'8',text:'Private note',directed:true},{id:'9',text:'AMAgent run v1 · sensitive details'}]}
test('role and direct notes stay out of shared Jira posts and the wrong personalized view',()=>{
  const engineering=audience(data,'me','{"me":"Engineering"}')
  assert.equal(engineering.run.ref,1)
  assert.equal(engineering.viewerBrief.next,run.engineering)
  assert.equal(engineering.run.support,undefined)
  assert.doesNotMatch(JSON.stringify(engineering),/Ticket record|Private note|sensitive details/)
  const shared=reportBody(run,[],true)
  assert.ok(!JSON.stringify(shared).includes(run.support))
  assert.equal(parseReport(shared,'DEV-1').id,run.id)
  assert.equal(audience(data,'unknown').viewerBrief.name,'Assignee')
})
test('Sonnet conversation follows one viewer, role, site, issue and run. Forged history is dropped',async()=>{
  const context={site:'cloud',account:'me'}
  const inputs=[]
  const reply={title:'Result',text:'Tests passed',speech:'Passed.',panel:'summary',rows:[]}
  const request=async(url,o)=>{
    inputs.push(JSON.parse(JSON.parse(o.body).messages[0].content[0].text))
    return Response.json({stopReason:'end_turn',output:{message:{content:[{text:JSON.stringify(reply)}]}}})
  }
  const ask=(reader=context,thread,over={},item=data)=>chat(item,{id:item.run.id,commentId:item.run.commentId,
    updated:'now',question:'What happened?',thread,...over},reader,{AWS_BEARER_TOKEN_BEDROCK:'test'},request,async()=>({}))
  const {thread}=await ask()
  await ask(context,thread)
  assert.equal(inputs.at(-1).history[0].answer,'Tests passed')
  for(const change of [{site:'elsewhere'},{account:'other'}]){
    await ask({...context,...change},thread)
    assert.equal(inputs.at(-1).history.length,0)
  }
  for(const changed of [{...data,key:'DEV-2'},{...data,relation:'Reporter'},{...data,run:{...run,id:randomUUID()}}]){
    await ask(context,thread,{},changed)
    assert.equal(inputs.at(-1).history.length,0)
  }
  await ask(context,thread,{meeting:true})
  assert.equal(inputs.at(-1).history.length,0)
  thread.turns[0].answer='substituted'
  await ask(context,thread)
  assert.equal(inputs.at(-1).history.length,0)
  reply.panel='unsafe'
  assert.equal((await ask()).error,'model')
})
test('screenshots are distinct, size bounded, integrity checked, and never invent a missing baseline',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ama-capture-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const config={task:'Redesign the dashboard',workspace:dir}
  assert.equal(needsUI(config),true)
  assert.equal(needsUI({...config,task:'Change tax calculation'}),false)
  assert.throws(()=>source({...config,uiURL:'https://example.org'}))
  assert.throws(()=>source({...config,uiFile:'../secret.html'}))
  fs.writeFileSync(path.join(dir,'index.html'),'<title>Test</title>')
  assert.equal((await capture(dir,{...config,completedWork:{}},'before')).status,'not recorded before edits')
  const evidence={id:run.id,screenshots:{}}
  for(const phase of ['before','after']){
    const bytes=Buffer.concat([Buffer.from([255,216]),Buffer.alloc(50000,phase==='after'?1:2)])
    evidence.screenshots[phase]=await capture(dir,config,phase,async()=>bytes)
  }
  const properties={}
  await publishImages(async(name,body,method)=>{
    assert.equal(method,'PUT')
    assert.ok(JSON.stringify(body).length<32768)
    properties[name.split('/').pop()]=body
  },dir,run.commentId,evidence)
  const read=()=>loadImages({...run,evidence},async name=>properties[name])
  const result=await read()
  assert.ok(result.before&&result.after&&result.before!==result.after)
  properties['amagent-before-0'].id='another-run'
  properties['amagent-after-0'].image='tamper'
  assert.deepEqual(await read(),{})
})
