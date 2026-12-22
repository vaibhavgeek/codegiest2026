const {spawnSync}=require('node:child_process')
const {existsSync}=require('node:fs')
const path=require('node:path')

function environment(workspace){
  const inspect=args=>{
    const result=spawnSync('git',['--no-optional-locks','-c','core.fsmonitor=false',...args],
      {cwd:workspace,timeout:3500,encoding:'utf8',env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}})
    return result.status===0?result.stdout.trim():null
  }
  const head=inspect(['rev-parse','--short=12','HEAD'])
  const dirty=head?inspect(['status','--porcelain','--untracked-files=normal']):null
  const branch=head?inspect(['branch','--show-current']):null
  const ref=branch&&/^[\w/.-]{1,80}$/.test(branch)&&!/(token|password|secret|sk_|ghp_|ABSK|ATOA)/i.test(branch)?branch:'unavailable'
  return {observed:new Date().toISOString(),node:process.version,platform:process.platform,arch:process.arch,
    head:head&&/^[a-f0-9]{12,40}$/.test(head)?head:'unavailable',branch:ref,
    tree:dirty===null?'unavailable':dirty?'modified':'clean'}
}
function trace(config,before,baseline,checked,run,events){
  const steps=[config.agent+' started at '+run.started]
  if(baseline)steps.push('Baseline · '+baseline.count)
  steps.push(...events.slice(0,18))
  if(config.completedWork?.steps)steps.push(...config.completedWork.steps.map(s=>'Reported by coding agent · '+s))
  steps.push('Changes · '+run.files,'Verification · '+checked.summary,'Result · '+run.outcome+' at '+run.finished)
  return {version:1,id:run.id,exercise:config.website?'website':config.demo?'checkout':'project',steps,base:before.revision?.slice(0,12)||'unavailable',
    session:{runtime:config.completedWork?'external':config.runtime||'unknown',
      mode:config.replay?'replay':config.completedWork?'existing work':'coding',
      verification:checked.summary,baseline:baseline?.summary||null,exit:checked.exit??null},
    tests:config.demo?checked.tests||[]:[],failedBefore:config.demo?baseline?.failed||[]:[],
    environment:environment(config.workspace)}
}
// Retain event types and statuses only. Never persist raw tool inputs, output, or model reasoning.
function eventStream(steps){
  let leftover=''
  return chunk=>{
    const lines=(leftover+chunk).split('\n')
    leftover=lines.pop().slice(-262144)
    for(const line of lines){
      if(steps.length>=18)break
      let e
      try{e=JSON.parse(line)}catch{continue}
      if(e.type==='item.completed'&&e.item?.type==='command_execution'){
        const result=Number.isInteger(e.item.exit_code)?'exit '+e.item.exit_code:'exit unknown'
        steps.push((/\bnode --test\b/.test(e.item.command)?'Node test command':'Workspace command')+' · '+result)
      }
      if(e.type==='item.completed'&&e.item?.type==='file_change')steps.push('File edit recorded')
      if(e.type==='assistant'&&Array.isArray(e.message?.content)){
        for(const tool of e.message.content){
          if(steps.length<18&&tool.type==='tool_use'&&['Read','Glob','Grep','Edit','Write','Bash'].includes(tool.name))
            steps.push('Tool invoked · '+tool.name)
        }
      }
    }
  }
}
function current(config){
  if(!existsSync(path.join(config.workspace,'.git')))return null
  return environment(config.workspace)
}
module.exports={environment,trace,eventStream,current}
