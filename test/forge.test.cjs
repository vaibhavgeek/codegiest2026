const test=require('node:test')
const assert=require('node:assert/strict')
const {buildSync}=require('esbuild')
const vm=require('node:vm')

function forge(status=200,env={},fetch,graph,record={}){
  const calls=[]
  const output=buildSync({entryPoints:['src/index.js'],bundle:true,platform:'node',external:['@forge/api','@forge/resolver'],write:false})
  const api={
    fetch,getAppContext:()=>({installation:{contexts:[{cloudId:"cloud"}]}}),
    asUser:()=>({requestTeamworkGraph:graph,requestJira:async path=>{
      calls.push(path)
      const data=path.endsWith('/properties/amagent-evidence')?{value:record.evidence}:path.endsWith('myself')?{displayName:'Tai',accountId:'me'}:path.includes('/comment?')?
        {comments:[{id:'32',author:{accountType:'app',displayName:'Test runner'},body:record.body||'Test run passed'}]}:
        {key:'DEV-91',id:'9',fields:{updated:'now',summary:'Review build',assignee:{accountId:'me',displayName:'Tai'},status:{name:'Review'}}}
      return {ok:status===200,status,json:async()=>data}
    }}),
    route:(parts,...args)=>String.raw({raw:parts},...args)
  }
  class Resolver {
    define(name,fn){this[name]=fn}
    getDefinitions(){return this}
  }
  const mod={exports:{}}
  vm.runInNewContext(output.outputFiles[0].text,{module:mod,process:{env},setTimeout,clearTimeout,URL,AbortSignal,Buffer,require:name=>{
    if(name==='node:crypto')return require(name)
    if(name==='@forge/api')return api
    if(name==='@forge/resolver')return Resolver
    throw new Error('Unexpected dependency '+name)
  }})
  return {calls,...mod.exports}
}

test('panel reads context, ignores supplied issue key, shares a contract with Rovo and MCP',async()=>{
  const {handler,readRun,calls}=forge()
  const data=await handler.briefing({context:{extension:{issue:{key:'DEV-91'}}},payload:{issueKey:'OTHER-2'}})
  assert.equal(data.relation,'Assignee')
  assert.equal(data.comments[0].text,'Test run passed')
  assert.equal(calls.length,3)
  assert.equal(calls[1],'/rest/api/3/issue/DEV-91/comment?orderBy=-created&maxResults=10')
  assert.equal(calls[2],'/rest/api/3/myself')
  assert.deepEqual(await readRun({issueKey:'dev-91'}),data)
  assert.equal(calls.some(p=>p.includes('OTHER')),false)
})
test('Jira access failure does not fall back to app permissions or demo evidence',async()=>{
  const {readRun}=forge(403)
  await assert.rejects(readRun({issueKey:'DEV-91'}),/issue visibility/)
})
test('only authorized, current text is spoken and Rovo and MCP receive no voice credentials',async()=>{
  const sent=[]
  const fetch=async(url,r)=>{
    sent.push(JSON.parse(r.body))
    return {ok:true,arrayBuffer:async()=>Buffer.concat([Buffer.from('ID3'),Buffer.alloc(110)])}
  }
  const env={CARTESIA_API_KEY:'test-only'}
  const {handler,readRun}=forge(200,env,fetch)
  const context={extension:{issue:{key:'DEV-91'}}}
  const issue=await handler.briefing({context})
  assert.equal(issue.cartesia,true)
  assert.equal(JSON.stringify(issue).includes('test-only'),false)
  assert.equal((await readRun({issueKey:'DEV-91'})).cartesia,undefined)
  const text=require('../motion/scenes').jiraScenes(issue,false)[0].say
  const payload={text,meeting:false,updated:issue.updated}
  const clip=await handler.narrate({context,payload})
  assert.equal(Buffer.from(clip.mp3,'base64').toString('ascii',0,3),'ID3')
  for(const other of [{text:'unauthorized text'},{updated:'old'}, {text:'x'.repeat(601)}])
    assert.equal((await handler.narrate({context,payload:{...payload,...other}})).available,false)
  for(const f of [forge(403,env,fetch),forge(200,{},fetch)])
    assert.equal((await f.handler.narrate({context,payload})).available,false)
  assert.equal(sent.length,1)
})
test('panel, Rovo and MCP share permission-filtered Graph data but never a team selector',async()=>{
  const graph=async q=>({ok:true,json:async()=>({data:q.includes('atlassianUserInTeams')?
    {teams:{edges:[{node:{displayName:'Customer Support'}}]}}:{}})})
  const {handler,readRun}=forge(200,{},null,graph)
  const data=await handler.briefing({context:{cloudId:'cloud',extension:{issue:{key:'DEV-91'}}},payload:{team:'Engineering'}})
  assert.equal(data.graph.department,'Support')
  assert.deepEqual(await readRun({issueKey:'DEV-91'}),data)
})
test('Forge reads only the property on a visible run and rejects mismatched evidence',async()=>{
  const {reportBody}=require('../src/run')
  const run={...require('../agent/replay/report.json'),issueKey:'DEV-91',task:'Fix checkout',agent:'Agent',
    id:require('node:crypto').randomUUID(),started:new Date().toISOString(),finished:new Date().toISOString(),
    verification:'5 passed',files:'payment.cjs',revision:'abcd'}
  const evidence={version:1,id:run.id,issueKey:run.issueKey,steps:['Tool invoked · Edit'],tests:[],failedBefore:[],
    base:'1234',environment:{observed:run.finished,node:'v24',branch:'main',head:'abcd',tree:'clean',platform:'darwin',arch:'arm64'}}
  const {readRun,calls}=forge(200,{},null,null,{body:reportBody(run),evidence})
  const get=async()=> (await readRun({issueKey:'DEV-91'})).run.evidence
  assert.deepEqual(await get(),evidence)
  assert.ok(calls.includes('/rest/api/3/comment/32/properties/amagent-evidence'))
  evidence.issueKey='DEV-92'
  assert.equal(await get(),undefined)
  evidence.issueKey=run.issueKey
  evidence.id=require('node:crypto').randomUUID()
  assert.equal(await get(),undefined)
})

test('live ask resolves account and run on the server, answers with Sonnet and sends only the short reply to Cartesia',async()=>{
  const {reportBody}=require('../src/run')
  const run={...require('../agent/replay/report.json'),issueKey:'DEV-91',task:'Fix checkout',agent:'Agent',
    id:require('node:crypto').randomUUID(),started:new Date().toISOString(),finished:new Date().toISOString(),
    verification:'5 passed',files:'payment.cjs',revision:'abcd',engineering:'Private engineering action',support:'Help the customer.'}
  const calls=[]
  const ai={title:'Review',text:'The five checks passed.',speech:'Five passed.',panel:'tests',rows:[{label:'Checks',value:'5'}]}
  const fetch=async(url,opts)=>{
    calls.push({url,input:JSON.parse(opts.body)})
    if(url.includes('cartesia'))return {ok:true,arrayBuffer:async()=>Buffer.concat([Buffer.from('ID3'),Buffer.alloc(110)])}
    assert.equal(opts.headers.Authorization,'Bearer fake-key')
    return Response.json({stopReason:'end_turn',output:{message:{content:[
      {reasoningContent:{reasoningText:{text:'private'}}},{text:JSON.stringify(ai)}]}}})
  }
  const env={AMAGENT_VIEWER_ROLES:JSON.stringify({me:'Support'}),AWS_BEARER_TOKEN_BEDROCK:'fake-key',CARTESIA_API_KEY:'voice'}
  const {handler}=forge(200,env,fetch,null,{body:reportBody(run)})
  const context={extension:{issue:{key:'DEV-91'}},cloudId:'site'}
  const briefing=await handler.briefing({context,payload:{team:'Engineering'}})
  assert.equal(briefing.viewerBrief.next,run.support)
  assert.doesNotMatch(JSON.stringify(briefing),/Private engineering action|fake-key/)
  const payload={id:run.id,commentId:'32',updated:'now',question:'Explain this.',scene:1,voice:true,team:'Engineering'}
  for(const wrong of [{id:'wrong'},{commentId:'bad'},{updated:'then'}])
    assert.equal((await handler.ask({context,payload:{...payload,...wrong}})).error,'stale')
  assert.equal(calls.length,0)
  const result=await handler.ask({context,payload})
  assert.equal(result.answer.model,'Claude Sonnet 5.6')
  assert.equal(result.answer.rows[0].value,'5')
  assert.ok(result.mp3)
  assert.equal(calls[0].url,'https://bedrock-runtime.us-east-1.amazonaws.com/model/global.anthropic.claude-sonnet-5-6/converse')
  assert.doesNotMatch(JSON.stringify(result),/private/)
  const record=JSON.parse(calls[0].input.messages[0].content[0].text).record
  assert.equal(record.run.id,run.id)
  assert.equal(record.role,'Support')
  assert.equal(record.scene.body,run.change)
  assert.doesNotMatch(JSON.stringify(record),/Private engineering action|fake-key/)
  assert.equal(calls[1].input.transcript,ai.speech)
  assert.equal(calls.length,2)
  assert.doesNotMatch(JSON.stringify(result),/fake-key/)
})
test('Sonnet story uses the authorized run and Cartesia only receives server-signed video lines',async()=>{
  const {reportBody}=require('../src/run')
  const run={...require('../agent/replay/report.json'),issueKey:'DEV-91',task:'Create a chart',agent:'Agent',
    id:require('node:crypto').randomUUID(),started:new Date().toISOString(),finished:new Date().toISOString(),
    verification:'No tests ran.',files:'index.html',revision:'Unknown'}
  const calls=[]
  const intro={title:'Weekly data',body:'Sample data',say:'Explore the sample dashboard.'}
  const request=async(url,opts)=>{
    const input=JSON.parse(opts.body)
    calls.push(input)
    if(url.includes('cartesia'))return {ok:true,arrayBuffer:async()=>Buffer.concat([Buffer.from('ID3'),Buffer.alloc(110)])}
    assert.match(url,/global\.anthropic\.claude-sonnet-5-6/)
    assert.equal(input.outputConfig.textFormat.structure.jsonSchema.name,'video_storyboard')
    return Response.json({stopReason:'end_turn',output:{message:{content:[{text:JSON.stringify({intro,change:intro,visual:intro})}]}}})
  }
  const {handler}=forge(200,{AWS_BEARER_TOKEN_BEDROCK:'test-key',CARTESIA_API_KEY:'voice'},request,null,{body:reportBody(run)})
  const context={extension:{issue:{key:'DEV-91'}},cloudId:'tenant'}
  const payload={id:run.id,commentId:'32',updated:'now',task:'Untrusted replacement'}
  assert.equal((await handler.storyboard({context,payload:{...payload,id:'other'}})).error,'stale')
  assert.equal(calls.length,0)
  const result=await handler.storyboard({context,payload})
  assert.equal(result.storyboard.intro.title,'Weekly data')
  assert.equal(result.storyboard.visual,undefined)
  assert.match(calls[0].messages[0].content[0].text,/Create a chart/)
  assert.doesNotMatch(calls[0].messages[0].content[0].text,/Untrusted replacement/)
  const clip={text:intro.say,updated:'now',clipTag:result.storyboard.intro.clipTag}
  assert.equal((await handler.narrate({context,payload:{...clip,text:'Arbitrary text'}})).available,false)
  assert.equal((await handler.narrate({context:{...context,cloudId:'elsewhere'},payload:clip})).available,false)
  assert.ok((await handler.narrate({context,payload:clip})).mp3)
  assert.equal(calls.length,2)
  assert.equal(calls[1].transcript,intro.say)
})
