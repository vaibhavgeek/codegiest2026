const {load}=require('./bedrock-key.cjs')
const {chat}=require('../src/dialogue')
const {pictures}=require('./screenshots.cjs')
async function askLocal(data,dir,input,config){
  const env={AWS_BEARER_TOKEN_BEDROCK:config.bedrock||load()}
  if(config.voice&&(config.voiceProject||data.run.evidence?.exercise!=='project')){
    env.CARTESIA_API_KEY=config.voice.key
    env.CARTESIA_VOICE_ID=config.voice.id
  }
  return chat(data,{...input,updated:data.updated,commentId:'local'},
    {site:'localhost',account:'operator'},env,fetch,()=>pictures(dir,data.run.evidence))
}
module.exports={askLocal}
