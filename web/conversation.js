// One recognition turn at a time. Close the microphone before playing any reply.
const speechHint=localSpeech?'Local Whisper voice mode. Microphone audio stays on this Mac.':$('voiceState').textContent
const replyAudio=new Audio()
let voiceOn=false,answering=false,recognizer=null,session=0,restartTimer,listenTimeout
function voiceState(message){
  $('voiceState').textContent=message
  $('voiceState').classList.toggle('active',voiceOn||answering)
  $('mic').classList.toggle('on',voiceOn||answering)
  $('mic').classList.remove('ready')
  $('mic').setAttribute('aria-pressed',String(voiceOn))
  $('talkLabel').textContent=voiceOn?'End voice':answering?'Stop reply':'Talk to AMAgent'
  $('mic').setAttribute('aria-label',$('talkLabel').textContent)
}
function disconnect(){
  clearTimeout(listenTimeout)
  clearTimeout(restartTimer)
  if(recognizer){
    const r=recognizer;recognizer=null
    r.abort()
  }
}
function endVoice(message=speechHint){
  if($('send').disabled){answerRequest++;waiting(false)}
  session++
  disconnect()
  replyAudio.onended=replyAudio.onerror=null
  replyAudio.pause()
  if(answering)cancelSpeech()
  answering=voiceOn=false
  voiceState(message)
}
function endVoiceForQuestion(){
  const resume=voiceOn
  endVoice()
  voiceOn=resume
}
function readReply(text,reply){
  const resume=voiceOn
  endVoice();haltVideo()
  voiceOn=resume
  const token=session
  answering=true
  voiceState('AMAgent is speaking. The microphone is off.')
  function done(){
    if(token!==session||!answering)return
    answering=false
    if(!voiceOn)return voiceState(speechHint)
    voiceState('Ready for your next question…')
    restartTimer=setTimeout(()=>listen(token),350)
  }
  function fallback(){
    if(token!==session)return
    sayText(text,done,()=>endVoice('Audio unavailable. Your answer is in the chat.'),reply)
  }
  const clip=!bridge&&spokenReplies[text]
  if(!clip)return fallback()
  replyAudio.src=clip
  replyAudio.playbackRate=speed
  replyAudio.onended=done
  replyAudio.play().catch(fallback)
}
function acceptUtterance(finalText){
    if(/^(stop( listening)?|end (voice|chat|conversation)|goodbye|that.s all)[.!?]*$/i.test(finalText))
      return endVoice('Voice conversation ended.')
    ask(finalText)
}
function listen(token){
  if(token!==session||!voiceOn)return
  if(localSpeech)return listenLocally(token)
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
  if(!Recognition)return endVoice('Voice input needs a browser with speech recognition. Try Chrome or type your question.')
  if(document.permissionsPolicy?.allowsFeature('microphone')===false||document.featurePolicy?.allowsFeature('microphone')===false)
    return endVoice('This frame blocks microphone access. Type a question instead.')
  const r=new Recognition()
  recognizer=r;r.lang='en-US';r.interimResults=true;r.continuous=false;r.maxAlternatives=1
  const valid=()=>token===session&&recognizer===r
  let finalText=''
  r.onstart=()=>{if(valid())voiceState('Listening… Ask a question or say “stop listening”.')}
  r.onresult=e=>{
    if(!valid())return
    const result=e.results[e.resultIndex]
    const words=result[0].transcript.trim().slice(0,500)
    if(words)voiceState('Hearing “'+words+'”')
    if(result.isFinal&&words){finalText=words;r.stop()}
  }
  r.onend=()=>{
    if(!valid())return
    recognizer=null;clearTimeout(listenTimeout)
    if(!finalText)return endVoice('No question heard. Select Talk to AMAgent to try again.')
    acceptUtterance(finalText)
  }
  r.onerror=e=>{
    if(!valid())return
    const messages={'not-allowed':'Microphone permission is off. Allow it in the browser or type your question.',
      'service-not-allowed':'Voice recognition is blocked here. Type your question instead.',
      'no-speech':'No speech detected. Select Talk to AMAgent to try again.',
      'audio-capture':'No microphone available. Check your input device.',
      network:'The browser speech service is offline. Type a question or retry when connected.'}
    endVoice(messages[e.error]||'Voice input stopped. Type a question or try again.')
  }
  try{
    voiceState('Starting microphone…')
    listenTimeout=setTimeout(()=>{if(valid())endVoice('Voice mode timed out. Select Talk to AMAgent to restart.')},30000)
    r.start()
  }catch{endVoice('Microphone unavailable. Type your question instead.')}
}
$('mic').onclick=()=>{
  if(answering||voiceOn)return endVoice('Voice conversation ended.')
  if(atCheck)stopQuestion()
  haltVideo();voiceOn=true;listen(++session)
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&(voiceOn||answering))endVoice('Voice paused while the tab was hidden.')
})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(voiceOn||answering))endVoice()})
