// A real stdio client for a recording or a local smoke test. No Jira access.
const path=require('node:path')
const {fileURLToPath}=require('node:url')
const {parseArgs}=require('node:util')
const {setTimeout:delay}=require('node:timers/promises')
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js')

async function main(){
  const {values}=parseArgs({options:{'from-demo':{type:'boolean'},website:{type:'boolean'},task:{type:'string'},issue:{type:'string'},replay:{type:'boolean'},live:{type:'boolean'},resume:{type:'string'},agent:{type:'string'}}})
  if(values.task){
    values.live=true
    if(values['from-demo']&&!values.agent)values.agent=process.env.AMAGENT_RUNTIME||'claude'
  }
  if(values.replay&&values.live)throw Error('Replay uses a fixed task.')
  if(values.live&&values.resume)throw Error('Use either --live or --resume <id>.')
  const client=new Client({name:'amagent-demo',version:'1.0.0'})
  const transport=new StdioClientTransport({command:process.execPath,
    args:[path.join(__dirname,'server.cjs')],env:{PATH:process.env.PATH,
      ...Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(AWS_|CLAUDE_CODE_USE_BEDROCK$|ANTHROPIC_|AMAGENT_TEAM_ROUTES$)/.test(k))),
      ...((values.live||values.website)&&process.env.CARTESIA_API_KEY?{CARTESIA_API_KEY:process.env.CARTESIA_API_KEY}:{}),
      ...(process.env.CARTESIA_VOICE_ID?{CARTESIA_VOICE_ID:process.env.CARTESIA_VOICE_ID}:{}),
      ...(process.env.AMAGENT_RUNS_DIR?{AMAGENT_RUNS_DIR:process.env.AMAGENT_RUNS_DIR}:{})}})
  async function call(name,args){
    const result=await client.callTool({name,arguments:args})
    if(result.isError)throw Error(result.content[0].text)
    return result.structuredContent
  }
  await client.connect(transport)
  try{
    let id=values.resume
    if(!id){
      const target=values.live?(values.website?'website':'checkout'):'replay'
      console.log(values.live?'Delegating to '+(values.agent==='claude'?'Claude Code · Opus 5.6':'Codex'):'Replaying the saved fix · no coding model call')
      const job=await call('start_task',{target,example:!values.live&&values.website?'website':undefined,issueKey:values.issue,task:values.task,...(values.live&&values.agent?{agent:values.agent}:{})})
      id=job.id
      console.log((job.issueKey||'New issue preview')+' · '+job.task)
    }
    console.log('Reconnect with npm run mcp:demo -- --resume '+id)
    let phase
    for(;;){
      const state=await call('task_status',{id})
      if(phase!==state.phase)console.log(state.phase)
      phase=state.phase
      if(state.reportReady)break
      if(!['starting','running','verifying','generating','publishing'].includes(phase))throw Error(state.error||'Worker interrupted or report missing.')
      await delay(1000)
    }
    const result=await call('get_report',{id})
    const {run}=result
    console.log(run.agent+' · '+run.outcome+' · '+run.change)
    if(['published','delivery pending','client reported'].includes(result.phase)){
      console.log('Jira · '+result.phase,result.url||'',result.teamDelivery||{},result.error||'')
    }else if(result.handoff){
      const h=result.handoff
      const action=h.action==='hold'?'Delivery held':h.action==='comment'?'Would comment on '+h.issueKey:'Would create in '+h.project+' after a duplicate check'
      console.log('Local preview · '+action+' · no Jira requests or notifications')
      if(h.action!=='hold')for(const team of h.teams)console.log(team.team+' · '+team.next)
    }
    if(result.problem)console.log(result.problem)
    if(result.audio)console.log('Cartesia clips',result.audio.embedded+'/'+result.audio.total,result.audio.warning||'')
    console.log(run.verification+'\n'+run.files+' · '+run.revision)
    const reply=await call('ask_report',{id,team:'Product',question:'Can we ship?'})
    console.log('Can we ship? '+reply.answer)
    console.log('Interactive report · '+fileURLToPath(result.interactiveReport))
    if(!result.audio?.embedded)console.log('Captions only. Add Cartesia audio with npm run voice:report -- '+id)
    if(run.outcome!=='completed'||((values.live||values.website)&&process.env.CARTESIA_API_KEY&&!values.resume&&(!result.audio?.embedded||result.audio.warning)))process.exitCode=1
  }finally{await client.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
