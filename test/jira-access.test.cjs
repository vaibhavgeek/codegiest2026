const test=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const tmp=process.env.AMAGENT_RUNS_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-access-'))
test.after(()=>fs.rmSync(tmp,{force:true,recursive:true}))
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {InMemoryTransport}=require('@modelcontextprotocol/sdk/inMemory.js')
const {claudeSettings,createServer}=require('../agent/mcp/server.cjs')
const oauth=require('../agent/jira-oauth.cjs')
const {access,permissions,workerSession}=require('../agent/jira-access.cjs')
const site='unit-test.atlassian.net'
const app={clientId:'unit-client',secret:'unit-secret'}
const cloudId=randomUUID()
const auth={clientId:app.clientId,cloudId,expiresAt:Date.now()+3600000,bearer:'test-bearer',refreshToken:'test-refresh'}
const allowed=['BROWSE_PROJECTS','ADD_COMMENTS','EDIT_OWN_COMMENTS','CREATE_ISSUES']
const grants=keys=>({permissions:Object.fromEntries(keys.map(key=>[key,{havePermission:true}]))})

test('AMAgent consent and callback match the registered origin, state and scopes, no credentials in URL',()=>{
  const url=new URL(oauth.authorizationURL(app.clientId,'nonce'))
  assert.equal(url.origin,'https://auth.atlassian.com')
  assert.equal(url.searchParams.get('redirect_uri'),oauth.redirect)
  assert.equal(url.searchParams.get('scope'),'read:jira-work write:jira-work read:jira-user offline_access')
  assert.equal(url.searchParams.has('client_secret'),false)
  const results=[]
  const callback=oauth.callbackHandler('nonce',code=>results.push(code))
  const res={setHeader(){},writeHead(status){assert.equal(status,400);return this},end(){}}
  const req={method:'GET',headers:{host:'localhost:4389'},url:'/jira/callback?state=nonce&code=approved'}
  callback({...req,headers:{host:'other.test'}},res)
  callback({...req,url:'/jira/callback?state=wrong&code=bad'},res)
  callback({...req,url:'http://other.test/jira/callback?state=nonce&code=bad'},res)
  assert.deepEqual(results,[])
  callback(req,res)
  assert.deepEqual(results,['approved'])
})

test('worker refreshes an expired session, keeps the rotated token and rejects a different cloud ID',async()=>{
  const previous={...auth,expiresAt:0}
  let saved
  const store={fromKeychain:()=>saved,remember:(_,a)=>{saved=a}}
  const request=async(url,opts)=>{
    if(url.endsWith('/accessible-resources'))return Response.json([{id:cloudId,url:'https://'+site,scopes:oauth.scopes}])
    assert.deepEqual(JSON.parse(opts.body),{client_id:app.clientId,client_secret:app.secret,grant_type:'refresh_token',refresh_token:auth.refreshToken})
    return Response.json({access_token:'renewed',refresh_token:'rotated',expires_in:3600})
  }
  const provider={refresh:(...args)=>oauth.refresh(...args,request)}
  const next=await workerSession(site,previous,app,store,provider)
  assert.equal(next.refreshToken,'rotated')
  assert.equal(saved.bearer,'renewed')
  assert.equal(await workerSession(site,previous,app,store,{}),next)
  await assert.rejects(oauth.refresh(site,app,{...previous,cloudId:randomUUID()},request),/site changed/)
  await assert.rejects(oauth.refresh(site,app,previous,async()=>Response.json({error:'invalid_grant'},{status:403})),{status:401})
})

test('issue comments need no create permission, but evidence requires comment edit permission',async()=>{
  const jira=async path=>{
    assert.match(path,/issueKey=APD-1/)
    return grants(allowed.slice(0,3))
  }
  assert.equal((await permissions(jira,'APD','APD-1')).comment,true)
  await assert.rejects(permissions(async()=>grants(allowed.slice(0,3)),'APD'),/CREATE_ISSUES/)
  await assert.rejects(permissions(async()=>grants(allowed.slice(0,2)),'APD','APD-1'),/EDIT_OWN_COMMENTS/)
})

test('one MCP handles browser consent, permission denial and direct retry without credentials or client receipts in tool calls',async t=>{
  const config=claudeSettings({AMAGENT_JIRA_SITE:site})
  let logins=0,created=0,posts=0,properties=0,canCreate=false,saved
  const store={application:()=>app,fromKeychain:()=>saved,remember:(_,a)=>{saved=a;return true}}
  config.access=access(config,{},store,{browserLogin:async()=>{logins++;return auth}})
  const previous=global.fetch
  t.after(()=>{global.fetch=previous})
  global.fetch=async(url,opts)=>{
    const base='https://api.atlassian.com/ex/jira/'+cloudId+'/rest/api/3/'
    assert.ok(url.startsWith(base))
    assert.equal(opts.headers.Authorization,'Bearer '+auth.bearer)
    const route=url.slice(base.length)
    if(route==='myself')return Response.json({accountId:'actor'})
    if(route==='project/APD')return Response.json({key:'APD',id:'1',issueTypes:[{name:'Task',id:'5'}]})
    if(route.startsWith('mypermissions?'))return Response.json(grants(canCreate?allowed:allowed.slice(0,3)))
    if(route==='search/jql')return Response.json({issues:[]})
    if(route==='issue'){created++;return Response.json({key:'APD-42'})}
    if(route.startsWith('issue/APD-42?'))return Response.json({id:'42',key:'APD-42',fields:{}})
    if(route.startsWith('issue/APD-42/comment?'))return Response.json({comments:[],total:0})
    if(route==='issue/APD-42/comment'){posts++;return Response.json({id:'123'})}
    if(route==='comment/123/properties/amagent-evidence'){properties++;return new Response(null,{status:204})}
    throw Error('Unexpected request '+route)
  }
  const [a,b]=InMemoryTransport.createLinkedPair()
  const client=new Client({name:'test',version:'1'})
  const server=createServer(config)
  await server.connect(b)
  await client.connect(a)
  t.after(()=>client.close())
  const call=async(name,args={})=>{
    const result=await client.callTool({name,arguments:args})
    assert.doesNotMatch(JSON.stringify(result),/unit-secret|test-bearer|test-refresh/)
    return result
  }
  const denied=await call('start_task',{target:'website',task:'Run demo',publish:true})
  assert.equal(denied.isError,true)
  assert.match(denied.content[0].text,/CREATE_ISSUES/)
  assert.deepEqual(fs.readdirSync(tmp),[])
  canCreate=true
  assert.equal((await call('jira_login')).structuredContent.status,'connected')
  const id=randomUUID(),dir=path.join(tmp,id),task='Complete sample dashboard'
  const run={...require('../agent/replay/website.json'),id,task,agent:'AMAgent verifier',issueKey:null,started:new Date().toISOString(),finished:new Date().toISOString(),files:'dashboard.html',revision:'unknown',outcome:'blocked',verification:'No complete test count.'}
  const state={id,phase:'ready',handoffAction:'hold',outcome:'blocked',verification:{success:false}}
  const savedConfig={id,site,task,route:{mode:'create',project:'APD',issueKey:null},issueKey:null,publishRequested:true,notify:[]}
  fs.mkdirSync(dir)
  for(const [key,value] of Object.entries({run,config:savedConfig,state,evidence:{id}}))fs.writeFileSync(path.join(dir,key+'.json'),JSON.stringify(value))
  for(let i=0;i<2;i++){
    const result=await call('publish_report',{id})
    assert.ok(!result.isError,result.content[0].text)
    assert.equal(result.structuredContent.phase,'published')
    assert.equal(result.structuredContent.url,'https://'+site+'/browse/APD-42?focusedCommentId=123')
  }
  assert.deepEqual([logins,created,posts,properties],[1,1,1,1])
  for(const file of fs.readdirSync(dir))assert.doesNotMatch(fs.readFileSync(path.join(dir,file),'utf8'),/unit-secret|test-bearer|test-refresh/)
})
