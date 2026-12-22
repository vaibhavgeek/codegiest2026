const {createHmac,createHash,timingSafeEqual}=require('node:crypto')
const {requestBody,answerFrom,converse}=require('./sonnet')
const {synthesize}=require('./cartesia')
const {runBrief}=require('../web/live')
const {jiraScenes}=require('../motion/scenes')

// Carry a bounded, authenticated transcript in this player's memory. No shared
// cache or Jira comment ever holds the viewer's questions or generated answers.
function sign(key,scope,turns){
  return createHmac('sha256',key).update(JSON.stringify(['AMAgent dialogue v1',scope,turns])).digest()
}
function historyFor(thread,key,scope){
  if(!thread)return []
  if(!Array.isArray(thread.turns)||thread.turns.length>8||typeof thread.signature!=='string'||thread.signature.length!==64)return []
  const mac=sign(key,scope,thread.turns)
  const provided=Buffer.from(thread.signature,'hex')
  return provided.length===mac.length&&timingSafeEqual(provided,mac)?thread.turns:[]
}
async function loadImages(run,read){
  const images={}
  await Promise.all(['before','after'].map(async phase=>{
    const info=run.evidence?.screenshots?.[phase]
    if(info?.status!=='captured'||!Number.isInteger(info.parts)||info.parts<1||info.parts>7)return
    try{
      const pieces=await Promise.all(Array.from({length:info.parts},(_,i)=>read('amagent-'+phase+'-'+i)))
      if(pieces.some(p=>p?.id!==run.id||typeof p.image!=='string'||p.image.length>28000))return
      const bytes=Buffer.from(pieces.map(p=>p.image).join(''),'base64')
      if(bytes[0]===255&&bytes[1]===216&&createHash('sha256').update(bytes).digest('hex')===info.sha256)
        images[phase]=bytes.toString('base64')
    }catch{} // A missing or inaccessible image must never expose a substitute.
  }))
  return images
}
async function chat(data,payload,reader,env,request,images){
  if(!reader.account||!data.run||data.run.id!==payload?.id||data.run.commentId!==payload.commentId||
    data.updated!==payload.updated)return {error:'stale'}
  const key=env.AWS_BEARER_TOKEN_BEDROCK
  if(!key)return {error:'configuration'}
  if(typeof payload.question!=='string'||!payload.question.trim()||payload.question.length>500)return {error:'question'}
  const meeting=payload.meeting===true
  const focus=runBrief(data,meeting)
  const scope=[reader.site,reader.account,data.key,data.run.id,data.run.commentId,data.updated,data.graph?.department,data.relation,focus,meeting]
  const history=historyFor(payload.thread,key,scope)
  const question=payload.question.trim()
  const shots=await images()
  const scene=Number.isInteger(payload.scene)?jiraScenes(data,meeting,focus)[payload.scene]:null
  const body=requestBody({...data,scene:scene&&{title:scene.title,body:scene.body},viewerBrief:focus,...(meeting?{graph:null,relation:'Standup'}:{})},question,history,shots)
  let answer
  try{answer=answerFrom(await converse(body,key,request),data.run.ref)}
  catch(error){return {error:[401,403,404].includes(error.status)?'access':'model'}}
  const turns=[...history,{question,answer:answer.text,rows:answer.rows}].slice(-8)
  while(turns.length>1&&Buffer.byteLength(JSON.stringify(turns))>22000)turns.shift()
  const thread={turns,signature:sign(key,scope,turns).toString('hex')}
  let mp3
  if(payload.voice===true&&env.CARTESIA_API_KEY){
    try{mp3=(await synthesize(answer.speech,request,env.CARTESIA_API_KEY,env.CARTESIA_VOICE_ID)).toString('base64')}catch{}
  }
  return {id:data.run.id,answer,thread,mp3}
}
module.exports={chat,loadImages}
