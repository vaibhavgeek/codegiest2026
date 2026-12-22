const localSpeech=(!bridge||bridge.simulation)&&location.origin==='http://127.0.0.1:4389'
async function listenLocally(token){
  let stream,context,record,monitor
  const cancel=new AbortController()
  const close=()=>{
    clearInterval(monitor)
    if(record?.state==='recording')record.stop()
    stream?.getTracks().forEach(track=>track.stop())
    if(context&&context.state!=='closed')context.close()
  }
  const currentTurn=()=>session===token&&voiceOn&&!cancel.signal.aborted
  recognizer={abort:()=>{cancel.abort();close()}}
  voiceState('Starting the local microphone…')
  try{
    context=new AudioContext()
    await context.resume()
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
    if(!currentTurn()){close();return}
    const meter=context.createAnalyser()
    meter.fftSize=1024
    context.createMediaStreamSource(stream).connect(meter)
    const samples=new Float32Array(meter.fftSize),chunks=[]
    record=new MediaRecorder(stream)
    record.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
    let started=performance.now(),lastSound=started,voiced=0
    record.onstop=async()=>{
      close()
      if(!currentTurn())return
      if(voiced<3)return endVoice('No question heard. Select Talk to AMAgent to try again.')
      voiceState('Transcribing on this Mac…')
      try{
        const res=await fetch('/transcribe',{method:'POST',signal:cancel.signal,body:new Blob(chunks,{type:record.mimeType})})
        if(!res.ok)throw new Error('Transcription failed')
        const words=(await res.text()).trim()
        if(!currentTurn())return
        if(!words)return endVoice('No question heard. Select Talk to AMAgent to try again.')
        recognizer=null
        acceptUtterance(words)
      }catch{if(currentTurn())endVoice('Local transcription failed. Type your question or try again.')}
    }
    record.onerror=()=>{if(currentTurn())endVoice('Audio capture stopped. Check your microphone.')}
    record.start()
    voiceState('Listening on this Mac… Pause after your question or say “stop listening”.')
    monitor=setInterval(()=>{
      meter.getFloatTimeDomainData(samples)
      const now=performance.now()
      const energy=Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length)
      if(energy>.014){lastSound=now;voiced++}
      if((voiced>=3&&now-lastSound>1000)||now-started>18000||(!voiced&&now-started>9000))close()
    },60)
  }catch{close();if(currentTurn())endVoice('Microphone unavailable. Allow microphone access or type a question.')}
}
