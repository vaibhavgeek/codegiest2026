const {normalizeKey}=require('../src/brief')
const {reportBody}=require('../src/run')
const teams=['Engineering','Product','Support']

// Explicit keys are authoritative. Do not silently turn a typo or denied GET into a create.
function routeTask(text='',supplied,project='APD',site){
  const keys=new Set()
  for(const match of text.matchAll(/\b([a-z][a-z0-9_]{0,30})-([0-9]+)\b/gi)){
    const [key,prefix]=match
    if(/^(?:SHA|UTF|ISO|HTTP|COVID|GPT|RFC)$/i.test(prefix)&&prefix.toUpperCase()!==project)continue
    if(prefix===prefix.toUpperCase()||prefix.toUpperCase()===project||/\b(?:jira|issue|ticket|browse)[ /:#]*$/i.test(text.slice(0,match.index)))
      keys.add(normalizeKey(key))
  }
  for(const match of text.matchAll(/https?:\/\/([\w.-]+\.atlassian\.net)\/browse\//gi)){
    if(site&&match[1].toLowerCase()!==site)throw Error('This Jira URL belongs to another site.')
  }
  if(supplied)keys.add(normalizeKey(supplied))
  if(keys.size>1)throw Error('Multiple Jira keys. Specify one target issue in the assignment.')
  const issueKey=[...keys][0]||null
  return {mode:issueKey?'existing':'create',issueKey,project:issueKey?issueKey.split('-')[0]:project}
}

function teamRoutes(raw){
  if(!raw)return {}
  let value
  try{value=JSON.parse(raw)}catch{throw Error('AMAGENT_TEAM_ROUTES must be JSON.')}
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).length||
    Object.entries(value).some(([team,ids])=>!teams.includes(team)||!Array.isArray(ids)||!ids.length||
      ids.length>20||ids.some(id=>typeof id!=='string'||!/^[-\w:]{1,128}$/.test(id))))
    throw Error('Map Engineering, Product or Support to arrays of Jira account IDs.')
  return value
}

// Delivery reports the outcome, including useful partial work. A cancellation
// or worker crash without a structured report is never a handoff.
function shareable(record){
  return !record.problem&&['completed','blocked','failed'].includes(record.outcome)
}
function resumable(state){
  return shareable(state)&&(state.phase==='delivery pending'||
    (state.phase==='ready'&&state.handoffAction==='hold'))
}
function issueFields(run,project,type){
  const paragraph=text=>({type:'paragraph',content:[{type:'text',text}]})
  return {project:{key:project},issuetype:type?{id:type}:{name:'Task'},
    summary:run.task.slice(0,240),labels:['amagent-'+run.id],
    description:{version:1,type:'doc',content:[paragraph(run.task),paragraph('Work status: '+run.outcome),paragraph(run.change),
      paragraph('Verification: '+run.verification),paragraph(run.risk),paragraph('AMAgent run '+run.id)]}}
}
function preview(run,config){
  const canDeliver=shareable(run)
  return {mode:config.route.mode,project:config.route.project,issueKey:run.issueKey,
    action:!canDeliver?'hold':config.route.mode==='existing'?'comment':'create',
    ...(canDeliver&&config.route.mode==='create'?{issue:issueFields(run,config.route.project,config.issueType)}:{}),
    ...(canDeliver&&run.issueKey?{comment:reportBody(run,[],true)}:{}),
    teams:teams.map(team=>({team,next:run[team.toLowerCase()],recipients:config.routes?.[team]?.length||0}))}
}

async function projectBinding(jira,project,type){
  const [info,self]=await Promise.all([jira('project/'+project),jira('myself')])
  const task=info.issueTypes?.find(t=>!t.subtask&&(type?t.id===type:t.name==='Task'))
  if(info.key!==project||!info.id||!self.accountId||!task?.id)throw Error('Check the Jira project, account and Task issue type.')
  return {projectId:info.id,publisher:self.accountId,issueType:task.id}
}

// Record intent before POST. Reconcile a lost response by unique run label and creator.
// If indexing lags, a later retry may search again but must never repeat this POST.
async function ensureIssue(jira,run,config,journal,persist){
  if(!shareable(run))throw Error('A finished work report is required to create an issue.')
  const {project}=config.route
  const fresh=await projectBinding(jira,project,config.projectBinding.issueType)
  if(JSON.stringify(fresh)!==JSON.stringify(config.projectBinding))throw Error('Jira project or publisher changed.')
  const valid=key=>typeof key==='string'&&key.startsWith(project+'-')&&normalizeKey(key)===key
  if(journal.key&&valid(journal.key))return journal.key
  let key
  if(!journal.attempted){
    journal.attempted=true
    persist()
    try{
      const created=await jira('issue',{fields:issueFields(run,project,fresh.issueType)})
      if(valid(created.key))key=created.key
    }catch(error){
      if([400,401,403,404,422].includes(error.status)){
        journal.attempted=false
        persist()
        throw error
      }
    }
  }
  if(!key){
    const label='amagent-'+run.id
    const result=await jira('search/jql',{jql:'project = "'+project+'" AND labels = "'+label+'"',
      fields:['creator','labels','project'],maxResults:2})
    const matches=result.issues||[]
    const candidate=matches[0]
    if(matches.length!==1||!valid(candidate.key)||candidate.fields?.project?.id!==fresh.projectId||
       candidate.fields.creator?.accountId!==fresh.publisher||!candidate.fields.labels?.includes(label))
      throw Error('Creation is unconfirmed. Retry this run after Jira indexes it. No duplicate will be created.')
    key=candidate.key
  }
  journal.key=key
  persist()
  return key
}

async function notifyTeams(jira,run,config,url,journal,persist){
  journal.teams??={}
  for(const [team,ids] of Object.entries(config.routes||{})){
    if(journal.teams[team]==='queued')continue
    if(journal.teams[team]==='unconfirmed')throw Error(team+' notification unconfirmed. Check Jira before retrying.')
    journal.teams[team]='unconfirmed'
    persist()
    try{
      await jira('issue/'+run.issueKey+'/notify',{
        subject:run.issueKey+' · AMAgent · '+team,
        textBody:[run.task,'Work status: '+run.outcome,'Verification: '+run.verification,run[team.toLowerCase()],'Open AMAgent on this Jira issue for the evidence.',url].join('\n'),
        to:{users:[...new Set(ids)].map(accountId=>({accountId}))},
        restrict:{permissions:[{key:'BROWSE'}]}
      })
    }catch(error){
      if(error.status>=400&&error.status<500){journal.teams[team]='rejected';persist()}
      throw error
    }
    journal.teams[team]='queued'
    persist()
  }
  return journal.teams
}

// Use exact normalized summaries only. An incomplete result set is not proof of absence.
async function resolveRoute(jira,route,task){
  if(route.mode==='existing')return route
  const summary=task.slice(0,240).trim()
  const terms=summary.match(/[\p{L}\p{N}]+/gu)||[]
  const term=terms.sort((a,b)=>b.length-a.length)[0]
  if(!term)throw Error('Specify a Jira key or a searchable task title.')
  const matches=[]
  let nextPageToken
  for(let page=0;page<10;page++){
    const data=await jira('search/jql',{jql:'project = "'+route.project+'" AND summary ~ "'+term+'"',
      fields:['summary'],maxResults:100,...(nextPageToken?{nextPageToken}:{})})
    if(!Array.isArray(data.issues))throw Error('Unable to check for existing issues.')
    for(const item of data.issues){
      if(typeof item.fields?.summary!=='string')throw Error('Missing Jira summary.')
      if(item.fields.summary.replace(/\s+/g,' ').trim().toLowerCase()===summary.toLowerCase())
        matches.push(normalizeKey(item.key))
    }
    nextPageToken=data.nextPageToken
    if(!nextPageToken){
      if(data.isLast===false)break
      if(!matches.length)return route
      if(matches.length!==1||!matches[0].startsWith(route.project+'-'))
        throw Error('Ambiguous Jira matches. Specify one issue key.')
      return {...route,mode:'existing',issueKey:matches[0],matchedBy:'summary'}
    }
  }
  throw Error('Incomplete Jira search. Specify one issue key.')
}
module.exports={routeTask,teamRoutes,preview,projectBinding,ensureIssue,notifyTeams,resolveRoute,shareable,resumable}
