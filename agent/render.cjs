const path=require('node:path')
const {jiraScenes}=require('../motion/scenes')
const {runBrief,liveAnswer,shortReply}=require('../web/live')
const {checkpoints,quizSpeech}=require('../web/check')
const {synthesize}=require('../src/cartesia')

// Generate a playable local review copy at completion. Live Jira resolves each
// viewer again asUser and never receives the simulated people from this file.
const people={
  Engineering:['Maya Chen','Assignee'],Product:['Alex Rivera','Reporter'],Support:['Sam Patel','Teammate']
}
function profile(run,team){
  const [viewer,relation]=people[team]
  return {
    key:run.issueKey||'New issue preview',summary:run.task,agentTask:run.task,assignee:'Maya Chen',
    status:'Local preview',viewer,relation,updated:run.finished,localPreview:true,
    graph:{matchedTeam:true,label:team,department:team},
    comments:[{id:'local',created:run.finished,author:'Local runner',text:run.change}],
    run:{...run,ref:1,commentId:'local'}
  }
}
function prepareProfiles(run){
  const profiles={}
  for(const team of Object.keys(people)){
    const data=profile(run,team)
    const audience=runBrief(data)
    const scenes=jiraScenes(data,false,audience)
    profiles[team]={...data,prepared:{scenes,checks:checkpoints(data,scenes,audience)}}
  }
  return profiles
}
function voiceLines(profiles,legacy=false){
  const lines=new Set(legacy?[]:['I’ve put the details and the source on screen.'])
  for(const [name,data] of Object.entries(profiles)){
    for(const meeting of name==='Engineering'?[false,true]:[false]){
      const focus=runBrief(data,meeting)
      const scenes=jiraScenes(data,meeting,focus)
      for(const check of checkpoints(data,scenes,focus,meeting))lines.add(quizSpeech(check))
      for(const scene of scenes)lines.add(scene.say)
      const questions=['Can we ship?','Which tests ran?','Why did you change it?','What should I do?',
        'Show the execution trace','Which tests failed before?','What environment was used?','What files changed?',
        'What changed?','What is the risk?','What about customers?','What was the task?','Who ran this?',
        'Is the website secure?','Which headers changed?','Who are you?','Can you tell me something else?']
      for(const q of legacy?questions.slice(0,4):questions){
        const answer=liveAnswer(q,data,'',focus)
        lines.add(legacy?answer.text:shortReply(answer))
      }
    }
  }
  return [...lines].filter(line=>line&&line.length<=600)
}
async function narrate(profiles,voice,request=fetch){
  if(!voice)return {clips:{}}
  // Existing checkout recordings include full answers to four questions.
  const legacy=voice.replay&&!voice.key&&profiles.Engineering.run.evidence?.exercise!=='website'
  const lines=voiceLines(profiles,legacy)
  // Only the fixed offline exercise may reuse fictional, default-voice lines.
  const clips=voice.replay&&!voice.id?require('../scripts/demo-voice.cjs').cachedClips(lines):Object.create(null)
  const queue=lines.filter(line=>!Object.hasOwn(clips,line))
  if(!voice.key&&!Object.keys(clips).length)return {clips}
  if(!voice.key&&queue.length)return {clips,summary:{provider:'Cartesia',embedded:Object.keys(clips).length,
    total:lines.length,warning:'Some recordings are unavailable. Missing lines use captions.'}}
  let error
  async function generate(){
    while(queue.length&&!error){
      const line=queue.shift()
      try{
        clips[line]=(await synthesize(line,request,voice.key,voice.id)).toString('base64')
      }catch(e){
        error=/^Cartesia returned HTTP [0-9]+$/.test(e.message)?e.message:
          e.cause?.code==='ENOTFOUND'?'Could not resolve api.cartesia.ai':'Cartesia unavailable'
      }
    }
  }
  await Promise.all([generate(),generate()])
  return {clips,summary:{provider:'Cartesia',embedded:Object.keys(clips).length,total:lines.length,
    ...(error?{warning:error+'. Missing lines use captions.'}:{})}}
}
async function render(directory,run,voice){
  const profiles=prepareProfiles(run)
  const screenshots=require('./screenshots.cjs').pictures(directory,run.evidence)
  if(Object.keys(screenshots).length)for(const data of Object.values(profiles))data.screenshots=screenshots
  const {clips,summary}=await narrate(profiles,voice)
  writeReport(path.join(directory,'brief.html'),profiles,clips)
  return summary
}
function writeReport(file,profiles,clips){
  const {read,common,standalone}=require('../scripts/player-bundle.cjs')
  const encoded=JSON.stringify(profiles).replaceAll('<','\\u003c')
  const audio=JSON.stringify(clips).replaceAll('<','\\u003c')
  const bridge='const demoClips='+audio+',profiles='+encoded+';\n'+
    'const bridge={simulation:true,runPreview:true,invoke:async()=>profiles.Engineering,'+
    'preview:team=>profiles[team],start(){}};'
  standalone(file,[bridge,read('live.js'),common].join('\n'))
}
module.exports={render,profile,prepareProfiles,narrate,writeReport,voiceLines}
