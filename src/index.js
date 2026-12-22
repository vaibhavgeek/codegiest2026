import api, { route, getAppContext, fetch } from '@forge/api'
import Resolver from '@forge/resolver'
import { normalizeKey, summarize } from './brief'
import { enrich } from './graph'
import { synthesize } from './cartesia'
import { narration } from './narration'
import { findRuns, attachRuns, validEvidence } from './run'
import { audience } from './viewer'
import { chat, loadImages } from './dialogue'
import { createStoryboard, clipTag, validClip } from './storyboard'
import { modelName } from './sonnet'

async function jira(path) {
  const response = await api.asUser().requestJira(path)
  if (!response.ok) throw new Error('Unable to read this Jira context. Check issue visibility and app consent.')
  return response.json()
}
async function load(key,cloudId,reader={}) {
  const issueKey = normalizeKey(key)
  const [issue, page, viewer] = await Promise.all([
    jira(route`/rest/api/3/issue/${issueKey}?fields=summary,status,assignee,reporter,updated,description`),
    jira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=10`),
    jira(route`/rest/api/3/myself`)
  ])
  reader.account=viewer.accountId
  reader.site=cloudId
  const comments=[...page.comments]
  const publisher=process.env.AMAGENT_PUBLISHER_ID
  let runs=findRuns(comments,issue.key,publisher)
  // Keep the ten normal sources and up to two older, permission-visible runs.
  // Bound extra work on very large issues and never retry using app permissions.
  for(let i=0;i<5 && comments.length<page.total && runs.length<2;i++){
    const more=await jira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&startAt=${comments.length}&maxResults=100`)
    if(!more.comments.length)break
    comments.push(...more.comments)
    runs=findRuns(comments,issue.key,publisher)
  }
  const selected=comments.filter((c,i)=>i<10||runs.some(r=>r.commentId===c.id))
  const data=attachRuns(summarize(issue,selected,viewer),runs)
  if(data.run){
    const {commentId}=data.run
    try{
      const property=await jira(route`/rest/api/3/comment/${commentId}/properties/amagent-evidence`)
      if(validEvidence(property.value,data.run))data.run.evidence=property.value
    }catch{
      // Earlier reports and inaccessible properties have no inspectable trace.
    }
  }
  const client=api.asUser()
  let result=data
  if(client.requestTeamworkGraph&&viewer.accountId){
    const site=cloudId||getAppContext().installation?.contexts?.find(c=>c.cloudId)?.cloudId
    result=await enrich(data,{issue,comments:selected,viewer,cloudId:site,client})
  }
  return audience(result,viewer.accountId,process.env.AMAGENT_VIEWER_ROLES)
}
async function images(run){
  return loadImages(run,async name=>{
    const property=await jira(route`/rest/api/3/comment/${run.commentId}/properties/${name}`)
    return property.value
  })
}
const resolver = new Resolver()
resolver.define('storyboard',async ({context,payload})=>{
  const key=process.env.AWS_BEARER_TOKEN_BEDROCK
  if(!key)return {error:'configuration'}
  const reader={}
  const data=await load(context.extension.issue.key,context.cloudId,reader)
  if(!reader.account||!data.run||data.run.id!==payload?.id||data.run.commentId!==payload.commentId||
    data.updated!==payload.updated)return {error:'stale'}
  try{
    const storyboard=await createStoryboard(data.run,await images(data.run),key,fetch)
    for(const line of Object.values(storyboard))line.clipTag=clipTag(data,reader,line.say,key)
    return {id:data.run.id,model:modelName,storyboard}
  }catch{return {error:'model'}}
})
resolver.define('ask',async ({context,payload})=>{
  const reader={}
  const data=await load(context.extension.issue.key,context.cloudId,reader)
  return chat(data,payload,reader,process.env,fetch,()=>images(data.run))
})
resolver.define('screenshots',async ({context,payload})=>{
  const data=await load(context.extension.issue.key,context.cloudId)
  if(!data.run||data.run.id!==payload?.id||data.run.commentId!==payload.commentId)throw Error('Refresh the report.')
  return images(data.run)
})
resolver.define('briefing', async ({context})=>{
  const data=await load(context.extension.issue.key,context.cloudId)
  if(data.run)data.sonnet=!!process.env.AWS_BEARER_TOKEN_BEDROCK
  return process.env.CARTESIA_API_KEY?{...data,cartesia:true}:data
})
resolver.define('narrate', async ({context,payload})=>{
  const key=process.env.CARTESIA_API_KEY
  if(!key||typeof payload?.text!=='string'||payload.text.length>600)return {available:false}
  try{
    const reader={}
    const data=await load(context.extension.issue.key,context.cloudId,reader)
    if(payload.updated!==data.updated)return {available:false}
    const line=validClip(data,reader,payload,process.env.AWS_BEARER_TOKEN_BEDROCK)?
      payload.text:narration(data,payload)
    if(!line)return {available:false}
    const clip=await synthesize(line,fetch,key,process.env.CARTESIA_VOICE_ID)
    return {mp3:clip.toString('base64')}
  }catch{
    // Keep upstream details and all source content out of browser errors and logs.
    return {available:false}
  }
})
resolver.define('updated',async ({context})=>{
  const key=normalizeKey(context.extension.issue.key)
  const issue=await jira(route`/rest/api/3/issue/${key}?fields=updated`)
  return {key:issue.key,updated:issue.fields.updated}
})
export const handler = resolver.getDefinitions()
export const readRun = payload => load(payload.issueKey)
