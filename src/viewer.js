const {runBrief}=require('../web/live')
const roles=['Engineering','Product','Support']
// A trusted operator can map Jira accounts when Graph has no unique team.
function audience(data,accountId,raw){
  let role
  if(raw){
    let mapping
    try{mapping=JSON.parse(raw)}catch{throw Error('Check AMAGENT_VIEWER_ROLES.')}
    if(accountId&&Object.hasOwn(mapping,accountId))role=mapping[accountId]
    if(role&&!roles.includes(role))throw Error('Unknown configured role.')
  }
  if(role)data={...data,graph:{...data.graph,matchedTeam:true,configured:true,department:role,label:role,tag:role}}
  const team=data.graph?.matchedTeam?data.graph.department:null
  const visible=c=>{
    if(c.text.startsWith('AMAgent run v'))return {...c,text:'Coding report · open the run for evidence.'}
    if(c.directed&&!c.forViewer)return null
    const tag=c.text.match(/^\[(Engineering|Product|Support)\]/i)?.[1]
    if(tag&&tag.toLowerCase()!==team?.toLowerCase()&&!c.forViewer)return null
    return c
  }
  const comments=data.comments.map(visible).filter(Boolean)
  const result={...data,comments}
  for(const key of ['run','previousRun']){
    const run=data[key]
    if(!run)continue
    const ref=comments.findIndex(c=>c.id===run.commentId)+1
    if(!ref){delete result[key];continue}
    const limited={...run,ref}
    for(const name of roles)if(name!==team)delete limited[name.toLowerCase()]
    result[key]=limited
  }
  if(result.run)result.viewerBrief=runBrief(result)
  return result
}
module.exports={audience}
