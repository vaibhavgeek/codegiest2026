// One utterance at a time. A screen change cancels even a pending audio request.
let speech=null, audioEngine, remoteEnabled=true, audioCache=new Map()
function useCartesia(){
  return remoteEnabled&&!!(bridge?.simulation?bridge.dynamicVoice||Object.keys(demoClips).length:live?.cartesia)
}
function voiceSettings(){
  const b=$('voiceChoice')
  b.hidden=!(bridge?.simulation?bridge.dynamicVoice||Object.keys(demoClips).length:live?.cartesia)
  b.setAttribute('aria-pressed',String(remoteEnabled))
  b.textContent=remoteEnabled?'Cartesia voice on':'Cartesia voice off'
  $('privacy').hidden=!bridge
  $('privacy').textContent=b.hidden?'Cartesia audio is unavailable. This briefing uses captions.':bridge?.simulation?'Cartesia audio is embedded in this file.':
    'Playing with Cartesia sends spoken text, including names and report excerpts, to Cartesia. Turn it off for captions only.'
  if(bridge?.dynamicVoice)$('privacy').textContent='Answers can use Cartesia. Prerecorded scenes use embedded audio when available.'
  $('stageButton').title=useCartesia()?'Play with Cartesia':bridge?'Play with captions':'Play interactive brief'
}
$('voiceChoice').onclick=()=>{
  haltVideo();endVoice()
  remoteEnabled=!remoteEnabled
  voiceSettings();progress()
}
function getAudio(text,reply){
  if(!useCartesia()||text.length>600)return
  if(reply?.clip)return Promise.resolve(reply.clip)
  if(audioCache.has(text))return audioCache.get(text)
  if(bridge.simulation&&!Object.hasOwn(demoClips,text))return
  const clipTag=typeof generatedBoard!=='undefined'&&generatedBoard?
    Object.values(generatedBoard).find(line=>line.say===text)?.clipTag:undefined
  const call=bridge.simulation?Promise.resolve({mp3:demoClips[text]}):
    bridge.invoke('narrate',{text,reply,meeting,updated:live.updated,clipTag})
  const result=call.then(r=>r?.mp3||null).catch(()=>null).then(mp3=>{
    if(!mp3&&audioCache.get(text)===result)audioCache.delete(text)
    return mp3
  })
  if(audioCache.size>=28)audioCache.delete(audioCache.keys().next().value)
  audioCache.set(text,result)
  return result
}
function preloadLine(text){
  if(text&&window.AudioContext&&useCartesia())getAudio(text)
}
function cancelSpeech(){
  const s=speech
  if(!s)return
  speech=null
  clearTimeout(s.timeout)
  if(s.node){s.node.onended=null;s.node.stop()}
}
function pauseSpeech(){
  if(!speech)return
  speech.paused=true
  if(speech.node)audioEngine.suspend().catch(()=>{})
}
function resumeSpeech(){
  if(!speech?.paused)return false
  speech.paused=false
  if(speech.node)audioEngine.resume().catch(()=>{})
  if(speech.pending){const fn=speech.pending;speech.pending=null;fn()}
  return true
}
function sayText(text,done,fail,reply){
  cancelSpeech()
  const s=speech={paused:false,waiting:true}
  function finish(ok){
    if(speech!==s)return
    if(s.paused){s.pending=()=>finish(ok);return}
    clearTimeout(s.timeout)
    speech=null
    if(ok)done()
    else fail()
  }
  if(!window.AudioContext||!useCartesia())return finish(false)
  const request=getAudio(text,reply)
  if(!request)return finish(false)
  async function playClip(){
    audioEngine??=new AudioContext()
    const [mp3]=await Promise.all([request,audioEngine.resume()])
    if(!mp3)throw Error()
    if(speech!==s)return
    const bytes=Uint8Array.from(atob(mp3),c=>c.charCodeAt(0))
    const buffer=await audioEngine.decodeAudioData(bytes.buffer)
    if(speech!==s||s.expired)return
    function start(){
      if(speech!==s)return
      const node=s.node=audioEngine.createBufferSource()
      node.buffer=buffer
      node.playbackRate.value=speed
      node.connect(audioEngine.destination)
      node.onended=()=>finish(true)
      s.waiting=false
      s.start=audioEngine.currentTime;s.duration=buffer.duration
      node.start()
    }
    clearTimeout(s.timeout)
    if(s.paused)s.pending=start
    else start()
  }
  function unavailable(){
    if(speech!==s||s.node)return
    s.expired=true
    finish(false)
  }
  s.timeout=setTimeout(unavailable,10500)
  playClip().catch(unavailable)
}
