const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {workflowIssue}=require('../web/workflow')
const {liveView,liveAnswer}=require('../web/live')
const {jiraScenes}=require('../motion/scenes')
const {checkpoints,quizSpeech}=require('../web/check')
const {synthesize}=require('../src/cartesia')

// The offline export only ever includes this finite set of fictional lines.
function sampleLines(){
  const lines=new Set()
  for(const department of ['Engineering','Product','Support','Meeting']){
    for(const passed of [false,true]){
      const meeting=department==='Meeting'
      const data=workflowIssue(passed,meeting?'Engineering':department)
      const {department:focus}=liveView(data,meeting)
      const scenes=jiraScenes(data,meeting,focus)
      for(const q of checkpoints(data,scenes,focus,meeting))lines.add(quizSpeech(q))
      for(const s of scenes)lines.add(s.say)
      for(const q of ['Can we ship?','What should I do?','Who are you?','What was the agent tasked to complete?'])
        lines.add(liveAnswer(q,data,'',focus).text)
    }
  }
  return [...lines]
}
const pathFor=line=>path.join(__dirname,'../.sample-voice',createHash('sha256').update(line).digest('hex')+'.mp3')
function cachedClips(lines=sampleLines()){
  const clips=Object.create(null)
  for(const line of lines){
    const path=pathFor(line)
    if(fs.existsSync(path))clips[line]=fs.readFileSync(path).toString('base64')
  }
  return clips
}
async function main(){
  const key=fs.readFileSync(0,'utf8').trim()
  if(!key||/\s/.test(key))throw Error('Enter a single Cartesia key.')
  const lines=sampleLines()
  const localOnly=process.argv.includes('--local-only')
  console.log('Checking Cartesia with a fictional opening question…')
  const intro=await synthesize(lines[0],fetch,key)
  fs.mkdirSync('.sample-voice',{recursive:true})
  fs.writeFileSync(pathFor(lines[0]),intro)
  console.log('Cartesia returned an MP3.')
  if(!localOnly){
    const cmd=spawnSync('./node_modules/.bin/forge',['variables','set','--encrypt','--read-secret-value',
      '--environment','development','CARTESIA_API_KEY'],{input:key+'\n',stdio:['pipe','inherit','inherit']})
    if(cmd.status!==0)throw Error('Forge did not save the development key. Check Forge login and retry.')
  }
  const remaining=lines.filter(line=>!fs.existsSync(pathFor(line)))
  console.log('Generating '+remaining.length+' more sample lines for the offline walkthrough.')
  async function generate(){
    while(remaining.length){
      const line=remaining.shift()
      const bytes=await synthesize(line,fetch,key)
      fs.writeFileSync(pathFor(line),bytes)
    }
  }
  const results=await Promise.allSettled([generate(),generate()])
  if(results.some(r=>r.status==='rejected'))
    console.warn('Some sample lines were unavailable. They will appear as captions.')
  console.log(Object.keys(cachedClips()).length+' of '+lines.length+' sample clips ready.')
}
if(require.main===module)main().catch(e=>{
  console.error(/^Cartesia returned HTTP \d+$|^Forge did not|^Enter a single/.test(e.message)?e.message:
    'Cartesia voice setup failed. Check the connection and key.')
  process.exitCode=1
})
module.exports={sampleLines,cachedClips,pathFor}
