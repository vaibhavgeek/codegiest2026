const fs = require('node:fs')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {randomUUID} = require('node:crypto')
const {parseArgs} = require('node:util')
const {routeTask,preview,projectBinding,ensureIssue,notifyTeams,resolveRoute,shareable,resumable}=require('./handoff.cjs')
const {publishImages}=require('./screenshots.cjs')
const {workerSession,permissions}=require('./jira-access.cjs')
const {loginHint}=require('./jira-session.cjs')
const {current}=require('./evidence.cjs')
const {setTimeout:delay}=require('node:timers/promises')
const {render}=require('./render.cjs')
const {validId} = require('../src/run')
const {prepare,save,work,clean,demoTask,runtimes} = require('./runner.cjs')
const {jiraClient,bindIssue,publish} = require('./jira.cjs')

const root=process.env.AMAGENT_RUNS_DIR?path.resolve(process.env.AMAGENT_RUNS_DIR):path.join(__dirname,'../.amagent/runs')
const help=`npm run agent -- start --demo [--issue APD-1 --publish --notify assignee]
npm run agent -- start --workspace /path/to/project --issue APD-1 --task "Task" [--test relative.spec.cjs]
npm run agent -- status [run-id]
npm run agent -- cancel <run-id>
npm run agent -- preview <run-id>   (dry run: print the exact Jira comment)
npm run agent -- publish <run-id> [--notify assignee,reporter]
Add --agent claude to run Claude Code on Bedrock Opus 5.6 instead of Codex (or set AMAGENT_RUNTIME=claude).
Use --external for a persistent agent that writes result.json. Default site is one-atlas-y3n6d.atlassian.net.`
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const directory=id=>{
  if(!validId(id))throw Error('Supply a valid run ID.')
  return path.join(root,id)
}
function credentials(){
  const [email,token]=fs.readFileSync(0,'utf8').trim().split(/\r?\n/)
  return {email,token}
}
function recipients(value){
  if (!value) return []
  const roles=value.split(',')
  if (roles.some(role=>!['assignee','reporter'].includes(role))) throw Error('Use assignee or reporter for mentions.')
  return roles
}
function job(dir){
  const file=path.join(dir,'state.json')
  const state=read(file)
  const progress=updates=>{Object.assign(state,updates);save(file,state)}
  return {state,progress}
}
function checkBinding(config,binding){
  if(!config.binding)return
  if(JSON.stringify(binding)!==JSON.stringify(config.binding))
    throw Error('The Jira target, publisher or intended recipient changed. Review the original binding.')
}
async function deliver(dir,config,credentials,progress,voice,client){
  if(fs.existsSync(path.join(dir,'atlassian.json')))throw Error('Review previous external Jira writes before switching publishers.')
  const jira=client||jiraClient(config.site,credentials)
  const run=read(path.join(dir,'run.json'))
  const state=read(path.join(dir,'state.json'))
  if(config.replay||!shareable(run)||state.problem||state.outcome&&state.outcome!==run.outcome)
    throw Error('Only a finished work report can be published.')
  if(run.id!==config.id||state.id!==run.id)throw Error('Run identity mismatch.')
  const file=path.join(dir,'delivery.json')
  const journal=fs.existsSync(file)?read(file):{}
  const persist=()=>save(file,journal)
  progress({phase:'publishing'})
  if(config.route?.mode==='create'){
    if(!config.projectBinding)throw Error('Local preview only. Start a new run with Jira publishing enabled.')
    const key=await ensureIssue(jira,run,config,journal,persist)
    if((run.issueKey&&run.issueKey!==key)||(config.issueKey&&config.issueKey!==key))throw Error('Created issue mismatch.')
    if(!run.issueKey||!config.issueKey||state.issueKey!==key){
      run.issueKey=config.issueKey=key
      save(path.join(dir,'config.json'),config)
      save(path.join(dir,'run.json'),run)
      progress({issueKey:key})
      const evidence=read(path.join(dir,'evidence.json'))
      const audio=await render(dir,{...run,evidence},voice)
      if(audio)progress({audio})
    }
  }
  if(!config.issueKey||run.issueKey!==config.issueKey)throw Error('Run identity mismatch.')
  const fresh=await bindIssue(jira,config.issueKey,config.notify)
  checkBinding(config,fresh)
  if(config.projectBinding&&config.projectBinding.publisher!==fresh.publisher)throw Error('Publisher changed.')
  if(!config.binding){
    config.binding=fresh
    save(path.join(dir,'config.json'),config)
  }
  if(config.route)save(path.join(dir,'handoff.json'),preview(run,config))
  const commentId=await publish(jira,run,fresh)
  const url='https://'+config.site+'/browse/'+config.issueKey+'?focusedCommentId='+commentId
  progress({url})
  const evidencePath=path.join(dir,'evidence.json')
  if(fs.existsSync(evidencePath)){
    const evidence=read(evidencePath)
    if(evidence.id!==run.id)throw Error('Evidence identity mismatch.')
    await publishImages(jira,dir,commentId,evidence)
    await jira('comment/'+commentId+'/properties/amagent-evidence',{...evidence,issueKey:run.issueKey},'PUT')
  }
  const teamDelivery=await notifyTeams(jira,run,config,url,journal,persist)
  progress({phase:'published',commentId,teamDelivery,error:null,jiraLogin:null})
  if(config.syncSeconds>=15&&fs.existsSync(evidencePath)){
    const until=Date.now()+config.syncSeconds*1000
    progress({syncUntil:new Date(until).toISOString()})
    try{
      const evidence=read(evidencePath)
      while(Date.now()+15000<=until){
        await delay(15000)
        const environment=current(config)
        if(!environment)break
        await jira('comment/'+commentId+'/properties/amagent-evidence',{...evidence,environmentAtFinish:evidence.environment,environment,issueKey:run.issueKey},'PUT')
      }
    }catch{
      progress({syncWarning:'Workspace refresh stopped. Check the observation time in Jira.'})
    }finally{progress({syncUntil:null})}
  }
}
async function locked(dir,action){
  const lock=path.join(dir,'worker.pid')
  try{
    fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
  }catch(error){
    if(error.code!=='EEXIST')throw error
    const pid=Number(fs.readFileSync(lock,'utf8'))
    if(!Number.isSafeInteger(pid)||pid<2)throw Error('Worker is starting.')
    try{process.kill(pid,0)}catch(e){
      if(e.code!=='ESRCH')throw e
      fs.unlinkSync(lock)
      fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
      return runLocked()
    }
    throw Error('A worker is already handling this run.')
  }
  return runLocked()
  async function runLocked(){
    try{await action()}finally{fs.rmSync(lock,{force:true})}
  }
}
async function worker(dir,{jira:input,voice,app}){
  await locked(dir,async()=>{
    const config=read(path.join(dir,'config.json'))
    const {progress}=job(dir)
    const controller=new AbortController()
    const cancel=()=>controller.abort()
    process.once('SIGTERM',cancel)
    const timer=setInterval(()=>{
      if(fs.existsSync(path.join(dir,'cancel')))cancel()
    },500)
    try{
      const run=await work(dir,config,progress,controller.signal,input&&!config.issueKey?null:voice)
      const handoff=preview(run,config)
      save(path.join(dir,'handoff.json'),handoff)
      const publishNow=input&&handoff.action!=='hold'
      const needsLogin=config.publishRequested&&!input&&handoff.action!=='hold'
      progress({phase:publishNow?'publishing':needsLogin?'delivery pending':'ready',handoffAction:handoff.action,
        ...(needsLogin?{jiraLogin:loginHint(config.site,config.id)}:{})})
      if(publishNow)await deliver(dir,config,await workerSession(config.site,input,app),progress,voice)
    }catch(error){
      progress({phase:fs.existsSync(path.join(dir,'brief.html'))?'delivery pending':'error',error:error.message,
        ...(error.status===401?{jiraLogin:loginHint(config.site,config.id)}:{})})
    }finally{clearInterval(timer)}
  })
}
async function launch(opts,input=null,voice=null,app=null){
  const id=randomUUID()
  const dir=directory(id)
  if(!opts.demo && (!opts.workspace||!opts.task))throw Error(help)
  if(opts.demo&&(opts.workspace||opts.test||(opts.task&&!opts.mcp)))throw Error('The demo has its own isolated workspace, task and test.')
  if(opts.notify&&!opts.publish)throw Error('Mentions need --publish.')
  const runtime=opts.agent||process.env.AMAGENT_RUNTIME||'codex'
  if(!runtimes[runtime])throw Error('Use --agent codex or --agent claude.')
  const workspace=opts.demo?path.join(dir,opts.website?'website':'checkout'):fs.realpathSync(opts.workspace)
  if(opts.test&&(!/^[\w./-]+$/.test(opts.test)||opts.test.startsWith('-')||path.isAbsolute(opts.test)||opts.test.split('/').includes('..')))
    throw Error('Use a relative Node test file path inside the workspace.')
  if(!opts.demo&&!fs.statSync(workspace).isDirectory())throw Error('Choose a working directory.')
  const task=opts.task?clean(opts.task,4000):demoTask
  const route=opts.route||routeTask(task,opts.issue,'APD',opts.site)
  let completedWork
  if(opts.completedWork){
    if(opts.demo||!opts.mcp)throw Error('Existing work requires a configured project.')
    const files=opts.completedWork.files.map(file=>{
      if(path.isAbsolute(file)||file.split('/').includes('..')||!/^[-a-zA-Z0-9_./ ]+$/.test(file))
        throw Error('Use workspace-relative file names.')
      const target=fs.realpathSync(path.join(workspace,file))
      if(!target.startsWith(workspace+path.sep)||!fs.statSync(target).isFile())throw Error('File outside the project.')
      return clean(file,120)
    })
    if(files.join(', ').length>400)throw Error('Shorten the list of files.')
    completedWork={files,steps:opts.completedWork.steps?.map(step=>clean(step,180))}
    for(const key of ['change','reason','risk','engineering','product','support'])
      completedWork[key]=clean(opts.completedWork[key],key==='reason'?210:130)
  }
  const config={id,workspace,ui:opts.ui,uiFile:opts.uiFile,uiURL:opts.uiURL,beforeCapture:opts.beforeCapture,completedWork,publishRequested:!!opts.publishRequested,website:!!opts.website,route,assignment:opts.task,syncSeconds:opts.syncSeconds,routes:opts.routes,issueType:opts.issueType,agent:completedWork?'AMAgent project verifier':opts.replay?(opts.website?'Website replay':'Checkout replay'):opts.external?clean(opts.name||'External coding agent',50):runtimes[runtime].label,runtime,
    task,mcp:!!opts.mcp,replay:!!opts.replay,external:!!opts.external,demo:!!opts.demo,test:opts.test,
    issueKey:route.issueKey,site:opts.site||'one-atlas-y3n6d.atlassian.net',
    notify:recipients(opts.notify),started:new Date().toISOString()}
  if(input){
    const jira=jiraClient(config.site,input)
    if(config.issueKey)config.binding=await bindIssue(jira,config.issueKey,config.notify)
    else if(opts.mcp&&opts.route)config.projectBinding=await projectBinding(jira,route.project,config.issueType)
    else throw Error('Supply --issue or use the project-enabled MCP server for automatic creation.')
  }
  fs.mkdirSync(root,{recursive:true,mode:0o700})
  fs.mkdirSync(dir,{mode:0o700})
  prepare(dir,config)
  save(path.join(dir,'config.json'),config)
  save(path.join(dir,'state.json'),{id,route,phase:'starting',agent:config.agent,issueKey:config.issueKey,started:config.started})
  const env={...process.env}
  for(const key of Object.keys(env))if(/JIRA|FORGE|CARTESIA|ATLASSIAN|AWS_BEARER_TOKEN_BEDROCK|^AMAGENT_(?!RUNS_DIR)|^NODE_TEST_CONTEXT$/i.test(key))delete env[key]
  env.AMAGENT_RUNS_DIR=root
  const child=spawn(process.execPath,[__filename,'worker',id],{
    cwd:path.resolve(__dirname,'..'),env,detached:true,stdio:['pipe','ignore','ignore']
  })
  await new Promise((resolve,reject)=>{
    child.once('spawn',resolve)
    child.once('error',error=>{
      job(dir).progress({phase:'error',error:'Could not start worker.'})
      reject(error)
    })
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(JSON.stringify({jira:input,voice,app}))
  child.unref()
  return {id,dir,config}
}
async function start(opts){
  const {id,dir,config}=await launch(opts,opts.publish?credentials():null)
  const {workspace}=config
  console.log('Run '+id+' · '+(config.issueKey||'New issue preview')+' · '+config.agent)
  console.log('Workspace '+workspace)
  console.log('Assignment '+dir+'/assignment.txt')
  if(config.external)console.log('Write a final report matching '+dir+'/schema.json and rename it atomically to '+dir+'/result.json')
  console.log('Check progress with npm run agent -- status '+id)
  console.log('Your interactive briefing will appear at '+dir+'/brief.html')
}
function status(id){
  const dir=directory(id)
  const {state}=job(dir)
  if(state.id!==id)throw Error('Run identity mismatch.')
  if(['starting','running','verifying','generating','publishing'].includes(state.phase)){
    const pidFile=path.join(dir,'worker.pid')
    if(fs.existsSync(pidFile)){
      const pid=Number(fs.readFileSync(pidFile,'utf8'))
      if(pid>1)try{process.kill(pid,0)}catch(error){
        if(error.code==='ESRCH')state.phase='interrupted'
      }
    }else if(Date.now()-Date.parse(state.started)>30000)state.phase='interrupted'
  }
  return state
}
function list(){
  return (fs.existsSync(root)?fs.readdirSync(root):[]).filter(validId).flatMap(id=>{
    try{return [status(id)]}catch{return []}
  }).sort((a,b)=>b.started.localeCompare(a.started))
}
function cancelRun(id){
  if(!['running','starting'].includes(status(id).phase))throw Error('This run is no longer coding.')
  fs.writeFileSync(path.join(directory(id),'cancel'),'cancel')
}
async function main(){
  process.umask(0o077)
  const {values:opts,positionals:[action,id]}=parseArgs({allowPositionals:true,options:{
    demo:{type:'boolean'},external:{type:'boolean'},publish:{type:'boolean'},notify:{type:'string'},
    workspace:{type:'string'},site:{type:'string'},task:{type:'string'},test:{type:'string'},
    issue:{type:'string'},name:{type:'string'},agent:{type:'string'},help:{type:'boolean'}
  }})
  if(!action||opts.help)return console.log(help)
  if(action==='start')return start(opts)
  if(action==='status'){
    const states=id?[status(id)]:list()
    for(const state of states.slice(0,10)){
      console.log(JSON.stringify(state,null,2))
      const file=path.join(directory(state.id),'brief.html')
      if(fs.existsSync(file))console.log(file)
    }
    if(!states.length)console.log('No local runs yet.')
    return
  }
  const dir=directory(id)
  if(action==='worker')return worker(dir,JSON.parse(fs.readFileSync(0,'utf8')))
  if(action==='preview'){
    const run=read(path.join(dir,'run.json'))
    if(!run.issueKey)return console.log(JSON.stringify(read(path.join(dir,'handoff.json')),null,2))
    const {reportBody}=require('../src/run')
    for(const block of reportBody(run).content)console.log(block.content.map(n=>n.text).join(''))
    return console.log('\n(dry run · nothing was sent to Jira)')
  }
  if(action==='cancel'){
    cancelRun(id)
    return console.log('Cancellation requested.')
  }
  if(action==='publish'){
    return locked(dir,async()=>{
      const latest=job(dir)
      if(latest.state.commentId)return console.log(latest.state.url)
      const config=read(path.join(dir,'config.json'))
      if(!fs.existsSync(path.join(dir,'brief.html')))throw Error('Briefing is not ready.')
      if(opts.notify)config.notify=recipients(opts.notify)
      try{
        await deliver(dir,config,credentials(),latest.progress)
        console.log(latest.state.url)
      }catch(error){
        latest.progress({phase:'delivery pending',error:error.message})
        throw error
      }
    })
  }
  throw Error(help)
}
// Resume a previously requested delivery after signing in. Reuse the recorded
// run and reconcile previous Jira writes before retrying any side effects.
async function publishSaved(id,operator,auth,client){
  const dir=directory(id)
  let receipt
  await locked(dir,async()=>{
    const {state,progress}=job(dir)
    const config=read(path.join(dir,'config.json'))
    if(!config.publishRequested||config.id!==id||state.id!==id||config.replay||
       config.site!==operator.site||!(config.route.project===operator.jiraProject||
       (operator.publishIssue&&operator.publishIssue===config.issueKey)))
      throw Error('This run was not authorized for the active Jira target.')
    if(['published','client reported'].includes(state.phase)){receipt=state;return}
    if(fs.existsSync(path.join(dir,'atlassian.json')))throw Error('Review previous external Jira writes before switching publishers.')
    if(!resumable(state))throw Error('No finished work report is waiting for delivery.')
    const jira=client||jiraClient(config.site,auth)
    try{
      if(operator.access&&(config.binding||config.projectBinding))await permissions(jira,config.route.project,config.issueKey)
      if(!config.binding&&!config.projectBinding){
        const route=await resolveRoute(jira,config.route,config.task)
        if(operator.access)await permissions(jira,route.project,route.issueKey)
        if(route.issueKey)config.binding=await bindIssue(jira,route.issueKey,config.notify)
        else config.projectBinding=await projectBinding(jira,route.project,config.issueType)
        if(route.issueKey!==config.issueKey){
          const run=read(path.join(dir,'run.json'))
          run.issueKey=route.issueKey
          save(path.join(dir,'run.json'),run)
          await render(dir,{...run,evidence:read(path.join(dir,'evidence.json'))},operator.voice)
        }
        config.route=route
        config.issueKey=route.issueKey
        save(path.join(dir,'config.json'),config)
        progress({issueKey:route.issueKey,route,handoffAction:route.issueKey?'comment':'create'})
      }
      progress({jiraLogin:null,handoffAction:config.route.mode==='existing'?'comment':'create'})
      await deliver(dir,config,auth,progress,operator.voice,jira)
      receipt=state
    }catch(error){
      progress({phase:'delivery pending',error:error.message,jiraLogin:error.status===401?loginHint(config.site,id):null})
      throw error
    }
  })
  return receipt
}
module.exports={publishSaved,deliver,launch,status,list,cancelRun,directory,root,locked,read}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1})
