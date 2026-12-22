const movie=$('movie'), canvas=$('frame')
let scenes=[], current=0, duration=0, speed=1, playing=false, active=-1, videoTimer=0

const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
function time(seconds){return Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')}
function progress(){
  if(!scenes.length)return
  $('seek').value=1000*current/(duration||1)
  $('clock').textContent=time(current>=duration?Math.round(duration):current)+' / '+time(Math.round(duration))
  const index=BriefMotion.sceneAt(scenes,current)
  if(index!==active){
    active=index
    const chosen=scenes[index].ref
    Array.from($('sources').children).forEach((b,i)=>b.classList.toggle('active',i===chosen))
  }
  if(bridge)BriefMotion.draw(canvas.getContext('2d'),{scenes,seconds:current,duration,images:sceneImages,
    opening:!playing&&current===0&&!visited.size&&{name:live.viewer.split(' ')[0],meeting,count:checks.length,
      audio:useCartesia()?(bridge.simulation?'Cartesia voice · Embedded audio':'Spoken text goes to Cartesia · Options in …'):(remoteEnabled?'Cartesia unavailable · Captions only':'Captions only')},
    sourceIds:view.sources.map(s=>s.id),audience:(bridge.simulation?'Demo · ':'')+(meeting?'Standup':live.viewer+' · '+(live.graph?.label||live.relation)),reduced:reducedMotion.matches||(!playing&&scenes[index].kind!=='interface')})
}
function showPlayer(on){
  playing=on
  $('play').replaceChildren(icon(on?'pause':'play',22))
  for(const id of ['play','stageButton'])$(id).setAttribute('aria-label',on?'Pause briefing':'Play briefing')
}
function haltVideo(){
  movie.pause()
  cancelSpeech()
  clearInterval(videoTimer)
  showPlayer(false)
}
function completeBrief(){
  haltVideo()
  current=duration;progress();showRecap()
  $('mic').classList.add('ready')
  $('voiceState').textContent='Brief complete. Ask a question or replay.'
}
function playScene(i){
  if(i>=scenes.length)return completeBrief()
  const s=scenes[i]
  const advance=()=>{
    if(pauseForCheck(i))return
    playScene(i+1)
  }
  current=s.start;showPlayer(true);progress()
  let previousTick=performance.now(),silent=false
  clearInterval(videoTimer)
  videoTimer=setInterval(()=>{
    const now=performance.now(),elapsed=(now-previousTick)*speed/1000
    previousTick=now
    if(!playing||speech?.waiting)return
    // Keep the interface on screen long enough to see the full transition
    // even when the voice clip ends in a couple of seconds.
    const audioLength=s.kind==='interface'?Math.max(s.duration,speech?.duration||0):speech?.duration
    const pos=speech?.node?s.start+(audioEngine.currentTime-speech.start)*speed*s.duration/audioLength:current+elapsed
    current=Math.min(s.start+s.duration-.01,pos)
    progress()
    if(silent&&current>=s.start+s.duration-.01)advance()
  },1000/30)
  sayText(s.say,()=>{
    if(s.kind==='interface'&&current<s.start+s.duration-.05)silent=true
    else advance()
  },()=>{
    silent=true
    if($('script').hidden&&remoteEnabled)notify('Cartesia unavailable. Showing the transcript.')
    $('script').hidden=false
    $('captions').setAttribute('aria-expanded','true')
  })
  const next=checks.find(q=>q.after===i&&!visited.has(q))
  preloadLine(next?quizSpeech(next):scenes[i+1]?.say)
}
function pauseBrief(){
  if(bridge){pauseSpeech();showPlayer(false);progress()}
  else movie.pause()
}
function startVideo(){
  if(!scenes.length||atCheck)return
  if(playing)return pauseBrief()
  if(voiceOn||answering)endVoice()
  if((duration>0&&current>=duration)||movie.ended){
    current=0
    if(!bridge)movie.currentTime=0
    resetCheck()
  }
  voiceState(speechHint)
  $('mic').classList.remove('ready')
  if(current===0&&pauseForCheck(-1))return
  if(bridge){
    if(resumeSpeech())showPlayer(true)
    else playScene(current>=duration?0:BriefMotion.sceneAt(scenes,current))
  }else{
    if(movie.ended)movie.currentTime=0
    movie.playbackRate=speed
    movie.play().catch(()=>notify('Unable to play video. Open the MP4 or select CC.'))
  }
}
movie.onloadedmetadata=()=>{if(!bridge){duration=movie.duration;progress()}}
movie.ontimeupdate=()=>{
  if(bridge||atCheck)return
  current=movie.currentTime;progress()
  if(playing)pauseForCheck(active-1)
}
movie.onpause=()=>showPlayer(false)
movie.onplay=()=>showPlayer(true)
movie.onended=completeBrief
$('play').onclick=$('stageButton').onclick=startVideo
$('rate').onclick=()=>{
  const rates=[1,1.25,1.5,.75]
  speed=rates[(rates.indexOf(speed)+1)%rates.length]
  $('rate').textContent=speed+'×'
  if(!bridge)movie.playbackRate=speed
  else if(playing){haltVideo();playScene(active)}
}
$('seek').oninput=()=>{
  if(!duration)return
  const dest=duration*Number($('seek').value)/1000
  if(!bridge){if(voiceOn||answering)endVoice();movie.currentTime=dest;return}
  const resume=playing
  endVoice();haltVideo()
  const i=BriefMotion.sceneAt(scenes,dest)
  if(dest===0)resetCheck()
  current=!resume&&scenes[i].kind==='interface'?dest:scenes[i].start
  progress()
  if(resume)startVideo()
}
$('captions').onclick=()=>{
  $('script').hidden=!$('script').hidden
  $('captions').setAttribute('aria-expanded',String(!$('script').hidden))
}
function setupPlayer(key){
  active=-1;current=0;duration=0
  movie.hidden=!!bridge;canvas.hidden=!bridge;$('download').hidden=!!bridge
  $('mic').classList.remove('ready')
  if(bridge){
    const data=generatedFor===live?{...live,storyboard:generatedBoard}:live
    scenes=(!meeting&&live.prepared?.scenes)||BriefMotion.jiraScenes(data,meeting,view.department)
    duration=scenes.at(-1).start+scenes.at(-1).duration
    view.text=scenes.map(s=>s.say).join(' ')
    $('seek').setAttribute('aria-label','Jump to briefing scene')
  }else{
    scenes=BriefMotion.demoScenes(key)
    movie.src=videos[key]
    $('download').href=movie.src
    $('download').download='AMAgent-'+key+'.mp4'
  }
  checks=(!meeting&&live?.prepared?.checks)||checkpoints(bridge?live:null,scenes,view.department,meeting)
  audioCache.clear();voiceSettings()
  resetCheck()
  $('script').textContent=view.text
  showPlayer(false);progress()
}
