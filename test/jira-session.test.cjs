const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {randomUUID}=require('node:crypto')
const tmp=process.env.AMAGENT_RUNS_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'jira-amagent-session-'))
const {publishSaved,directory}=require('../agent/cli.cjs')
const {jiraClient}=require('../agent/jira.cjs')
const {exchange}=require('../agent/jira-oauth.cjs')
const {validate}=require('../agent/jira-session.cjs')
const {save}=require('../agent/runner.cjs')
const {routeTask}=require('../agent/handoff.cjs')
const site='demo.atlassian.net'
test.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
test('OAuth selects exactly the approved Jira tenant, uses bearer auth and distinguishes an expired login',async()=>{
  const cloudId=randomUUID()
  const request=async url=>url.includes('/oauth/token/accessible-resources')?
    Response.json([{id:cloudId,url:'https://'+site,scopes:['write:jira-work','read:jira-work','read:jira-user']}]):Response.json({access_token:'dummy',refresh_token:'rotation',expires_in:3600})
  const auth=await exchange(site,'client','dummy','code',request)
  await assert.rejects(exchange('other.atlassian.net','client','dummy','code',request),/Grant Jira/)
  const jira=jiraClient(site,auth,async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer dummy')
    assert.ok(url.startsWith('https://api.atlassian.com/ex/jira/'+cloudId+'/rest/api/3/'))
    return Response.json(url.endsWith('myself')?{accountId:'actor'}:{key:'APD'})
  })
  assert.equal(await validate(site,auth,'APD',null,jira),'actor')
  const expired=jiraClient(site,auth,async()=>new Response(null,{status:401}))
  await assert.rejects(expired('myself'),/jira_login/)
})
for(const match of [true,false])test('Sign-in resumes delivery once on '+(match?'the exact issue':'a newly created issue'),async()=>{
  const id=randomUUID(),dir=directory(id),task='Build a new dashboard'
  fs.mkdirSync(dir)
  const config={id,site,route:routeTask(task),notify:[],task,issueKey:null,publishRequested:true}
  const state={id,phase:'delivery pending',outcome:'completed',verification:{success:true}}
  const run={...require('../agent/replay/website.json'),id,task,issueKey:null,agent:'AMAgent verifier',
    started:new Date().toISOString(),finished:new Date().toISOString(),files:'dashboard.html',revision:'unavailable',verification:'5 of 5 tests passed.'}
  for(const [name,obj] of Object.entries({config,state,run,evidence:{id}}))save(path.join(dir,name+'.json'),obj)
  let posts=0,created=0,properties=0
  const jira=async(url,body,method)=>{
    if(url==='myself')return {accountId:'actor'}
    if(url==='project/APD')return {key:'APD',id:'1',issueTypes:[{name:'Task',id:'9'}]}
    if(url==='search/jql')return {issues:match?[{key:'APD-77',fields:{summary:task}}]:[]}
    if(url==='issue'){created++;return {key:'APD-77'}}
    if(url.startsWith('issue/APD-77?'))return {id:'1',key:'APD-77',fields:{}}
    if(url.startsWith('issue/APD-77/comment?'))return {comments:[],total:0}
    if(url==='issue/APD-77/comment'){posts++;return {id:'10'}}
    if(url==='comment/10/properties/amagent-evidence'){
      properties++;assert.equal(method,'PUT');assert.equal(body.id,id);return
    }
    throw Error('Unexpected request '+url)
  }
  const operator={site,jiraProject:'APD'}
  await assert.rejects(publishSaved(id,{...operator,site:'other.atlassian.net'},null,jira),/authorized/)
  for(let i=0;i<2;i++){
    const result=await publishSaved(id,operator,null,jira)
    assert.equal(result.id,id)
    assert.equal(result.phase,'published')
    assert.equal(result.issueKey,'APD-77')
    assert.equal(result.jiraLogin,null)
  }
  assert.equal(created,match?0:1)
  assert.equal(posts,1)
  assert.equal(properties,1)
})
