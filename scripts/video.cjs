// Offline rendering uses the same canvas and screenshot integrity checks as the player.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn,execFileSync}=require('node:child_process')
const {once}=require('node:events')
const {directory,read}=require('../agent/cli.cjs')
const {pictures}=require('../agent/screenshots.cjs')
const {createStoryboard}=require('../src/storyboard')
const {synthesize}=require('../src/cartesia')
const {jiraScenes,draw}=require('../motion')
const {modelName}=require('../src/sonnet')
const homeModules=path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {createCanvas,loadImage}=require(require.resolve('@napi-rs/canvas',{paths:[__dirname,homeModules]}))
async function exportVideo(id,output,{offline=false,storyboard}={}){
  process.umask(0o077)
  const dir=directory(id),state=read(path.join(dir,'state.json'))
  const run=read(path.join(dir,'run.json'))
  const file=path.join(dir,'evidence.json')
  if(fs.existsSync(file))run.evidence=read(file)
  if(!['ready','published','delivery pending'].includes(state.phase)||run.id!==id||state.id!==id||
    run.issueKey!==state.issueKey||run.evidence&&run.evidence.id!==id)throw Error('Select a finished run with matching evidence.')
  const shots=pictures(dir,run.evidence),images={}
  for(const [phase,data] of Object.entries(shots))images[phase]=await loadImage(Buffer.from(data,'base64'))
  if(!offline){
    const key=process.env.AWS_BEARER_TOKEN_BEDROCK||require('../agent/bedrock-key.cjs').load()
    if(!key)throw Error('Bedrock credential unavailable. Use your signed-in terminal or --offline.')
    storyboard=await createStoryboard(run,shots,key,fetch,120000)
  }
  console.log('Storyboard · '+(offline?'Local evidence':modelName))
  run.ref=1
  const issue=run.issueKey||'Local run'
  const scenes=jiraScenes({viewer:'Team',run,key:issue,status:'Next decision',storyboard},true,
    {name:'Standup',next:run.risk,ref:1}).filter(s=>s.kind!=='owner')
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-export-'))
  const target=output||path.join(dir,'video.mp4')
  const pending=target+'.'+process.pid+'.mp4'
  const voice=!offline&&process.env.CARTESIA_API_KEY
  try{
    const fps=30,inputs=[],filters=[]
    let frames=0
    for(const [i,scene] of scenes.entries()){
      scene.start=frames/fps
      let length=scene.duration
      if(voice){
        const audio=await synthesize(scene.say,fetch,voice,process.env.CARTESIA_VOICE_ID)
        const sound=path.join(temp,i+'.mp3')
        fs.writeFileSync(sound,audio)
        length=Math.max(scene.kind==='interface'?7:3,Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',sound]))+.35)
        inputs.push('-i',sound)
      }
      scene.duration=Math.ceil(length*fps)/fps
      frames+=Math.round(scene.duration*fps)
      if(voice)filters.push('['+(i+1)+':a]apad,atrim=duration='+scene.duration+',asetpts=PTS-STARTPTS[a'+i+']')
    }
    const mix=voice?['-filter_complex',filters.join(';')+';'+scenes.map((s,i)=>'[a'+i+']').join('')+'concat=n='+scenes.length+':v=0:a=1[a]',
      '-map','0:v','-map','[a]','-c:a','aac','-b:a','128k']:[]
    const canvas=createCanvas(1280,720),ctx=canvas.getContext('2d')
    const settings={scenes,duration:frames/fps,images,sourceIds:[issue,state.commentId?'#'+state.commentId:'Run '+id.slice(0,8)],audience:issue+'   /   Team briefing'}
    const proc=spawn('ffmpeg',['-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x720','-r',String(fps),
      '-i','pipe:0',...inputs,...mix,'-c:v','libx264','-threads','4','-preset','fast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',pending],
      {stdio:['pipe','ignore','inherit'],env:{PATH:process.env.PATH}})
    const exit=once(proc,'close')
    try{
      for(let frame=0;frame<frames;frame++){
        draw(ctx,{...settings,seconds:frame/fps})
        if(!proc.stdin.write(Buffer.from(canvas.data())))await once(proc.stdin,'drain')
      }
    }finally{proc.stdin.end()}
    if((await exit)[0]!==0)throw Error('MP4 encoding failed.')
    fs.renameSync(pending,target)
    console.log((voice?'Cartesia narration':'On-screen captions')+' · '+(frames/fps).toFixed(1)+' s · '+target)
  }finally{
    fs.rmSync(temp,{recursive:true,force:true})
    fs.rmSync(pending,{force:true})
  }
}
module.exports={exportVideo}
if(require.main===module)exportVideo(process.argv[2],null,{offline:process.argv.includes('--offline')}).catch(error=>{
  console.error(/^(Bedrock |Select a finished|Invalid storyboard|Incomplete storyboard|Cartesia returned)/.test(error.message)?error.message:
    'Video export failed. Check provider access, ffmpeg and ffprobe. Any previous MP4 was preserved.')
  process.exitCode=1
})
