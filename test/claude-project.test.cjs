const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {spawnSync}=require('node:child_process')
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js')
const {claudeSettings}=require('../agent/mcp/server.cjs')
const project=path.resolve(__dirname,'..')
const {amagent}=require('../.mcp.json').mcpServers
const names=['ask_report','cancel_task','capture_ui','get_report','jira_login','list_tasks','publish_report','start_task','task_status']

function fixture(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-project-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const marker=path.join(tmp,'launched-claude')
  fs.writeFileSync(path.join(tmp,'claude'),'#!/bin/sh\ntouch "$MARKER"\nexit 17\n',{mode:0o700})
  return {tmp,marker,env:{PATH:tmp+path.delimiter+process.env.PATH,HOME:process.env.HOME,
    MARKER:marker,CLAUDE_PROJECT_DIR:project,AMAGENT_RUNS_DIR:path.join(tmp,'runs')}}
}

test('default demo probes all tools without launching Claude, prompting, or starting a worker',t=>{
  const {env,marker}=fixture(t)
  const result=spawnSync(process.execPath,['scripts/local-run/run.cjs','demo'],{
    cwd:project,encoding:'utf8',env,timeout:15000})
  assert.equal(result.status,0,result.stderr)
  for(const tool of names)assert.ok(result.stdout.includes(tool))
  assert.equal(fs.existsSync(marker),false)
  assert.equal(fs.existsSync(env.AMAGENT_RUNS_DIR),false)
})

test('project server accepts actual MCP tool calls from another working directory',async t=>{
  const {env,tmp,marker}=fixture(t)
  const client=new Client({name:'claude-project-test',version:'1'})
  assert.equal(amagent.type,'stdio')
  await client.connect(new StdioClientTransport({...amagent,cwd:tmp,env}))
  try{
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),names)
    const call=async(name,args={})=>{
      const result=await client.callTool({name,arguments:args})
      assert.ok(!result.isError,result.content[0].text)
      return result.structuredContent
    }
    const info=await call('list_tasks')
    assert.equal(info.agent,'claude')
    assert.equal(info.project,'live_test')
    assert.equal(info.testFile,'generate-dashboard.test.mjs')
    assert.equal(info.jiraProject,'APD')
    const {id}=await call('start_task',{target:'replay',example:'website'})
    for(let i=0;i<100;i++){
      const state=await call('task_status',{id})
      if(state.reportReady)break
      assert.notEqual(state.phase,'error',state.error)
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    const report=await call('get_report',{id})
    assert.equal(report.run.evidence.exercise,'website')
    assert.match(report.run.verification,/6 of 6 tests passed/)
    assert.match((await call('ask_report',{id,question:'Which tests failed before?'})).answer,/Failed before/)
    assert.equal(fs.existsSync(marker),false)
  }finally{await client.close()}
})

test('Claude project offers login, honors opt-out and supports inherited voice settings',()=>{
  const env={AMAGENT_JIRA_PROJECT:'DEMO',CARTESIA_API_KEY:'dummy'}
  assert.equal(claudeSettings(env).jiraProject,'DEMO')
  assert.equal(claudeSettings({...env,AMAGENT_DEMO_PUBLISH:'0'}).jiraProject,undefined)
  assert.ok(claudeSettings(env).voice)
  assert.equal(claudeSettings({...env,AMAGENT_DEMO_PUBLISH:'1'}).projectLogin,true)
  assert.equal(claudeSettings({...env,AMAGENT_DEMO_PUBLISH:'1',AMAGENT_JIRA_TOKEN:'dummy',
    AMAGENT_JIRA_SITE:'demo.atlassian.net',AMAGENT_JIRA_EMAIL:'demo@example.com'}).jiraProject,'DEMO')
})

test('one AMAgent server, no worker or second server if the app is missing',async t=>{
  const {env,tmp,marker}=fixture(t)
  env.AMAGENT_JIRA_SITE='unit-unconfigured.atlassian.net'
  assert.deepEqual(Object.keys(require('../.mcp.json').mcpServers),['amagent'])
  const client=new Client({name:'project-check',version:'1'})
  await client.connect(new StdioClientTransport({...amagent,cwd:tmp,env}))
  t.after(()=>client.close())
  const args={target:'website',task:'Update the website',publish:true}
  const result=await client.callTool({name:'start_task',arguments:args})
  assert.equal(result.structuredContent.started,false)
  assert.equal(result.structuredContent.jiraLogin.status,'setup_required')
  assert.equal((await client.callTool({name:'jira_login',arguments:{}})).structuredContent.status,'setup_required')
  assert.equal((await client.callTool({name:'start_task',arguments:{...args,atlassian:{}}})).isError,true)
  assert.equal(fs.existsSync(marker),false)
  assert.equal(fs.existsSync(env.AMAGENT_RUNS_DIR),false)
})
