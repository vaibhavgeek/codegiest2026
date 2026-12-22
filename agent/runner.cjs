const fs = require('node:fs')
const path = require('node:path')
const {spawn,spawnSync} = require('node:child_process')
const {setTimeout:delay} = require('node:timers/promises')
const {reportBody} = require('../src/run')
const {trace,eventStream}=require('./evidence.cjs')
const {render} = require('./render.cjs')
const {capture,needsUI}=require('./screenshots.cjs')

const descriptions = {
  outcome:{type:'string',enum:['completed','blocked','failed']},
  change:{type:'string',description:'What you implemented, in terms a teammate can review, or where work stopped'},
  reason:{type:'string',description:'Why you chose this approach: the failure it prevents and the alternative you rejected. Say unknown if you cannot tell'},
  risk:{type:'string',description:'What is still unproven or limited, and the human decision that remains'},
  engineering:{type:'string',description:'One concrete review or follow-up step for the developer who owns the code'},
  product:{type:'string',description:'What this means for release readiness, and what a product lead must still decide'},
  support:{type:'string',description:'What a support teammate can tell customers today, in plain language'}
}
const schema = {type:'object',properties:descriptions,required:Object.keys(descriptions),additionalProperties:false}
// Claude Code runs headless on the Bedrock global inference profile for Opus 5.6.
const claudeModel = 'global.anthropic.claude-opus-5-6'
const runtimes = {
  codex:{label:'Codex'},
  claude:{label:'Claude Code · Opus 5.6'}
}
const siteTask = 'Hi, can you ensure that the website cannot be hacked and post the update when done with the same'
const siteInstructions = 'Scope this request to defensive response headers on the fictional local homepage. Edit only site.cjs to satisfy the six existing tests, preserving the homepage. Run node --test site.spec.cjs. No network, probes or external sites. Report only the bounded work completed. Never claim a site is unhackable, fully secure or deployed.'
const exercise=config=>config.website?{folder:'website',file:'site.cjs',spec:'site.spec.cjs',report:'website.json'}:
  {folder:'checkout',file:'payment.cjs',spec:'payment.spec.cjs',report:'report.json'}
const demoTask = 'Prevent duplicate checkout charges when mobile payments are retried'
const demoInstructions = 'Edit only payment.cjs. Keep a single in-flight or successful operation per order. Reject a changed amount. Allow retry after a rejection. Run node --test payment.spec.cjs. This is a local exercise. No production or customer impact is established.'

function save(file,data) {
  const temp = file+'.'+process.pid+'.tmp'
  fs.writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{mode:0o600})
  fs.renameSync(temp,file)
}
function clean(value,limit=160) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing report field')
  const text = value.replace(/\s+/g,' ').trim()
  if (/-----BEGIN .*PRIVATE KEY|\b(?:sk[-_]|ABSK|ATOA|ATATT|ghp_|github_pat_|xoxb-)[a-zA-Z0-9_-]{8,}|(?:api.?key|password|secret|token|authorization)\s*[:=]\s*\S+/i.test(text))
    throw Error('Review the report locally. A field may contain a credential.')
  return text.length>limit?text.slice(0,limit-1)+'…':text
}
const author=['-c','user.name=AMAgent runner','-c','user.email=runner@amagent.invalid','-c','commit.gpgsign=false']
function prepare(dir,config) {
  const workspace=config.workspace
  if (config.demo) {
    fs.cpSync(path.join(__dirname,exercise(config).folder),workspace,{recursive:true})
    // A real repository gives the report an actual commit and diff to cite.
    git(workspace,['init','-q','-b','main'])
    if(!fs.existsSync(path.join(workspace,'.git')))throw Error('Could not initialize checkout. Check Git.')
    git(workspace,['add','-A'])
    git(workspace,[...author,'commit','-qm','Baseline: fictional '+exercise(config).folder+' before '+(config.issueKey||'local task')])
    if(!git(workspace,['rev-parse','HEAD']))throw Error('Could not commit the checkout baseline.')
  }
  save(path.join(dir,'schema.json'),schema)
  if(config.completedWork){
    save(path.join(dir,'result.json'),{...config.completedWork,outcome:'completed'})
    fs.writeFileSync(path.join(dir,'assignment.txt'),config.assignment)
    return
  }
  const instructions=[
    (config.issueKey||'Local task')+' · '+(config.assignment||config.task),config.demo?(config.website?siteInstructions:demoInstructions):'',
    needsUI(config)?'UI review: AMAgent captures the preview before and after your changes. Keep it renderable at the same location. Generate any static HTML output before finishing. Avoid real customer records or secrets.':'',
    config.test?'Verify with node --test '+config.test:'',
    'Keep all changes local. Do not deploy, push, commit or contact Jira. Write the final report for teammates who will review this work.',
    'Return a concise JSON object matching the supplied schema. Write one plain-English sentence per field, up to 110 characters, addressed to teammates who were away while you worked.',
    'Report only observed facts and remaining uncertainty. Omit secrets, personal data, logs and internal reasoning.',
    'AMAgent handles requested Jira delivery after you finish. Do not look for a publishing command. Missing or failed tests never prevent sharing a work report. Describe unfinished work and limitations accurately.',
    'Do not infer release approval from passing tests.'
  ].filter(Boolean).join('\n')
  fs.writeFileSync(path.join(dir,'assignment.txt'),instructions)
}
function git(cwd,args) {
  const result=spawnSync('git',['-C',cwd,...args],{env:childEnv(),encoding:'utf8',timeout:8000})
  return result.status===0?result.stdout.trim():''
}
function snapshot(config) {
  const cwd=config.workspace
  const revision=git(cwd,['rev-parse','HEAD'])
  const dirty=git(cwd,['status','--porcelain','--untracked-files=all'])
  return {revision,dirty}
}
function changes(config,before) {
  const cwd=config.workspace
  if (config.demo && before.revision && git(cwd,['status','--porcelain','--',exercise(config).file])) {
    git(cwd,['add','--',exercise(config).file])
    git(cwd,[...author,'commit','-qm',(config.issueKey||'Local task')+': '+config.task+' (run '+config.id.slice(0,8)+')'])
  }
  const after=snapshot(config)
  if (!before.revision||!after.revision) return {files:'No Git comparison available',revision:'Unknown'}
  const changed=git(cwd,['diff','--name-only',before.revision,'--','.'])
  const untracked=git(cwd,['ls-files','--others','--exclude-standard'])
  const files=[changed,untracked].filter(Boolean).join('\n').split('\n').filter(Boolean)
  let add=0,del=0
  for (const line of git(cwd,['diff','--numstat',before.revision,'--','.']).split('\n')) {
    const [a,d]=line.split('\t')
    add+=Number(a)||0
    del+=Number(d)||0
  }
  const stat=add||del?' · +'+add+' −'+del+' lines':''
  const revision=after.revision===before.revision?'Working tree at '+before.revision.slice(0,12):
    (config.demo?'Commit ':'')+after.revision.slice(0,12)+' on '+(git(cwd,['branch','--show-current'])||'detached HEAD')
  return {
    files:files.length?clean((before.dirty?'Workspace includes existing edits · ':'')+files.join(', ')+stat,320):'No changes detected',
    revision
  }
}
function childEnv() {
  const env={...process.env}
  for (const key of Object.keys(env)) if (/JIRA|FORGE|CARTESIA|ATLASSIAN|AWS_BEARER_TOKEN_BEDROCK|^GIT_|^CLAUDECODE$|^CLAUDE_CODE_ENTRYPOINT$|^AMAGENT_|^NODE_TEST_CONTEXT$/i.test(key)) delete env[key]
  return env
}
function verify(config) {
  const args=['--test','--test-reporter=tap']
  if (config.demo) args.push(exercise(config).spec)
  else if (config.test) args.push(config.test)
  if(config.mcp)args.unshift('--permission','--allow-fs-read='+fs.realpathSync(config.workspace),'--experimental-test-isolation=none')
  const result=spawnSync(process.execPath,args,{
    cwd:config.workspace,env:config.mcp?{PATH:process.env.PATH}:childEnv(),timeout:120000,encoding:'utf8',maxBuffer:4*1024*1024
  })
  const output=result.stdout||''
  const total=Number(output.match(/^# tests (\d+)$/m)?.[1])
  const passed=Number(output.match(/^# pass (\d+)$/m)?.[1])
  const success=result.status===0 && total>0 && passed===total
  const noTests=total===0&&result.status===0
  const count=noTests?'No tests ran. Work is unverified.':total>0 && passed>=0 && passed<=total?passed+' of '+total+' tests passed.':'No complete test count.'
  const command='node --test'+(config.demo?' '+exercise(config).spec:config.test?' '+config.test:'')
  const exit=result.status===null?'interrupted':'exit '+result.status
  const names=config.demo?[...fs.readFileSync(path.join(__dirname,exercise(config).folder,exercise(config).spec),'utf8').matchAll(/^test\('([^']+)'/gm)].map(m=>m[1]):[]
  const results=[...output.matchAll(/^(not ok|ok) \d+ - ([^\r\n]+)/gm)].filter(m=>names.includes(m[2]))
  const tests=results.map(m=>m[2]),failed=results.filter(m=>m[1]==='not ok').map(m=>m[2])
  return {success,noTests,exit:result.status,count,tests,failed,summary:count+' '+command+' ('+exit+').'}
}
async function execute(dir,config,signal,events) {
  const file=path.join(dir,'result.json')
  signal.throwIfAborted()
  if(config.completedWork){
    events.push('Reviewed existing project files · no coding worker launched')
    return 0
  }
  if(config.replay){
    fs.copyFileSync(path.join(__dirname,'replay',exercise(config).file),path.join(config.workspace,exercise(config).file))
    fs.copyFileSync(path.join(__dirname,'replay',exercise(config).report),file)
    return 0
  }
  if (config.external) {
    // Another persistent agent can deliver its final message by atomic rename.
    while (!fs.existsSync(file)) await delay(500,undefined,{signal})
    return 0
  }
  const prompt=fs.readFileSync(path.join(dir,'assignment.txt'),'utf8')
  if(config.runtime==='claude')return claude(dir,config,prompt,signal,events)
  const args=['exec','--json','--no-subagents','--sandbox','workspace-write','--skip-git-repo-check',
    '--output-schema',path.join(dir,'schema.json'),'--output-last-message',file,'-']
  if(config.mcp)args.splice(1,0,'--ignore-user-config')
  return new Promise((resolve,reject)=>{
    const child=spawn('codex',args,{cwd:config.workspace,env:childEnv(),
      stdio:['pipe','pipe','pipe']})
    child.stdout.on('data',eventStream(events))
    // Classify known startup failures without saving prompts or output logs.
    let diagnostic,timer
    child.stderr.on('data',chunk=>{
      const text=chunk.toString()
      if(/failed to initialize.*Operation not permitted/i.test(text))diagnostic='Codex initialization was denied. Start the server in a regular terminal.'
      else if(/unauthorized|not logged in|authentication failed|invalid api key/i.test(text))diagnostic='Check Codex authentication in the server terminal.'
    })
    const stop=()=>{
      child.kill()
      timer=setTimeout(()=>child.kill('SIGKILL'),5000)
    }
    signal.addEventListener('abort',stop,{once:true})
    child.on('error',reject)
    child.on('close',code=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      if(code!==0&&diagnostic)reject(Error(diagnostic))
      else resolve(code??1)
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(prompt)
  })
}
function claude(dir,config,prompt,signal,events) {
  // Edits stay inside the workspace. Only the regression command may run in a shell.
  const args=['-p','--bare','--model',config.model||claudeModel,'--output-format','stream-json','--verbose',
    '--json-schema',JSON.stringify(schema),'--permission-mode','acceptEdits',
    '--allowedTools','Read','Glob','Grep','Edit','Write','Bash(node --test:*)',
    '--disallowedTools','WebFetch','WebSearch','Agent',
    '--strict-mcp-config','--no-session-persistence','--max-budget-usd',String(config.budget||5)]
  return new Promise((resolve,reject)=>{
    const child=spawn('claude',args,{cwd:config.workspace,env:childEnv(),stdio:['pipe','pipe','pipe']})
    let out='',diagnostic,timer
    const capture=eventStream(events)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',chunk=>{
      capture(chunk)
      out=(out+chunk).slice(-1024*1024)
    })
    child.stderr.on('data',chunk=>{
      const text=chunk.toString()
      if(/credential|UnrecognizedClient|ExpiredToken|AccessDenied|not authorized|security token/i.test(text))
        diagnostic='Check Claude Code Bedrock credentials and model access in the server terminal.'
    })
    const stop=()=>{
      child.kill()
      timer=setTimeout(()=>child.kill('SIGKILL'),5000)
    }
    signal.addEventListener('abort',stop,{once:true})
    child.on('error',reject)
    child.on('close',code=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      if(signal.aborted)return resolve(code??1)
      let result
      try{result=JSON.parse(out.trim().split('\n').pop())}catch{return reject(Error(diagnostic||'Claude Code returned no readable result (exit '+code+').'))}
      if(result.is_error||!result.structured_output){
        const why=result.subtype==='error_max_budget_usd'?'Claude Code reached its budget.':
          result.api_error_status?'Bedrock returned HTTP '+result.api_error_status+'.':'Claude Code ended without a structured report ('+(result.subtype||'unknown')+').'
        return reject(Error(diagnostic||why))
      }
      // Keep only the schema-validated report. Transcripts and tool output stay out of the run store.
      save(path.join(dir,'result.json'),result.structured_output)
      resolve(0)
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(prompt)
  })
}
function fallback(outcome) {
  return {
    outcome,change:'The agent stopped without a complete report.',
    reason:'No verified explanation was supplied.',risk:'Review the workspace before restarting.',
    engineering:'Inspect the unfinished changes and rerun verification.',
    product:'Keep the release decision open until the work is reviewed.',
    support:'Ask the issue owner for an update before sharing a resolution.'
  }
}
function readResult(dir) {
  const input=JSON.parse(fs.readFileSync(path.join(dir,'result.json'),'utf8'))
  if (!descriptions.outcome.enum.includes(input.outcome)) throw Error('Invalid run outcome.')
  return Object.fromEntries(schema.required.map(k=>[k,clean(input[k],k==='reason'?210:130)]))
}
async function work(dir,config,progress,signal,voice) {
  const before=snapshot(config)
  const baseline=config.demo?verify(config):null
  progress({phase:'running',baseline})
  const events=[]
  const screens=needsUI(config)?{}:null
  if(screens){
    screens.before=await capture(dir,config,'before')
    progress({screenshots:screens})
  }
  let report,problem
  try {
    if(fs.existsSync(path.join(dir,'cancel')))throw Error('Run cancelled')
    const code=await execute(dir,config,signal,events)
    signal.throwIfAborted()
    if(code!==0) throw Error('Coding agent exited with status '+code)
    report=readResult(dir)
  } catch(error) {
    const cancelled=signal.aborted||fs.existsSync(path.join(dir,'cancel'))
    problem=cancelled?'Run cancelled':error.message
    report=fallback(cancelled?'cancelled':'failed')
  }
  progress({phase:'verifying',problem})
  if(config.demo) {
    // Grade against the original regression cases even if the worker edited them.
    const testFile=path.join(config.workspace,exercise(config).spec)
    fs.rmSync(testFile,{force:true})
    fs.copyFileSync(path.join(__dirname,exercise(config).folder,exercise(config).spec),testFile)
  }
  const cancelled=report.outcome==='cancelled'
  const checked=cancelled?{success:false,exit:null,summary:'Verification skipped after cancellation.'}:verify(config)
  const evidence=config.completedWork?
    {files:'Existing files · '+config.completedWork.files.join(', '),revision:before.revision?.slice(0,12)||'No Git revision available'}:
    changes(cancelled?{...config,demo:false}:config,before)
  if(config.website&&report.outcome==='completed'&&checked.success){
    report.risk='Six local homepage checks cover only this sample. Production security remains unverified.'
    report.support='We checked the local homepage. We cannot guarantee that a website is immune to attacks.'
  }
  if(report.outcome==='completed' && !checked.success && !checked.noTests){
    report.outcome='blocked'
    report.risk='Verification is incomplete. '+report.risk
  }
  const run={id:config.id,issueKey:config.issueKey,agent:config.agent,task:config.task,
    ...(problem?{problem:'Missing agent report'}:{}),
    started:config.started,finished:new Date().toISOString(),...report,...evidence,
    verification:checked.summary+(baseline?' Before the change, '+baseline.count:'')}
  if(run.issueKey)reportBody(run)
  const details=trace(config,before,baseline,checked,run,events)
  if(screens){
    screens.after=cancelled?{status:'cancelled'}:await capture(dir,config,'after')
    details.screenshots=screens
    progress({screenshots:screens})
  }
  save(path.join(dir,'evidence.json'),details)
  save(path.join(dir,'run.json'),run)
  progress({phase:'generating',outcome:run.outcome,verification:checked,problem})
  const audio=await render(dir,{...run,evidence:details},config.replay?{...voice,replay:true}:voice)
  if(audio)progress({audio})
  return run
}
module.exports={work,save,prepare,clean,demoTask,siteTask,verify,runtimes,claudeModel}
