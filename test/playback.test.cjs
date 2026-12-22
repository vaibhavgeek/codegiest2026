const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function audioPlayer(response){
  let calls=0,done=0,unavailable=0,local,clip
  class AudioContext {
    resume(){return Promise.resolve()}
    suspend(){return Promise.resolve()}
    async decodeAudioData(){return {duration:7}}
    createBufferSource(){
      clip={playbackRate:{},connect(){},start(){this.playing=true},stop(){this.playing=false}}
      return clip
    }
  }
  const ctx={AudioContext,atob,setTimeout,clearTimeout,speed:1.25,
    bridge:{invoke:async(name,payload)=>{
      calls++
      assert.equal(name,'narrate')
      assert.equal(payload.updated,'fresh')
      return response
    }},
    speechSynthesis:{getVoices:()=>[],speak:item=>local=item,cancel(){},resume(){}},
    SpeechSynthesisUtterance:class{constructor(text){this.text=text}},
    meeting:false,live:{updated:'fresh',cartesia:true},$:()=>({}),notify(){}
  }
  ctx.window=ctx
  vm.runInNewContext(fs.readFileSync('web/narrator.js','utf8'),ctx)
  return {ctx,play:()=>ctx.sayText('Hi Maya',()=>done++,()=>unavailable++),state:()=>({calls,done,unavailable,local,clip})}
}
test('preloaded audio plays at the selected speed and finishes once',async()=>{
  const p=audioPlayer({mp3:'SUQz'})
  p.ctx.preloadLine('Hi Maya');p.play()
  await tick()
  const {clip,calls}=p.state()
  assert.equal(calls,1)
  assert.equal(clip.playing,true)
  assert.equal(clip.playbackRate.value,1.25)
  clip.onended();clip.onended()
  assert.equal(p.state().done,1)
})
test('late voice results are silent after cancellation and wait for resume when paused',async()=>{
  const p=audioPlayer({mp3:'SUQz'})
  p.play();p.ctx.cancelSpeech()
  await tick()
  assert.equal(p.state().clip,undefined)
  p.play();p.ctx.pauseSpeech()
  await tick()
  assert.equal(p.state().clip,undefined)
  p.ctx.resumeSpeech()
  assert.ok(p.state().clip.playing)
  p.ctx.cancelSpeech()
  assert.equal(p.state().clip.playing,false)
})
test('missing Cartesia audio yields text only and a retry can request it again',async()=>{
  const p=audioPlayer({available:false})
  p.play()
  await tick()
  assert.equal(p.state().local,undefined)
  assert.equal(p.state().unavailable,1)
  p.play()
  await tick()
  assert.equal(p.state().calls,2)
  assert.equal(p.state().unavailable,2)
})
test('an exported report uses its embedded audio without calling the network or browser TTS',async()=>{
  const p=audioPlayer()
  p.ctx.bridge.simulation=true
  p.ctx.demoClips={'Hi Maya':'SUQz'}
  p.play()
  await tick()
  assert.ok(p.state().clip.playing)
  p.ctx.demoClips={}
  p.play()
  assert.equal(p.state().calls,0)
  assert.equal(p.state().unavailable,1)
  assert.equal(p.state().local,undefined)
})
