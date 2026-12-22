const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {setTimeout:delay}=require('node:timers/promises')
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js')
const {StreamableHTTPClientTransport}=require('@modelcontextprotocol/sdk/client/streamableHttp.js')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mcp-amagent-'))
const root=process.env.AMAGENT_RUNS_DIR=path.join(tmp,'runs')
const {handler}=require('../agent/mcp/http.cjs')
const {settings}=require('../agent/mcp/server.cjs')
test.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
const origin='http://127.0.0.1:4390',host=new URL(origin).host
const auth={host,authorization:'Bearer example'}
const respond=handler(origin,'example',settings({}))
const executable=path.join(tmp,'codex')
// Exercise the real detached child, with a predictable stand-in for the model.
// Block until the test releases it, even when the MCP client disconnects.
fs.writeFileSync(executable,`#!/usr/bin/env node
const fs=require('node:fs')
const output=process.argv[process.argv.indexOf('--output-last-message')+1]
if(process.env.AMAGENT_MCP_TOKEN||process.env.AMAGENT_JIRA_TOKEN)process.exit(13)
if(!process.argv.includes('--ignore-user-config'))process.exit(14)
const task=fs.readFileSync(0,'utf8')
fs.writeFileSync('started.txt',task)
const timer=setInterval(()=>{
  if(!fs.existsSync('release'))return
  clearInterval(timer)
  fs.copyFileSync(${JSON.stringify(path.resolve('agent/replay/payment.cjs'))},'payment.cjs')
  const data=require(${JSON.stringify(path.resolve('agent/replay/report.json'))})
  data.change='Fixed the task </script><script>alert(1)</script>'
  fs.writeFileSync(output,JSON.stringify(data))
},50)
setTimeout(()=>process.exit(15),30000).unref()
`,{mode:0o700})
async function connect(t,env={}){
  const c=new Client({name:'run-test',version:'1'})
  await c.connect(new StdioClientTransport({command:process.execPath,
    args:[path.resolve('agent/mcp/server.cjs')],env:{
      PATH:tmp+path.delimiter+process.env.PATH,AMAGENT_RUNS_DIR:root,
      AMAGENT_MCP_TOKEN:'private',AMAGENT_JIRA_TOKEN:'private',...env
    }}))
  t.after(()=>c.close())
  return c
}
async function call(c,name,args={}){
  const result=await c.callTool({name,arguments:args})
  assert.ok(!result.isError,result.content[0].text)
  return result.structuredContent
}
async function waitFor(fn){
  for(let i=0;i<200;i++){
    if(await fn())return
    await delay(100)
  }
  assert.fail('Worker did not reach expected state')
}
test('MCP delegation survives disconnect and returns a cited, playable report',async t=>{
  const c=await connect(t)
  assert.deepEqual((await c.listTools()).tools.map(x=>x.name).sort(),['ask_report','cancel_task','get_report','list_tasks','start_task','task_status'])
  assert.equal((await c.listPrompts()).prompts[0].name,'checkout_handoff')
  const {id,reportReady}=await call(c,'start_task',{target:'checkout',issueKey:'apd-1',task:'Fix the retry bug'})
  assert.equal(reportReady,false)
  const dir=path.join(root,id,'checkout')
  await waitFor(()=>fs.existsSync(path.join(dir,'started.txt')))
  assert.match(fs.readFileSync(path.join(dir,'started.txt'),'utf8'),/APD-1 · Fix the retry bug/)
  await c.close()
  const next=await connect(t)
  assert.equal((await call(next,'task_status',{id})).phase,'running')
  assert.equal((await next.callTool({name:'get_report',arguments:{id}})).isError,true)
  fs.writeFileSync(path.join(dir,'release'),'')
  await waitFor(async()=> (await call(next,'task_status',{id})).reportReady)
  const info=await call(next,'get_report',{id,team:'Product'})
  assert.equal(info.run.outcome,'completed')
  assert.match(info.run.verification,/5 of 5.*2 of 5/)
  assert.equal(info.brief.next,info.run.product)
  assert.match(info.interactiveReport,/brief.html$/)
  assert.equal((await call(next,'ask_report',{id,team:'Support',question:'What should I do?'})).answer,'Support · '+info.run.support)
  assert.match((await call(next,'ask_report',{id,question:'Can we ship?'})).answer,/cannot establish/)
  assert.ok((await next.listResources()).resources.some(x=>x.uri===info.resourceUri))
  const html=(await next.readResource({uri:info.resourceUri})).contents[0].text
  assert.ok(html.includes(id)&&html.includes('quizTitle')&&html.includes('Interactive brief'))
  assert.ok(!html.includes('</script><script>alert'))
})
test('project path is server-selected, busy writes are rejected, cancellation yields a report',async t=>{
  const ws=path.join(tmp,'trusted')
  fs.mkdirSync(ws)
  const c=await connect(t,{AMAGENT_WORKSPACE:ws})
  const args={target:'project',issueKey:'APD-2',task:'Check my repository'}
  const {id}=await call(c,'start_task',args)
  await waitFor(()=>fs.existsSync(path.join(ws,'started.txt')))
  assert.equal((await c.callTool({name:'start_task',arguments:args})).isError,true)
  await call(c,'cancel_task',{id})
  await waitFor(async()=> (await call(c,'task_status',{id})).reportReady)
  const {run}=await call(c,'get_report',{id})
  assert.equal(run.outcome,'cancelled')
  assert.match(run.verification,/skipped/)
  assert.equal((await c.callTool({name:'cancel_task',arguments:{id}})).isError,true)
})
test('rejects caller-controlled execution options, credentials, publication and path traversal',async t=>{
  const c=await connect(t)
  for(const args of [{target:'project',issueKey:'APD-1',task:'Run'}, {workspace:'/tmp'}, {command:'sh'},
    {publish:true,issueKey:'APD-1'}, {task:'token=abcd'}, {site:'invalid'}, {issueKey:'../'}, {target:'replay',task:'Custom'}]){
    const result=await c.callTool({name:'start_task',arguments:{target:'checkout',...args}})
    assert.equal(result.isError,true,JSON.stringify(args))
  }
  assert.equal((await c.callTool({name:'task_status',arguments:{id:'../'}})).isError,true)
  assert.throws(()=>settings({AMAGENT_PUBLISH_ISSUE:'APD-1'}),/needs/)
})
test('HTTP checks the host, origin and bearer and serves only console assets',async()=>{
  const request=(headers,method='POST',url='/mcp')=>respond(new Request(origin+url,{method,headers}))
  assert.equal((await request({host})).status,401)
  assert.equal((await request({...auth,origin:'https://other.invalid'})).status,403)
  assert.equal((await request({...auth,host:'other.invalid'})).status,403)
  assert.equal((await request(auth,'GET')).status,405)
  assert.equal((await request(auth,'GET','/config.json')).status,404)
  assert.match(await (await request({host},'GET','/')).text(),/Task console/)
})
test('SDK Streamable HTTP client runs an offline replay and reads its HTML through stateless requests',async t=>{
  const c=new Client({name:'http-test',version:'1'})
  await c.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp'),{
    requestInit:{headers:auth},fetch:(url,init)=>respond(new Request(url,init))
  }))
  t.after(()=>c.close())
  const {id}=await call(c,'start_task',{target:'replay',issueKey:'APD-3'})
  await waitFor(async()=> (await call(c,'task_status',{id})).reportReady)
  const info=await call(c,'get_report',{id})
  assert.equal(info.run.agent,'Checkout replay')
  assert.equal(info.handoff.action,'comment')
  assert.equal(info.run.outcome,'completed')
  assert.match(info.run.verification,/5 of 5.*2 of 5/)
  assert.match((await c.readResource({uri:info.resourceUri})).contents[0].text,/APD-3/)
  assert.deepEqual((await call(c,'list_tasks',{issueKey:'apd-3'})).runs.map(r=>r.id),[id])
})
test('browser console initializes, starts a replay and renders its MCP resource',async()=>{
  const vm=require('node:vm')
  const nodes=new Map()
  function element(){
    return {value:'',hidden:false,children:[],append(...els){this.children.push(...els)},
      setAttribute(){},removeAttribute(){},replaceChildren(){this.children=[]}}
  }
  const byId=id=>{
    if(!nodes.has(id))nodes.set(id,element())
    return nodes.get(id)
  }
  byId('issue').value='APD-4'
  byId('target').value='replay'
  byId('publish').checked=false
  const context={
    window:{addEventListener(){}},location:{hash:'#example',pathname:'/'},history:{replaceState(){}},sessionStorage:{setItem(){}},
    document:{getElementById:byId,createElement:element},
    clearTimeout,setTimeout:fn=>setTimeout(fn,100),Blob,URL,
    fetch:(url,init)=>respond(new Request(origin+url,{...init,headers:{...init.headers,origin,host}}))
  }
  vm.runInNewContext(fs.readFileSync('agent/mcp/console.js','utf8'),context)
  await waitFor(()=>byId('connection').textContent?.includes('connected'))
  await byId('launch').onsubmit({preventDefault(){}})
  await waitFor(()=>!!byId('player').srcdoc)
  assert.match(byId('player').srcdoc,/APD-4/)
  assert.match(byId('phase').textContent,/2 of 5.*5 of 5/)
  assert.match(byId('download').download,/APD-4/)
  assert.equal(byId('results').hidden,false)
  URL.revokeObjectURL(byId('download').href)
})
test('Claude streaming worker uses the complete prompt, local Jira preview and current workspace',async t=>{
  const executable=path.join(tmp,'claude')
  fs.writeFileSync(executable,`#!/usr/bin/env node
const fs=require('node:fs')
if(!process.argv.includes('stream-json'))process.exit(12)
const prompt=fs.readFileSync(0,'utf8')
if(!prompt.includes('second line'))process.exit(13)
fs.copyFileSync(${JSON.stringify(path.resolve('agent/replay/payment.cjs'))},'payment.cjs')
console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',name:'Edit',input:'private text'}]}}))
console.log(JSON.stringify({type:'result',structured_output:require(${JSON.stringify(path.resolve('agent/replay/report.json'))})}))
`,{mode:0o700})
  const c=await connect(t,{AMAGENT_RUNTIME:'claude'})
  for(const issue of ['', 'APD-72 ']){
    const task=issue+'Fix retries. '+('Test the checkout. '.repeat(30))+'\nsecond line'
    const job=await call(c,'start_task',{target:'checkout',task})
    assert.equal(job.issueKey,issue?'APD-72':null)
    const {id}=job
    await waitFor(async()=> (await call(c,'task_status',{id})).reportReady)
    const result=await call(c,'get_report',{id})
    assert.equal(result.handoff.action,issue?'comment':'create')
    assert.ok(result.run.evidence.steps.includes('Tool invoked · Edit'))
    assert.ok(!JSON.stringify(result).includes('private text'))
    assert.match((await call(c,'ask_report',{id,question:'Which tests failed before?'})).answer,/simultaneous retries/)
    const question='What branch and working tree are active?'
    assert.match((await call(c,'ask_report',{id,question})).answer,/Working tree clean/)
    fs.writeFileSync(path.join(root,id,'checkout','new.txt'),'uncommitted')
    assert.match((await call(c,'ask_report',{id,question})).answer,/Working tree modified/)
  }
})
test('website replay records six checks, both snapshots, a bounded answer and a local handoff',async t=>{
  const c=await connect(t)
  const {id}=await call(c,'start_task',{target:'replay',example:'website'})
  await waitFor(async()=> (await call(c,'task_status',{id})).reportReady)
  const {run,handoff}=await call(c,'get_report',{id})
  assert.equal(run.task,require('../agent/runner.cjs').siteTask)
  assert.equal(handoff.action,'create')
  assert.equal(run.evidence.exercise,'website')
  assert.equal(run.evidence.tests.length,6)
  assert.equal(run.evidence.failedBefore.length,4)
  assert.match(run.verification,/6 of 6.*2 of 6/)
  assert.match((await call(c,'ask_report',{id,question:'Can it be hacked?'})).answer,/cannot be guaranteed/)
  const html=fs.readFileSync(path.join(root,id,'brief.html'),'utf8')
  assert.ok(html.includes('id="answerCard"')&&html.includes('site.cjs'))
})
