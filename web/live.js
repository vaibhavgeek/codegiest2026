// Prefer direct mentions, then team notes. These are views of the same
// permission-filtered issue, never a substitute for Jira access controls.
const departments={
  Engineering:{terms:/\b(tests?|bug|build|code|patch|checks?|staging|regression|timeout|pull request)\b/i,question:'What needs review?'},
  Product:{terms:/\b(launch|rollout|release|approval|roadmap|milestone|announcement|sign.off)\b/i,question:'What affects launch?'},
  Support:{terms:/\b(customers?|users?|tickets?|support|cases?|workaround|impact)\b/i,question:'What can we tell customers?'}
}
function departmentFocus(data,name){
  if(!Object.hasOwn(departments,name))return null
  const {terms,question}=departments[name]
  const tag='['+name.toLowerCase()+']'
  let index=data.comments.findIndex(c=>c.text.toLowerCase().startsWith(tag))
  if(index<0)index=data.comments.findIndex(c=>!/^\[(engineering|product|support)\]/i.test(c.text)&&terms.test(c.text))
  return {name,question,ref:index+1}
}
function personalFocus(data) {
  const g=data.graph||{}
  const mention=data.comments.findIndex(c=>c.forViewer)
  const team=departmentFocus(data,g.department)
  const tagIndex=g.tag?data.comments.findIndex(c=>c.text.toLowerCase().startsWith('['+g.tag.toLowerCase()+']')):-1
  const focus=team||{name:g.matchedTeam?g.label:data.relation,question:'What should I do?',ref:0}
  if(tagIndex!==-1)focus.ref=tagIndex+1
  if(mention!==-1){focus.ref=mention+1;focus.direct=true}
  if(!focus.ref&&!team&&!g.matchedTeam){
    // Role-based relevance without claiming a specific department membership.
    const signals=data.relation==='Assignee'?/\b(test|staging|fix|review|retry|rerun|implement|resolve|investigate)\w*\b/i:
      data.relation==='Reporter'?/\b(customer|impact|update|confirm|verify|support|affected)\w*\b/i:null
    const note=signals?data.comments.findIndex((c,i)=>i>0&&signals.test(c.text)):-1
    if(note<0)return null
    return {...focus,ref:note+1,byRole:true}
  }
  return focus
}
function personalReason(data) {
  const g=data.graph||{}
  if(data.localPreview)return 'Viewing as '+data.viewer+' for '+g.label+'. This local preview uses a sample team profile. Run '+data.run.id+'.'
  const role=data.relation==='Assignee'?'you own this work':data.relation==='Reporter'?'you reported this work':'you can see this work'
  const basis=g.configured?'Your configured Jira role is '+g.label+'. ':g.matchedTeam?'Teamwork Graph shows your membership in '+g.label+'. ':
    g.assigned?'Teamwork Graph also lists this issue among your assignments. ':'No single team match was available. '
  if(data.run){
    const brief=runBrief(data)
    return data.viewer+', '+role+' in Jira. '+basis+'Your '+brief.name+' briefing uses #'+
      data.run.commentId+', posted by '+data.comments[data.run.ref-1].author+'. '+
      (data.comments[data.run.ref-1].forViewer?'The publisher mentioned you in the handoff. ':'')+
      (data.graph?.missing?.length?'Unavailable graph data includes '+g.missing.join(', ')+'.':'')
  }
  const focus=personalFocus(data)
  const reason=focus?.byRole?'Your Jira role prioritizes #'+data.comments[focus.ref-1].id+'. ':''
  const note=data.comments.find(c=>c.forViewer)
  return data.viewer+', '+role+' in Jira. '+basis+reason+(note?'Comment #'+note.id+' mentions you directly. ':'')+
    (g.missing?.length?'Unavailable graph data includes '+g.missing.join(', ')+'.':'')
}
function runBrief(data,meeting=false){
  const run=data.run
  const team=data.graph?.matchedTeam&&data.graph.department
  const name=meeting?'Standup':Object.hasOwn(departments,team)?team:data.relation
  const next={
    Engineering:run.engineering,Product:run.product,Support:run.support,
    Assignee:'Review the result and own the next decision. '+run.risk,
    Reporter:'Check the outcome against your original request. '+(run.product||run.risk),
    Teammate:'Check with the issue owner before acting. '+run.risk,
    Standup:run.risk
  }[name]||run.risk
  const direct=!meeting&&data.comments.findIndex((c,i)=>c.forViewer && i+1!==run.ref &&
    c.id!==data.previousRun?.commentId && Date.parse(c.created)>=Date.parse(run.started))
  if(typeof direct==='number'&&direct>=0){
    const note=data.comments[direct].text
    return {name:'Direct mention',next:note.length>135?note.slice(0,132)+'…':note,ref:direct+1}
  }
  return {name,next,ref:run.ref}
}
// A short spoken sentence accompanies the full on-screen, cited answer.
function shortReply(result){
  if(result.speech)return result.speech
  const sentence=result.text.match(/^.*?[.!?](?:\s|$)/)?.[0].trim()||result.text
  return sentence.length<=145?sentence:'I’ve put the details and the source on screen.'
}
function workspaceSummary(e){
  const env=e.environment
  return 'Workspace at '+env.observed+' · '+env.platform+' '+env.arch+', Node '+env.node+
    '. Branch '+env.branch+', HEAD '+env.head+', baseline '+e.base+'. Working tree '+env.tree+'.'
}
function runAnswer(q,data,focus){
  const {run,previousRun}=data
  const reply=(text,refs=[run.ref],speech)=>({text,refs,...(speech?{speech}:{})})
  const evidence=run.evidence
  const website=evidence?.exercise==='website'
  if(website&&/hack|is .*s(?:afe|ecure)|guarantee|can .*attack|protected|security risk/i.test(q))
    return reply('Security cannot be guaranteed. '+run.verification+' '+run.risk,undefined,'These checks cover the local homepage. They cannot guarantee security.')
  if(website&&/polic|headers?|harden|what .*secur|security changes/i.test(q)){
    const passed=run.outcome==='completed'
    return reply(run.change+' '+run.verification+' '+run.risk,undefined,passed?'The homepage passed the local checks for content security, content type, and referrer policy.':'The homepage checks are incomplete.')
  }
  if(website&&/can we ship|release|go live|deploy|production/i.test(q))
    return reply((run.product||'')+' '+run.risk+' This coding run cannot establish release approval.',undefined,'Keep the launch decision open until production readiness is reviewed.')

  if(/environment|workspace|branch|working tree|node version|runtime|\bhead\b/i.test(q))
    return evidence?reply(workspaceSummary(evidence),undefined,'The workspace snapshot shows the runtime, branch, revision, and working tree.'):reply('No workspace snapshot was captured for this run.')
  if(/trace|timeline|commands?|tool calls?|what steps|execution steps/i.test(q))
    return evidence?reply(evidence.steps.join(' → '),undefined,'Here is the recorded sequence, from the start of the run through verification.'):reply('No execution trace was captured for this run.')
  if(/which tests? failed|failed tests|regressions|fail.*before|original failures/i.test(q)){
    if(!evidence?.failedBefore?.length)return reply('No individual baseline failures were recorded. '+run.verification)
    return reply('Failed before the fix · '+evidence.failedBefore.join(' · ')+'. '+run.verification,undefined,evidence.failedBefore.length+' checks failed before the change. '+run.verification.split('.')[0]+'.')
  }
  if(/previous run|last two|since (?:the )?(?:last|previous)|compare (?:runs|the runs)|between runs/i.test(q)){
    return previousRun?reply('Earlier run · '+previousRun.verification+' '+previousRun.change+
      ' Latest run · '+run.verification+' '+run.change,[previousRun.ref,run.ref]):
      reply('I found one visible run. '+run.verification)
  }
  if(/\b(task(?:ed)?|assignment|goal|objective|asked to|supposed to)\b/i.test(q))return reply(run.agent+' was assigned “'+run.task+'”.')
  if(/what (?:should|can|do|does|must) (?:i|we|my|our)|next step|what matters|my role|my action/i.test(q)){
    const view=focus||runBrief(data,true)
    return reply(view.name+' · '+view.next,[view.ref])
  }
  if(/why|rationale|reason|approach/i.test(q))return reply(run.reason)
  if(/customer|workaround|support/i.test(q))return reply(run.support||run.risk)
  if(/ship|release|rollout|deploy|launch|production|approv|announce/i.test(q))
    return reply((run.product||'')+' '+run.risk+' This coding run cannot establish release approval.')
  if(/unfinished|remaining|risk|blocked|blocker|left to do|pending/i.test(q))return reply(run.risk)
  if(/test|check|verif|passed|failed|failure/i.test(q))return reply(run.verification+' '+run.risk)
  if(/file|diff|revision|commit hash/i.test(q))return reply('Files · '+run.files+'. Revision · '+run.revision+'.',undefined,'I’ve shown the changed files and revision on screen.')
  if(/which agent|who (?:did|ran|posted)|run id|when did/i.test(q))
    return reply(run.agent+' · '+run.outcome+' · '+run.finished+'. Report posted by '+data.comments[run.ref-1].author+'. Run '+run.id)
  if(/chang|fix|implement|recap|summari[sz]e|happen|agent|finish|complete|result|latest|what did/i.test(q))
    return reply(run.agent+' · '+run.outcome+'. '+run.change+' '+run.verification,undefined,run.change)
}
function liveView(data, meeting, department) {
  const {key,summary,status,viewer,relation,assignee,comments}=data
  const clip=(s,n)=>s.length<=n?s:s.slice(0,n).replace(/\s+\S*$/,'')+'…'
  const lead=meeting?'Team update for '+key+'.':viewer.split(' ')[0]+', '+(relation==='Assignee'?'you own '+key:relation==='Reporter'?'you reported '+key:'here’s the update on '+key)+'.'
  const focus=relation==='Assignee'&&!meeting?'Check the latest update before changing the status.':'Owner: '+assignee+'.'
  const who=c=>c.author+(c.app?' · App':'')
  const latest=comments[0]
  const text=[lead,clip(summary,72)+'.',status+'.',latest?latest.author+' reports: '+clip(latest.text,114):'No visible comments yet.',focus].join(' ')
  const sources=[{id:key,type:'Jira',icon:'jira',title:summary,meta:'Assignee · '+assignee,detail:'Status: '+status+'. Last updated '+new Date(data.updated).toLocaleString()+'.',path:'/browse/'+key},
    ...comments.map(c=>({id:'#'+c.id,type:'Jira comment',icon:'chat',title:who(c),detail:meeting&&c.directed?'Direct note omitted from standup.':c.text,meta:new Date(c.created).toLocaleString(),path:'/browse/'+key+'?focusedCommentId='+c.id}))]
  for(const run of [data.run,data.previousRun].filter(Boolean)){
    const source=sources[run.ref]
    if(data.localPreview)source.type='Local report'
    source.title=run.agent+' · '+run.outcome+' · posted by '+source.title
    source.detail=[run.task,run.change,run.reason,run.verification,run.risk,
      ...Object.keys(departments).filter(name=>!meeting&&run[name.toLowerCase()]).map(name=>name+' · '+run[name.toLowerCase()]),
      'Files · '+run.files,'Revision · '+run.revision,'Run · '+run.id,run.finished,...(run.evidence?[workspaceSummary(run.evidence),...run.evidence.steps]:[])].join('\n')
  }
  const activity=comments.slice(0,3).map((c,i)=>({agent:who(c),text:clip(c.text,70),at:new Date(c.created).toLocaleDateString(undefined,{month:'short',day:'numeric'}),refs:[i+1],icon:c.app?'code':'chat'}))
  for(const [i,c] of (data.context||[]).entries())sources.push({
    id:c.type+' '+(i+1),type:c.type,icon:'branch',title:c.title,detail:c.text,
    path:c.path,meta:'Teamwork Graph'+(c.when?' · '+new Date(c.when).toLocaleDateString():'')
  })
  const audience=data.run?runBrief(data,meeting):meeting?null:department?departmentFocus(data,department):personalFocus(data)
  return {text, sources, activity, topic:summary, status, key, department:audience}
}
function liveAnswer(q, data, previous='', department=null) {
  if (/^(why|how so|tell me more|explain that|and why|what about that)[.?! ]*$/i.test(q)&&previous) q=previous
  if(/why (?:this (?:brief|update)|me\b|am i|did you (?:pick|choose|show|brief|tailor|personali))|personaliz|personalis|my team|teamwork graph/i.test(q))
    return {text:personalReason(data),refs:[0]}
  if(/\b(who are you|introduce yourself|what are you|your name)\b/i.test(q))
    return {text:'I’m AMAgent, your Jira handoff agent. I can walk you through '+data.key+', check your understanding and show you the sources.',refs:[0]}
  if(data.run&&!/bitbucket|confluence|pull request/i.test(q)){
    const answer=runAnswer(q,data,department)
    if(answer)return answer
  }
  if(/\b(task(?:ed)?|assignment|goal|objective|asked to|supposed to)\b/i.test(q))
    return {text:'The task on '+data.key+' is “'+data.summary+'”. '+(data.assignee==='Unassigned'?'It has no assignee.':'Jira lists '+data.assignee+' as the assignee.'),refs:[0]}
  const topic=/confluence|decision (?:page|note)|document/i.test(q)?'page':/bitbucket|commit|pull request|code change/i.test(q)?'change':''
  if(topic){
    const i=(data.context||[]).findIndex(c=>topic==='page'?c.type==='Confluence':c.type!=='Confluence'&&(!/bitbucket/i.test(q)||c.type==='Bitbucket'))
    if(i<0)return {text:'No matching '+(topic==='page'?'Confluence page':'code change')+' was returned for this work item.',refs:[0]}
    const c=data.context[i]
    return {text:c.type+' · '+c.title+' — '+c.text,refs:[data.comments.length+i+1]}
  }
  if(!department&&/what (should|do) (i|we) do|next steps?|my next step/i.test(q)){
    const latest=data.comments[0]
    return {text:(data.relation==='Assignee'?'You own '+data.key+'. Review the evidence before changing the status.':'The issue is '+data.status+'. Owner: '+data.assignee+'.')+
      (latest?' '+latest.author+' reported “'+latest.text+'”':''),refs:latest?[0,1]:[0]}
  }
  if(department&&(q.toLowerCase().replace(/[?.! ]+$/,'')===department.question?.toLowerCase().slice(0,-1)||
    /\b(what should (i|we) do|my next step|our next step|my team|what matters|what do i do|what can (i|we) tell|customer impact|next steps?)\b/i.test(q))){
    const {name,ref}=department
    if(!ref)return {text:'No visible '+name+' report for '+data.key+'. '+(data.assignee==='Unassigned'?'This issue is unassigned.':'Check with '+data.assignee+' for next steps.'),refs:[0]}
    const report=data.comments[ref-1]
    const latest=data.comments[0]
    return {text:name+' · '+report.author+' wrote “'+report.text+'”'+(ref>1?' Latest update from '+latest.author+': “'+latest.text+'”':''),refs:ref>1?[ref,1]:[ref]}
  }
  if (/\b(what changed|recap|summari[sz]e|catch me up|what happened|what did (?:the )?(?:agents?|they) do)\b/i.test(q)&&data.comments.length){
    const recent=data.comments.slice(0,2)
    return {text:recent.map(c=>c.author+' reported “'+c.text.slice(0,200)+(c.text.length>200?'…':'')+'”').join(' '),refs:recent.map((_,i)=>i+1)}
  }
  if (/\b(ship|release|rollout|deploy|launch|approval|blocked|blockers?)\b/i.test(q)) {
    const index=data.comments.findIndex(c=>/\b(ship|release|rollout|deploy|production|launch|approval|sign.off|block|hold|paused|waiting)/i.test(c.text))
    if(index===-1)return {text:'The issue is '+data.status+'. No visible comment confirms a release decision.',refs:[0]}
    const report=data.comments[index]
    return {text:'The latest release-related report is from '+report.author+'. “'+report.text+'”',refs:[index+1]}
  }
  if (/\b(who owns|owner|assignee|assigned to|status|state)\b/i.test(q)) return {text:data.key+' is '+data.status+'. Assignee: '+data.assignee+'.',refs:[0]}
  const terms=[...new Set(q.toLowerCase().match(/[a-z0-9]{3,}/g)||[])].filter(t=>!['the','what','was','who','are','does','and','how','for','this','did','has','can','about','why','which','have','with'].includes(t))
  const matches=data.comments.map((c,i)=>({c,i,score:terms.filter(t=>{const root=t.replace(/(ing|ed|s)$/,'');return c.text.toLowerCase().includes(root.length<3?t:root)}).length})).filter(m=>m.score).sort((a,b)=>b.score-a.score)
  const match=/latest|last update|most recent/i.test(q)?{c:data.comments[0],i:0}:matches[0]
  if (!match?.c) return {text:'No matching evidence in the latest visible comments for '+data.key+'. Try “What changed?” or “Who owns this?”',refs:[0]}
  return {text:match.c.author+' wrote “'+match.c.text+'”',refs:[1+match.i]}
}
if (typeof module!=='undefined') module.exports={shortReply,liveView,liveAnswer,departmentFocus,personalFocus,personalReason,runBrief}
