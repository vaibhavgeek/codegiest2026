// Curated Teamwork Graph queries only. Authorization is always the current viewer.
const {plain}=require('./brief')
const membership=`query AMAgent_viewer($user: ID!) {
  teams: atlassianUserInTeams(userId: $user, first: 30) {
    edges { node { ... on AtlassianTeam { displayName } } }
  }
  assigned: atlassianUserAssignedJiraWorkItems(userId: $user, first: 30) {
    edges { node { ... on JiraWorkItem { id } } }
  }
}`
const development=`query AMAgent_changes($issue: ID!) {
  changes: jiraWorkItemDevelopmentArtifacts(id: $issue, first: 25) {
    edges { node { __typename
      ... on ExternalCommit { message hash url createdAt }
      ... on ExternalPullRequest { title }
    } }
  }
}`
// Request bodies on this permission-filtered connection only if a candidate
// exists. Only matched excerpts and citations leave the resolver.
const pages=`query AMAgent_pages($user: ID!) {
  pages: atlassianUserContent(userId: $user, since: "P90D", first: 20) {
    edges { node { ... on ConfluencePage { pageId title webUrl status lastUpdatedAt } } }
  }
}`
const pageContent=pages.replace('AMAgent_pages','AMAgent_decisions')
  .replace('lastUpdatedAt','lastUpdatedAt content { atlasDocFormat { value } }')
const nodes=conn=>conn?.edges?.map(e=>e?.node).filter(Boolean)||[]
const short=(v,n=200)=>String(v||'').replace(/\s+/g,' ').trim().slice(0,n)
function safeLink(value,site){
  try{
    const u=new URL(value)
    if(u.protocol!=='https:'||u.username||u.password)return
    if(site==='Confluence'&&!(/\.atlassian\.net$/.test(u.hostname)&&u.pathname.startsWith('/wiki/')))return
    if(site==='Bitbucket'&&u.hostname!=='bitbucket.org')return
    return u.origin+u.pathname
  }catch{return}
}
function pageMentions(issue,comments){
  const ids=new Set()
  function walk(node){
    if(!node)return
    const parts=[typeof node==='string'?node:node.text,node.attrs?.url,...(node.marks||[]).map(m=>m.attrs?.href)]
    for(const s of parts)for(const match of String(s||'').matchAll(/\/wiki\/(?:spaces\/[^/\s]+\/pages\/|pages\/viewpage\.action\?pageId=)(\d+)/gi))ids.add(match[1])
    if(Array.isArray(node.content))node.content.forEach(walk)
  }
  walk(issue.fields.description)
  comments.forEach(c=>walk(c.body))
  return ids
}
function decisionText(page){
  try{
    const value=page.content?.atlasDocFormat?.value
    const doc=typeof value==='string'?JSON.parse(value):value
    const blocks=[]
    function collect(n){
      if(!n)return
      if(['paragraph','decisionItem','heading'].includes(n.type)){
        const s=short(plain(n),260)
        if(s)blocks.push({s,decision:n.type==='decisionItem'})
      }else n.content?.forEach(collect)
    }
    collect(doc)
    const decision=blocks.find(b=>b.decision||/^(?:decision|release decision|resolution|approved|hold|go.no.go)\b.{4,}/i.test(b.s))
    return (decision||blocks.find(b=>b.s.length>=15))?.s||''
  }catch{return ''}
}
const byTime=(field)=>(a,b)=>String(b[field]||'').localeCompare(String(a[field]||''))
function changesFrom(conn){
  const items=nodes(conn).sort(byTime('createdAt'))
  const changes=[]
  for(const record of items){
    const commit=record.__typename==='ExternalCommit'
    const text=short(commit?record.message:record.__typename==='ExternalPullRequest'?record.title:'')
    if(!text)continue
    const path=safeLink(record.url,'Bitbucket')
    const type=commit?(path?'Bitbucket':'Commit'):'Pull request'
    changes.push({type,title:commit?'Commit '+short(record.hash,8):'Linked pull request',text,path,when:record.createdAt})
    if(changes.length===2)break
  }
  return changes
}
function identity(teams,relation,comments){
  const teamTags=comments.map(c=>c.text.match(/^\[([^\]]{1,65})\]/)?.[1]).filter(Boolean)
  const match=tag=>teamTags.some(t=>t.toLowerCase()===tag.toLowerCase())
  const choices=teams.map(team=>{
    const groups=[
      ['Support',/\b(support|customer care|customer success|service desk|helpdesk)\b/i],
      ['Product',/\b(product|product management|growth|launch)\b/i],
      ['Engineering',/\b(engineer(?:ing|s)?|developers?|devops|software|platform|qa|sre|development)\b/i]
    ]
    const department=groups.find(([,re])=>re.test(team))?.[0]||''
    const tag=match(team)?team:department
    return {team,tag,department,score:match(team)?3:match(department)?2:department?1:0}
  }).sort((a,b)=>b.score-a.score)
  // Do not guess a function from Jira ownership or from ambiguous memberships.
  const a=choices[0],b=choices[1]
  if(!a||a.score===b?.score&&a.tag!==b.tag)return {label:relation,department:'',tag:''}
  return {label:a.team,department:a.department,tag:a.tag}
}
async function enrich(data,{issue,comments,viewer,cloudId,client}){
  const user='ari:cloud:identity::user/'+viewer.accountId
  const ari=cloudId&&issue.id?'ari:cloud:jira:'+cloudId+':issue/'+issue.id:null
  const failed=new Set()
  // Independent calls keep missing development data from suppressing a team.
  async function query(name,query,vars){
    let timeout
    try{
      const response=await Promise.race([
        (async()=>{const r=await client.requestTeamworkGraph(query,vars);if(!r.ok)throw Error();return r.json()})(),
        new Promise((_,reject)=>{timeout=setTimeout(reject,3500)})
      ])
      if(!response?.data||response.errors?.length)failed.add(name)
      return response?.data||{}
    }catch{failed.add(name);return {}}finally{clearTimeout(timeout)}
  }
  async function documents(){
    const linked=pageMentions(issue,comments)
    const matches=p=>p.status!=='ARCHIVED'&&p.pageId&&(linked.has(String(p.pageId))||
      new RegExp('(?:^|[^A-Z0-9_])'+data.key+'(?![A-Z0-9_])','i').test(p.title))
    const list=nodes((await query('Confluence',pages,{user})).pages).filter(matches)
    if(!list.length)return []
    const details=nodes((await query('Confluence',pageContent,{user})).pages)
    return list.sort(byTime('lastUpdatedAt')).slice(0,2).map(p=>({
      type:'Confluence',title:short(p.title,120),path:safeLink(p.webUrl,'Confluence'),when:p.lastUpdatedAt,
      text:decisionText(details.find(d=>d.pageId===p.pageId&&matches(d)))||short(p.title)
    }))
  }
  const [me,dev,docs]=await Promise.all([
    query('Membership',membership,{user}),ari?query('Development',development,{issue:ari}):{},
    documents()
  ])
  if(!ari)failed.add('Development')
  const teams=[...new Set(nodes(me.teams).map(t=>short(t.displayName,64)).filter(Boolean))]
  const profile=identity(teams,data.relation,data.comments)
  const assigned=!!ari&&data.relation==='Assignee'&&nodes(me.assigned).some(i=>i.id===ari)
  const changes=changesFrom(dev.changes)
  return {...data,graph:{...profile,matchedTeam:teams.includes(profile.label),assigned,missing:[...failed].sort()},
    context:[...changes,...docs]}
}
module.exports={enrich,identity,decisionText,changesFrom,pageMentions}
