// Feed the same 30fps motion frames used in the app directly to ffmpeg.
const path=require('node:path')
const homeModules=path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {createCanvas}=require(require.resolve('@napi-rs/canvas',{paths:[__dirname,homeModules]}))
const {spawn,execFileSync}=require('node:child_process')
const {once}=require('node:events')
const {draw,demoScenes}=require('./index')
const {people,evidence}=require('../web/core')
const fs=require('node:fs')
const role=process.argv[2]||'engineering'
const audio='web/audio/'+role+'.mp3'
const output=process.argv[3]||'AMAgent-'+role+'.mp4'
const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',audio]))
const canvas=createCanvas(1280,720),ctx=canvas.getContext('2d')
const props={duration,scenes:demoScenes(role),sourceIds:evidence.map(e=>e.id),audience:people[role].role+'  /  '+people[role].name}
function frame(seconds){draw(ctx,{...props,seconds})}
async function render(){
  if(process.argv.includes('--proof')){
    props.scenes.forEach((s,i)=>{frame(s.start+1.1);fs.writeFileSync('/private/tmp/amagent-sync/'+role+i+'.png',canvas.toBuffer('image/png'))})
    return
  }
  const proc=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1280x720','-r','30','-i','pipe:0','-i',audio,'-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-shortest',output],{stdio:['pipe','inherit','inherit']})
  const exit=once(proc,'close')
  for(let i=0;i<Math.ceil(duration*30);i++){
    frame(i/30)
    if(!proc.stdin.write(Buffer.from(canvas.data())))await once(proc.stdin,'drain')
  }
  proc.stdin.end()
  if((await exit)[0])throw Error('ffmpeg failed')
  console.log(output,duration)
}
render().catch(e=>{console.error(e);process.exitCode=1})
