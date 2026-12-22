const $=id=>document.getElementById(id)
const icons={
  more:'M4 12h.15M12 12h.15M20 12h.15',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  logo:'M3 11v3m4-7v11m5-15v18m5-15v11m4-7v3',
  layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  users:'M16 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 1 0 0 7M16 4a3.3 3.3 0 0 1 0 6.4M18 14a4 4 0 0 1 3 4v2',
  down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3',
  arrow:'M12 20V4m-7 7 7-7 7 7',close:'M6 6l12 12M18 6 6 18',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  flag:'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  test:'M20 11v1a8.5 8.5 0 1 1-6-8.1M9 11l3 3 9-10',
  jira:'M12 3h9v9M7 8h9v9M3 13h8v8',
  branch:'M6 4v11m0 6a3 3 0 1 0 0-6 3 3 0 1 0 0 6M18 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6M6 15c8 0 12-1 12-6',
  chat:'M21 12a9 9 0 1 0-17 4l-1 5 5-1a9 9 0 0 0 13-8',
  play:'M7 4 20 12 7 20Z',pause:'M6 5h4v14H6zm8 0h4v14h-4z',
  volume:'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12'
}
function icon(name,size=18){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path=document.createElementNS(svg.namespaceURI,'path')
  for(const [key,val] of Object.entries({width:size,height:size,viewBox:'0 0 24 24',fill:['play','pause'].includes(name)?'currentColor':'none',stroke:'currentColor','stroke-width':name==='more'?4:1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true})) svg.setAttribute(key,val)
  path.setAttribute('d',icons[name]);svg.append(path);return svg
}
function el(tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text)node.textContent=text
  return node
}
function button(cls,text,fn){
  const b=el('button',cls,text);b.type='button';b.onclick=fn;return b
}
document.querySelectorAll('[data-icon]').forEach(i=>i.append(icon(i.dataset.icon)))
let role='engineering', meeting=false, live, view, previous='', toastTimer
let department=''
function notify(text){
  $('toast').textContent=text;$('toast').hidden=false
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3700)
}
function refs(parent,list){
  for(const i of list)parent.append(button('ref',view.sources[i].id,()=>details(view.sources[i])))
}
function details(item){
  if(atCheck)stopQuestion()
  if(playing)pauseBrief()
  if(answering||voiceOn)endVoice()
  $('label').textContent=item.type+' · '+item.id
  $('sourceTitle').textContent=item.title
  $('detail').textContent=item.detail
  $('meta').textContent=item.meta
  $('related').replaceChildren()
  if(item.refs)refs($('related'),item.refs)
  if(item.path&&bridge?.router)$('related').append(button('outline','Open in '+(item.path.startsWith('/')?'Jira':item.type),()=>bridge.router.open(item.path)))
  if(!$('dialog').open)$('dialog').showModal()
}
$('close').onclick=()=>$('dialog').close()
let answerRequest=0,thread=null
const connected=()=>!!(live?.run&&bridge&&(!bridge.simulation||bridge.connected))
function waiting(on){
  $('send').disabled=on
  $('question').readOnly=on
  $('form').setAttribute('aria-busy',String(on))
  if(on)$('voiceState').textContent='Checking this run with Claude Sonnet 5.6…'
}
// A downloaded copy has no credentials or network bridge. Only the private
// loopback console can attach the report to its authenticated MCP session.
if(bridge?.runPreview&&window.parent!==window&&location.href==='about:srcdoc'){
  const pending=new Map()
  let seq=0,origin
  window.addEventListener('message',event=>{
    const m=event.data
    if(event.source!==window.parent||!/^http:\/\/127\.0\.0\.1:\d+$/.test(event.origin)||!live?.run||m?.id!==live.run.id)return
    if(m.kind==='sonnet-ready'&&!origin){
      origin=event.origin
      bridge.connected=true
      bridge.dynamicVoice=!!m.voice
      bridge.invoke=async(name,params)=>{
        if(name!=='ask')throw Error('Unavailable')
        return new Promise(resolve=>{
          const i=++seq
          const timer=setTimeout(()=>{pending.delete(i);resolve({error:'model'})},32000)
          pending.set(i,r=>{clearTimeout(timer);resolve(r)})
          window.parent.postMessage({...params,seq:i,kind:'ask-run'},origin)
        })
      }
      render()
    }else if(m.kind==='answer-run'&&event.origin===origin){
      pending.get(m.seq)?.(m.result)
      pending.delete(m.seq)
    }
  })
}
let imageRequest=0,sceneImages={}
async function showImages(){
  const ticket=++imageRequest,run=live?.run
  sceneImages={}
  const info=run?.evidence?.screenshots
  $('comparison').hidden=!info
  $('comparison').open=false
  $('captures').replaceChildren()
  if(!info)return
  let images=live.screenshots||{}
  if(!bridge.simulation&&Object.values(info).some(item=>item?.status==='captured')){
    $('captures').textContent='Loading screenshots…'
    try{images=await bridge.invoke('screenshots',{id:run.id,commentId:run.commentId})}
    catch{images={}}
  }
  if(ticket!==imageRequest)return
  $('captures').replaceChildren()
  for(const phase of ['before','after']){
    const label=phase==='before'?'Before':'After'
    const box=el('figure')
    box.append(el('figcaption','',label))
    if(images[phase]){
      const image=el('img')
      image.alt=label+' the change to '+run.task.slice(0,80)
      image.onload=()=>{
        if(ticket!==imageRequest||live?.run!==run)return
        sceneImages[phase]=image
        if(scenes[active]?.kind==='interface')progress()
      }
      image.src='data:image/jpeg;base64,'+images[phase]
      box.append(image)
    }else{
      const status=info[phase]?.status
      box.append(el('p','',status&&status!=='captured'?status:'Screenshot unavailable'))
    }
    $('captures').append(box)
  }
}
$('forMe').onclick=()=>{if(meeting){meeting=false;render()}}
$('forMeeting').onclick=()=>{if(!meeting){meeting=true;render()}}
let generatedFor=null,generatedBoard=null,generatingFor=null
$('createVideo').onclick=async()=>{
  const data=live
  if(!data?.run||bridge.simulation||generatingFor)return
  const button=$('createVideo')
  generatingFor=data
  button.disabled=true
  button.textContent='Creating video…'
  try{
    const result=await bridge.invoke('storyboard',{id:data.run.id,commentId:data.run.commentId,updated:data.updated})
    if(live!==data)return
    if(result.error==='stale')return notify('This report changed. Refresh the brief.')
    if(result.id!==data.run.id||!result.storyboard)throw Error()
    generatedFor=data
    generatedBoard=result.storyboard
    // Keep the viewer's conversation. Only the narrated timeline changes.
    endVoice();haltVideo();closeAnswer();setupPlayer(meeting?'meeting':role)
    notify('Sonnet video ready. Press play.')
  }catch{
    if(live===data)notify('Sonnet is unavailable. You can play the recorded brief or retry.')
  }finally{
    generatingFor=null
    button.disabled=generatedFor===live
    button.textContent=button.disabled?'Sonnet video ready':'Create video with Sonnet'
  }
}
function closeAnswer(){
  answerRequest++
  waiting(false)
  $('answerCard').hidden=true
  $('briefingHero').hidden=false
}
$('backToBrief').onclick=()=>{endVoice();closeAnswer();$('question').focus()}
function showAnswer(question,result){
  const run=live.run,e=run.evidence
  const trace=result.model?result.panel==='trace':/trace|timeline|commands?|tool calls?|what steps|execution steps/i.test(question)
  const workspace=result.model?result.panel==='workspace':/environment|workspace|branch|working tree|node version|runtime|\bhead\b/i.test(question)
  const checks=result.model?result.panel==='tests':/check|test|fail|hack|secur|safe|harden|polic|header/i.test(question)
  const target=$('answerEvidence')
  target.replaceChildren()
  $('briefingHero').hidden=true
  $('answerCard').hidden=false
  $('answerSource').textContent=(result.model||'AMAgent')+' · '+live.key+' · '+run.id.slice(0,8)
  $('answerHeading').textContent=result.title||question
  $('answerText').textContent=!result.model&&e&&(trace||workspace||result.text.startsWith('Failed before the fix'))?shortReply(result):result.text
  const row=(label,value,kind='')=>{
    const line=el('div','answerRow '+kind)
    line.append(el('span','',label),el('strong','',value))
    target.append(line)
  }
  for(const item of result.rows||[])row(item.label,item.value)
  if(result.panel==='screenshots'&&e?.screenshots)$('comparison').open=true
  if(trace&&e){
    e.steps.forEach((step,i)=>row(String(i+1).padStart(2,'0'),step))
  }else if(workspace&&e){
    const env=e.environment
    row('Runtime',env.platform+' · '+env.arch+' · Node '+env.node)
    row('Branch',env.branch+' · '+env.tree)
    row('Revision',e.base+' → '+env.head)
    row('Observed',env.observed)
  }else if(!result.model||checks){
    const counts=[...run.verification.matchAll(/(\d+) of (\d+) tests passed/g)]
    if(counts.length){
      const bar=el('div','answerMetrics')
      for(const [i,match] of counts.entries()){
        const metric=el('div','answerMetric')
        metric.append(el('span','',i?'Before':'After'),el('b','',match[1]+' / '+match[2]))
        bar.prepend(metric)
      }
      target.append(bar)
    }
    if(checks&&e?.tests.length){
      for(const name of e.tests){
        const previouslyFailed=e.failedBefore.includes(name)
        const label=run.outcome==='completed'?(previouslyFailed?'Fixed':'Passed'):(previouslyFailed?'Failed before':'Checked')
        row(label,name)
      }
    }else{
      row('Files',run.files)
      row('Revision',run.revision)
      if(!result.text.includes(run.risk))row('Still open',run.risk)
    }
  }
  $('answerRefs').replaceChildren()
  refs($('answerRefs'),result.refs)
}
function clearChat(){
  closeAnswer()
  $('answerHeading').textContent=$('answerText').textContent=''
  $('answerEvidence').replaceChildren()
  $('answerRefs').replaceChildren()
  thread=null;previous='';$('chat').replaceChildren();$('clear').hidden=true;$('question').value=''
}
$('clear').onclick=()=>{endVoice();clearChat()}
async function ask(text){
  text=text.trim()
  if(!text||$('send').disabled)return
  if(/^(quiz me|start (?:the )?quiz|restart (?:the )?(?:brief|quiz))[.!? ]*$/i.test(text)){
    closeAnswer();endVoice();haltVideo();resetCheck()
    current=0
    if(!bridge)movie.currentTime=0
    $('question').value=''
    pauseForCheck(-1)
    return
  }
  if(atCheck&&answerByVoice(text))return
  if(atCheck)stopQuestion()
  if(playing)pauseBrief()
  const request=++answerRequest
  let generated,clip
  if(connected()){
    if(useCartesia()&&window.AudioContext){
      audioEngine??=new AudioContext()
      audioEngine.resume().catch(()=>{})
    }
    const before=live
    if(answering||voiceOn)endVoiceForQuestion()
    waiting(true)
    try{
      const result=await bridge.invoke('ask',{id:live.run.id,commentId:live.run.commentId,updated:live.updated,
        question:text,meeting,thread,scene:active,voice:useCartesia(),...(bridge.simulation?{team:live.graph?.department}:{})})
      if(request!==answerRequest||live!==before)return
      if(result.error||result.id!==live.run.id||!result.answer){
        const message={configuration:'Sonnet is not configured. Ask the app owner to enable Bedrock.',
          stale:'This run changed or is no longer visible. Refresh the brief before asking again.',
          access:'Check Sonnet 5.6 access and the global profile with npm run sonnet:check on the server.'}
        endVoice(message[result.error]||'Sonnet could not answer. Your question is saved here for a retry.')
        return
      }
      generated=result.answer
      thread=result.thread
      clip=result.mp3
      voiceState(clip?speechHint:useCartesia()?'Cartesia unavailable. Your answer is on screen.':speechHint)
    }catch{
      if(request===answerRequest)endVoice('Could not load this run or reach Sonnet. Check your access and retry.')
      return
    }finally{if(request===answerRequest)waiting(false)}
  }
  const referenced=/^(?:explain (?:this|that)(?: scene)?|what am i looking at|what does (?:this|that) mean|where did that come from|show me (?:the )?(?:source|evidence))[?.! ]*$/i.test(text)
  const ref=atCheck?check.ref:scenes[active]?.ref
  const result=generated||(referenced&&view.sources[ref]
    ?{text:bridge&&ref===0?live.summary+'. Current status, '+live.status+'.':view.sources[ref].detail,refs:[ref]}
    :bridge?liveAnswer(text,live,previous,view.department):answer(text,meeting?'meeting':role,previous))
  const prior=previous
  const reply={question:text,prior,clip}
  previous=text
  const msg=el('div','message',result.text)
  msg.append(el('br'));refs(msg,result.refs)
  if(live?.run)showAnswer(text,result)
  let spoken=live?.run?shortReply(result):result.text
  if(!generated&&bridge?.simulation&&!Object.hasOwn(demoClips,spoken)){
    if(Object.hasOwn(demoClips,result.text))spoken=result.text
    else if(live?.run)spoken='I’ve put the details and the source on screen.'
  }
  const playable=generated?!!clip:bridge?useCartesia()&&(!bridge.simulation||Object.hasOwn(demoClips,spoken)):spokenReplies[spoken]
  if(playable){
    const read=button('ref','Read aloud',()=>readReply(spoken,reply))
    read.prepend(icon('volume',14));msg.append(read)
  }
  const context=ref===undefined?'':view.sources[ref]?.id
  if(!generated&&bridge?.rovo)msg.append(button('ref','Ask in Rovo',async()=>{
    haltVideo();endVoice()
    const focus=meeting?'standup':'personal'
    const prompt='Read '+live.key+' again for a '+focus+' briefing.'+
      (context?' The viewer was looking at '+context+'.':'')+
      (prior?' Previous question: '+prior:'')+' Question: '+text
    try{await bridge.rovo.open({type:'forge',agentName:'AMAgent',agentKey:'amagent',prompt})}
    catch{notify('Open AMAgent from Ask Rovo in Jira and ask about '+live.key+'.')}
  }))
  $('chat').append(el('div','message query',text),msg);$('chat').scrollTop=$('chat').scrollHeight
  $('question').value='';$('clear').hidden=false
  if(generated&&!clip&&voiceOn)endVoice('Audio unavailable. Your answer is on screen.')
  else if(voiceOn||(live?.run&&playable))readReply(spoken,reply)
  else if(answering)endVoice()
}
$('form').onsubmit=e=>{e.preventDefault();ask($('question').value)}
function menu(open){
  $('options').hidden=!open;$('more').setAttribute('aria-expanded',String(open))
}
$('more').onclick=()=>menu($('options').hidden)
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('dialog').open)menu(false)})
$('meeting').onclick=()=>{meeting=!meeting;render()}
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(view.topic+'\n'+view.text+'\n'+view.sources.map(s=>s.id).join(' · '));notify('Briefing copied')}
  catch{$('script').hidden=false;$('captions').setAttribute('aria-expanded','true');const range=document.createRange();range.selectNodeContents($('script'));window.getSelection().removeAllRanges();window.getSelection().addRange(range);notify('Briefing selected. Use your keyboard to copy.')}
}
function render(){
  endVoice();haltVideo();menu(false);clearChat()
  const key=meeting?'meeting':role
  view=bridge?liveView(live,meeting):{topic:'Checkout reliability',text:scripts[key],sources:evidence}
  department=view.department?.name||''
  $('meeting').textContent=meeting?'Exit meeting':'Meeting mode'
  $('meeting').setAttribute('aria-pressed',String(meeting))
  $('why').textContent=!bridge?'Recorded example · Fictional reports':meeting?'Shared standup · Only sources you can see are included.':
    (bridge.runPreview?'Local run · Simulated viewer · ':bridge.simulation?'Simulated data · ':'')+personalReason(live)
  $('sources').replaceChildren()
  refs($('sources'),view.sources.map((_,i)=>i))
  for(const b of $('teams').children)b.setAttribute('aria-pressed',String(!meeting&&b.dataset.team===role))
  $('app').hidden=false
  $('loading').hidden=true
  $('audienceBar').hidden=!live?.run
  if(generatedFor!==live){generatedBoard=null;generatedFor=null}
  $('createVideo').hidden=!live?.run||!live.sonnet||bridge.simulation
  $('createVideo').disabled=!!generatingFor||generatedFor===live
  $('createVideo').textContent=generatingFor?'Creating video…':generatedFor===live?'Sonnet video ready':'Create video with Sonnet'
  $('forMe').setAttribute('aria-pressed',String(!meeting))
  $('forMeeting').setAttribute('aria-pressed',String(meeting))
  $('audienceName').textContent=live?.run?(meeting?'Shared facts':live.viewer+' · '+(live.graph?.department||live.relation)):''
  $('meeting').hidden=!!live?.run
  $('conversationInfo').hidden=!live?.run
  $('conversationInfo').textContent=live?.sonnet===false?'Claude Sonnet 5.6 needs a Bedrock credential. Ask the app owner to configure it.':connected()?'Claude Sonnet 5.6 · Amazon Bedrock may process questions and run evidence worldwide.':'Offline preview · Answers use the saved report.'
  setupPlayer(key)
  showImages()
}
function updateBrief(data){
  const draft=$('question').value
  if($('dialog').open)$('dialog').close()
  live=data
  render()
  $('question').value=draft
  notify(data.run?data.run.agent+' · '+data.run.outcome+'. Your new briefing is ready.':'Brief updated. Play it to hear the new report.')
}
let refreshing=false,lastSync=0
async function refreshIssue(manual=false){
  const busy=()=>!!generatingFor||$('send').disabled||!!thread||document.hidden||playing||voiceOn||answering||atCheck||$('dialog').open
  if(refreshing||(!manual&&busy()))return
  refreshing=true
  $('refresh').disabled=true;$('refresh').textContent='Checking…'
  try{
    // Poll only the issue timestamp between full permission-filtered reads.
    if(!manual&&Date.now()-lastSync<120000){
      const stamp=await bridge.invoke('updated')
      if(stamp.key===live.key&&stamp.updated===live.updated)return
    }
    const next=await bridge.invoke('briefing')
    if(!manual&&busy())return
    lastSync=Date.now()
    if(JSON.stringify(next)!==JSON.stringify(live))updateBrief(next)
    else if(manual)notify('Your brief is current.')
    $('notice').hidden=true
  }catch{
    $('notice').hidden=false
    $('notice').textContent='Showing an earlier brief. Open details and select Refresh to retry.'
  }finally{
    refreshing=false;$('refresh').disabled=false;$('refresh').textContent='Refresh'
  }
}
function setupSamples(){
  document.body.classList.add('sample')
  $('demoOptions').hidden=false
  $('refresh').hidden=true
  for(const team of ['Engineering','Product','Support']){
    const b=button('',team,()=>{
      role=team.toLowerCase();meeting=false
      if(bridge?.simulation)live=bridge.preview(team)
      render()
    })
    b.dataset.team=team.toLowerCase()
    $('teams').append(b)
  }
  if(bridge?.simulation)bridge.start()
}
async function init(){
  if(bridge){
    try{live=await bridge.invoke('briefing')}
    catch{
      $('loading').textContent='Unable to read this issue. Check Jira access and app consent.'
      $('loading').append(button('','Retry',()=>location.reload()));return
    }
  }
  if(!bridge||bridge.simulation)setupSamples()
  else{
    lastSync=Date.now()
    $('refresh').onclick=()=>refreshIssue(true)
    setInterval(()=>refreshIssue(),15000)
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshIssue()})
  }
  render()
}
