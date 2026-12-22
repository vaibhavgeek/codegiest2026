const test=require('node:test')
const assert=require('node:assert/strict')
const {enrich,identity,decisionText,changesFrom}=require('../src/graph')
const {summarize}=require('../src/brief')
const {personalFocus,personalReason,liveView,liveAnswer}=require('../web/live')
const {checkpoints}=require('../web/check')
const checkpoint=(...args)=>{const all=checkpoints(...args);return all.find(q=>q.label==='Your update')||all.find(q=>q.label==='The latest report')||all.at(-1)}
const {jiraScenes}=require('../motion/scenes')
const {workflowIssue}=require('../web/workflow')

const user={accountId:'viewer-430',displayName:'Jules Park'}
const site='site-one'
const ari='ari:cloud:jira:site-one:issue/1005'
const connection=(...nodes)=>({edges:nodes.map(node=>({node}))})
const c=(id,body)=>({id,body,author:{displayName:'QA',accountId:'another'},created:'2026-12-22'})
const issue={id:'1005',key:'APD-1',fields:{summary:'Checkout retries',status:{name:'Review'},assignee:user,
  description:{type:'doc',content:[{type:'inlineCard',attrs:{url:'https://demo.atlassian.net/wiki/spaces/ABC/pages/783/Decision'}}]}}}
const comments=[c('44','46 of 48 tests passed. Two mobile checks failed. Production is on hold.'),
 c('43','[Support] Hold cases open and collect order IDs.'),
 c('42','[Product] Wait for release approval before announcing.'),
 c('41','[Engineering] Review the timeout and rerun both checks.')]
const adf=(...texts)=>JSON.stringify({type:'doc',content:texts.map(text=>({type:'paragraph',content:[{type:'text',text}]}))})
const doc=(pageId,title,body)=>({pageId,title,status:'CURRENT',webUrl:'https://demo.atlassian.net/wiki/spaces/ABC/pages/'+pageId,
 content:{atlasDocFormat:{value:adf('Overview of the planned change.',body)}}})
async function fromGraph(team,override={}){
 const calls=[]
 const client={requestTeamworkGraph:async(q,vars)=>{
  calls.push({q,vars})
  if(override.error||override.partial&&q.includes('atlassianUserContent'))return {ok:false,status:403}
  const data=q.includes('atlassianUserInTeams')?
    {teams:connection({displayName:team}),assigned:connection({id:ari})}:
    q.includes('jiraWorkItemDevelopmentArtifacts')?
    {changes:connection({__typename:'ExternalCommit',hash:'a8bc321909',message:'Retry uses original payment ID.',url:'https://bitbucket.org/acme/payments/commits/a8bc321909'})}:
    {pages:connection(doc('783','Payments decision','Decision: mobile release paused.'),
      doc('777','APD-10 unrelated page','Hidden unrelated note'),doc('778','APD-1 release','Decision: wait for sign-off.'))}
  return {ok:true,json:async()=>({data})}
 }}
 const raw=override.comments||comments
 const result=await enrich(summarize(issue,raw,user),{client,viewer:user,issue,comments:raw,cloudId:site})
 return {result,calls}
}
test('uses user and work item ARIs and returns only linked or exactly keyed graph evidence',async()=>{
 const {result,calls}=await fromGraph('Customer Support')
 assert.equal(calls.length,4)
 for(const {q,vars} of calls){
  assert.ok(q.includes('edges')&&q.includes('node'))
  assert.ok(!q.includes('cypherQuery'))
  if(q.includes('jiraWorkItemDevelopmentArtifacts'))assert.equal(vars.issue,ari)
  else assert.equal(vars.user,'ari:cloud:identity::user/'+user.accountId)
 }
 assert.equal(result.graph.assigned,true)
 assert.equal(result.graph.department,'Support')
 assert.deepEqual(result.context.map(x=>x.type),['Bitbucket','Confluence','Confluence'])
 assert.equal(result.context[1].text,'Decision: mobile release paused.')
 assert.equal(JSON.stringify(result).includes('unrelated'),false)
 assert.equal(JSON.stringify(result).includes('viewer-430'),false)
 assert.match(personalReason(result),/membership in Customer Support/)
 const view=liveView(result,false)
 assert.equal(view.department.ref,2)
 assert.match(view.sources[liveAnswer('What is the Confluence decision?',result).refs[0]].path,/pages\/783/)
 assert.match(view.sources[liveAnswer('Which Bitbucket commit?',result).refs[0]].path,/bitbucket.org/)
})
test('different memberships select different evidence in the same work item and different quiz answers',async()=>{
 for(const [team,tag,source] of [['Payments Engineering','Engineering','Bitbucket'],['Product','Product','Confluence'],['Support','Support','Confluence']]){
  const {result}=await fromGraph(team)
  const {department,sources}=liveView(result,false)
  const seq=jiraScenes(result,false,department)
  assert.equal(sources[seq[1].ref].type,source)
  assert.ok(seq[0].label.includes(team))
  const quiz=checkpoint(result,seq,department)
  assert.match(quiz.question,new RegExp(tag))
  assert.equal(seq[quiz.after].ref,quiz.ref)
  assert.equal(quiz.options[quiz.correct],sources[quiz.ref].detail.replace(/^\[.*?\] /,''))
  assert.match(seq.at(-2).body,/46 of 48/)
  assert.equal(seq.at(-2).ref,1)
  assert.match(liveAnswer('What should I do?',result,'',department).text,new RegExp(tag))
 }
})
test('an actual Atlassian mention takes precedence over a department report',async()=>{
 const mention=c('99',{type:'doc',content:[{type:'mention',attrs:{id:user.accountId,text:'@Jules'}},{type:'text',text:' check the incident timeline'}]})
 const {result}=await fromGraph('Support',{comments:[...comments,mention]})
 assert.equal(personalFocus(result).ref,5)
 assert.equal(personalFocus(result).direct,true)
 assert.match(personalReason(result),/#99/)
 assert.match(liveAnswer('What should I do?',result,'',personalFocus(result)).text,/incident timeline/)
 assert.equal(liveView(result,true).department,null)
})
test('partial and denied graph reads preserve Jira without substituting a fictional team',async()=>{
 const {result}=await fromGraph('Product',{error:true})
 assert.deepEqual(result.context,[])
 assert.equal(result.graph.matchedTeam,false)
 assert.equal(result.graph.label,'Assignee')
 assert.equal(result.graph.missing.length,3)
 assert.match(personalReason(result),/Jira role/)
 assert.equal(personalFocus(result).byRole,true)
 assert.equal(personalFocus(result).ref,4)
 const partial=(await fromGraph('Product',{partial:true})).result
 assert.deepEqual(partial.graph.missing,['Confluence'])
 assert.equal(partial.context[0].type,'Bitbucket')
 assert.equal(partial.graph.department,'Product')
 assert.match(liveAnswer('Show Confluence',partial).text,/No matching/)
})
test('ambiguous teams, invalid bodies and unrecognized commit hosts fail conservatively',()=>{
 assert.equal(identity(['Product','Support'],'Teammate',[]).label,'Teammate')
 assert.equal(decisionText({content:{atlasDocFormat:{value:'invalid'}}}),'')
 const data=changesFrom(connection({__typename:'ExternalCommit',url:'https://bitbucket.org.other.example/path',message:'Patch'}))
 assert.equal(data[0].type,'Commit')
 assert.equal(data[0].path,undefined)
})
test('quiz respects pending approval and its exact citation before and after the test rerun',()=>{
 for(const passed of [false,true]){
  const data=workflowIssue(passed)
  const seq=jiraScenes(data,true)
  const quiz=checkpoint(data,seq,null,true)
  assert.equal(quiz.ref,1)
  assert.equal(quiz.after,seq.length-2)
  assert.match(quiz.options[quiz.correct],/hold/)
  assert.match(quiz.why,passed?/48 of 48/:/46 of 48/)
  assert.equal(liveView(data,true).sources[quiz.ref].id,passed?'#105':'#104')
 }
})
test('numeric, chronology, and unassigned fallback questions refer to evidence on screen',()=>{
 const data=workflowIssue()
 data.comments=[{id:'90',author:'QA',text:'7 of 9 checks passed.'}]
 const ask=()=>checkpoint(data,jiraScenes(data,false),null)
 assert.equal(ask().options[ask().correct],'7 of 9')
 data.comments=[{id:'91',author:'QA',text:'Rerun complete.'},...data.comments]
 assert.equal(ask().options[ask().correct],'Rerun complete.')
 data.comments=[];data.assignee='Unassigned';data.relation='Reporter'
 assert.equal(ask().ref,0)
 assert.equal(ask().options[ask().correct],'No one yet')
 assert.match(jiraScenes(data,false)[0].say,/No assignee/)
})

