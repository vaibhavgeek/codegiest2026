// This page is a client of the same MCP tools as an editor or desktop agent.
const $=id=>document.getElementById(id)
const token=location.hash.slice(1)||sessionStorage.getItem('amagent')
if(location.hash){
  history.replaceState(null,'',location.pathname)
  sessionStorage.setItem('amagent',token)
}
let seq=0,version='2025-11-25',selected,timer,loaded,download,publishIssue,jiraProject,voice,projectVoice,agentName='Codex'
const defaultTask=$('task').value
async function rpc(method,params,notify=false){
  const res=await fetch('/mcp',{method:'POST',headers:{
    'Content-Type':'application/json',Accept:'application/json, text/event-stream',
    Authorization:'Bearer '+token,'MCP-Protocol-Version':version
  },body:JSON.stringify({jsonrpc:'2.0',method,params,...(notify?{}:{id:++seq})})})
  if(res.status===401)throw Error('Open the private console link from your terminal.')
  if(!res.ok)throw Error('MCP request failed ('+res.status+'). Refresh to reconnect.')
  if(notify)return
  const {result,error}=await res.json()
  if(error||result.isError)throw Error(error?.message||result.content[0].text)
  return result
}
async function call(name,args={}){
  return (await rpc('tools/call',{name,arguments:args})).structuredContent
}
function fail(error){
  $('error').hidden=false
  $('error').textContent=error.message
}
function setup(){
  const mode=$('target').value,replay=mode==='replay'
  $('task').readOnly=replay
  $('delivery').hidden=replay||(!jiraProject&&(!publishIssue||$('issue').value.toUpperCase()!==publishIssue))
  if($('delivery').hidden)$('publish').checked=false
  $('hint').textContent=replay?'Reapply the previous fix and rerun five tests locally. No model call.':
    (mode==='project'?agentName+' can edit your configured project. ':agentName+(mode==='website'?' edits the local sample homepage. ':' edits a fresh checkout. '))+
    ($('publish').checked?'The final report will be posted to Jira.':'The report stays local.')
  if(mode==='project'?projectVoice:voice)$('hint').textContent+=' New narration text goes to Cartesia.'
  else $('hint').textContent+=replay?' Uses saved Cartesia clips when available.':' Captions only.'
  $('start').textContent=replay?'Run replay':'Start task'
}
$('target').onchange=()=>{
  $('task').value=$('target').value==='website'?'Hi, can you ensure that the website cannot be hacked and post the update when done with the same':$('target').value==='project'?'':defaultTask
  $('publish').checked=false
  setup()
}
$('issue').oninput=$('publish').onchange=setup
async function recent(){
  const data=await call('list_tasks')
  if(data.project&&!$('target').querySelector('[value=project]'))
    $('target').add(new Option('Project · '+data.project,'project'))
  voice=data.voice
  agentName=data.agent==='claude'?'Claude Code (Opus 5.6)':'Codex'
  const live=$('target').querySelector('[value=checkout]')
  if(live)live.textContent='Checkout demo · '+agentName
  projectVoice=data.projectVoice
  publishIssue=data.publishIssue
  jiraProject=data.jiraProject
  $('destination').textContent=jiraProject||publishIssue
  setup()
  $('history').replaceChildren()
  if(!data.runs.length)$('history').textContent='No runs yet.'
  for(const run of data.runs){
    const b=document.createElement('button'),stamp=document.createElement('time'),status=document.createElement('span')
    b.className='entry'
    b.textContent=(run.issueKey||'New issue preview')+' · '+run.agent+' · '+run.id.slice(0,8)
    stamp.textContent=new Date(run.started).toLocaleString()
    status.textContent=run.outcome||run.phase
    b.append(stamp,status)
    b.setAttribute('aria-current',String(selected===run.id))
    b.onclick=()=>select(run.id)
    $('history').append(b)
  }
}
function select(id){
  clearTimeout(timer)
  selected=id
  loaded=null
  $('error').hidden=$('results').hidden=$('cancel').hidden=$('problem').hidden=true
  $('current').hidden=$('new').hidden=!id
  $('launch').hidden=!!id
  $('title').textContent='Checking task…'
  $('phase').textContent=$('identity').textContent=''
  $('player').removeAttribute('srcdoc')
  if(download)URL.revokeObjectURL(download)
  if(id)poll(id).catch(fail)
  recent().catch(fail)
}
async function poll(id){
  const s=await call('task_status',{id})
  if(selected!==id)return
  $('title').textContent=(s.issueKey||'New issue preview')+' · '+s.agent
  $('identity').textContent='Run '+id
  $('cancel').hidden=!['starting','running'].includes(s.phase)
  $('phase').className=['failed','cancelled','blocked'].includes(s.outcome)||s.error||s.phase==='interrupted'?'warn':''
  $('phase').textContent=[s.outcome,s.phase,s.phase==='ready'&&s.handoffAction?'Jira preview · '+s.handoffAction:'',s.baseline?'Before · '+s.baseline.count:'',s.verification?.count?'After · '+s.verification.count:''].filter(Boolean).join('   /   ')
  const warnings=[s.problem,s.error,s.audio?.warning].filter(Boolean)
  $('problem').hidden=!warnings.length
  $('problem').textContent=warnings.join(' ')
  if(s.audio)$('phase').textContent+=' / Cartesia · '+s.audio.embedded+'/'+s.audio.total+' clips'
  $('jira').hidden=!s.url
  if(s.url)$('jira').href=s.url
  if(s.reportReady&&loaded!==id){
    const [{run,sonnet},{contents}]=await Promise.all([call('get_report',{id}),rpc('resources/read',{uri:s.resourceUri})])
    if(selected!==id)return
    loaded=id
    $('change').textContent=run.change+' '+run.risk
    $('revision').textContent=run.files+' · '+run.revision
    download=URL.createObjectURL(new Blob([contents[0].text],{type:'text/html'}))
    $('download').href=download
    $('download').download=(run.issueKey||'New issue preview')+'-'+id+'.html'
    $('results').hidden=false
    $('player').onload=()=>{
      if(sonnet&&selected===id)$('player').contentWindow.postMessage({kind:'sonnet-ready',id,voice:voice&&(projectVoice||run.evidence?.exercise!=='project')},'*')
    }
    $('player').srcdoc=contents[0].text
  }
  if(['starting','running','verifying','generating','publishing'].includes(s.phase))
    timer=setTimeout(()=>poll(id).catch(fail),1500)
  else await recent()
}
$('launch').onsubmit=async event=>{
  event.preventDefault()
  $('start').disabled=true
  $('error').hidden=true
  try{
    const target=$('target').value
    const job=await call('start_task',{target,issueKey:$('issue').value||undefined,
      ...(target==='replay'?{}:{task:$('task').value}),publish:$('publish').checked})
    $('publish').checked=false
    if(job.started===false)throw Error(job.jiraLogin.message)
    select(job.id)
  }catch(error){fail(error)}finally{$('start').disabled=false}
}
$('new').onclick=()=>select(null)
$('refresh').onclick=()=>selected?select(selected):recent().catch(fail)
$('cancel').onclick=async()=>{
  try{
    $('cancel').disabled=true
    await call('cancel_task',{id:selected})
    $('phase').textContent='Cancellation requested…'
  }catch(error){fail(error)}finally{$('cancel').disabled=false}
}
async function connect(){
  version=(await rpc('initialize',{protocolVersion:version,clientInfo:{name:'AMAgent console',version:'1.0.0'},capabilities:{}})).protocolVersion
  await rpc('notifications/initialized',{},true)
  await recent()
  $('connection').textContent='●  MCP connected'
  $('start').disabled=false
}
connect().catch(e=>{$('connection').textContent='Disconnected';fail(e)})

// The sandboxed iframe receives only a response, never the console bearer.
window.addEventListener('message',async event=>{
  const m=event.data
  if(event.origin!=='null'||event.source!==$('player').contentWindow||!selected||m?.kind!=='ask-run'||
    selected!==loaded||m.id!==loaded||typeof m.question!=='string')return
  const {id,question,team,voice,thread,meeting,scene,seq}=m
  let result
  try{
    result=await call('ask_report',{id,question,team,voice,thread,meeting,scene})
    result.answer=result.visual
  }catch{result={error:'model'}}
  if(selected===id&&loaded===id)event.source.postMessage({kind:'answer-run',id,seq,result},'*')
})
