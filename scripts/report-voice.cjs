// Revoice a completed checkout exercise without re-running Codex or publishing to Jira.
const fs=require('node:fs')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
const {directory,list,read,locked}=require('../agent/cli.cjs')
const {save}=require('../agent/runner.cjs')
const {reportBody}=require('../src/run')
const {prepareProfiles,narrate,writeReport}=require('../agent/render.cjs')

const finished=state=>['ready','published','delivery pending'].includes(state.phase)
function latestDemo(){
  return list().find(state=>finished(state)&&state.outcome==='completed'&&
    read(path.join(directory(state.id),'config.json')).demo)?.id
}
async function addVoice(dir,voice,request=fetch){
  if(!voice.key||/\s/.test(voice.key))throw Error('Enter a Cartesia API key.')
  const stateFile=path.join(dir,'state.json')
  const state=read(stateFile)
  const config=read(path.join(dir,'config.json'))
  if(!finished(state)||!config.demo)throw Error('Choose a finished demo.')
  const run=read(path.join(dir,'run.json'))
  if(run.issueKey)reportBody(run)
  const evidence=path.join(dir,'evidence.json')
  if(fs.existsSync(evidence))run.evidence=read(evidence)
  if(run.id!==state.id||run.id!==config.id||run.id!==path.basename(dir)||run.issueKey!==config.issueKey)
    throw Error('Run identity mismatch.')
  const file=path.join(dir,'brief.html')
  const profiles=prepareProfiles(run)
  const {clips,summary}=await narrate(profiles,{...voice,replay:!!config.replay},request)
  if(summary.warning||!summary.total||summary.embedded!==summary.total){
    throw Error((summary.warning||'Incomplete narration.')+' The existing report was preserved.')
  }
  const temp=path.join(dir,'.brief-'+process.pid+'.html')
  try{
    writeReport(temp,profiles,clips)
    fs.renameSync(temp,file)
    save(stateFile,{...state,audio:summary})
  }finally{fs.rmSync(temp,{force:true})}
  return {file,summary}
}
async function main(){
  process.umask(0o077)
  const key=fs.readFileSync(0,'utf8').trim()
  const id=process.argv[2]||latestDemo()
  if(!id)throw Error('Run a checkout demo first.')
  const dir=directory(id)
  await locked(dir,async()=>{
    console.log('Generating Cartesia narration for demo run '+id+'…')
    const {file,summary}=await addVoice(dir,{key,id:process.env.CARTESIA_VOICE_ID})
    console.log('Cartesia clips '+summary.embedded+'/'+summary.total+' · '+file)
    if(process.platform==='darwin')spawnSync('/usr/bin/open',[file])
  })
}
module.exports={addVoice}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
