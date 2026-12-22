// The producer and the Forge reader share this human-readable Jira format.
// All fields come from the run or the local verifier. Jira supplies authorship.
const fields = {
  issueKey: 'Issue', task: 'Assignment', agent: 'Agent', outcome: 'Outcome',
  change: 'Change', reason: 'Reason', verification: 'Verification', risk: 'Remaining work',
  engineering: 'Engineering', product: 'Product', support: 'Support',
  files: 'Changed files', revision: 'Revision', started: 'Started', finished: 'Finished'
}
const outcomes = ['completed', 'blocked', 'failed', 'cancelled']
const marker = 'AMAgent run v1 · '
const shared = 'AMAgent run v2 · '
const privateFields=['engineering','product','support']
const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)

function validRun(run) {
  return validId(run.id) && outcomes.includes(run.outcome) &&
    /^[A-Z][A-Z0-9_]*-[1-9]\d*$/.test(run.issueKey) &&
    Object.keys(fields).every(key => typeof run[key] === 'string' && run[key].trim() &&
      run[key].length <= (key==='task'?4000:500) && !/[\r\n]/.test(run[key])) &&
    Date.parse(run.started) <= Date.parse(run.finished)
}

function paragraph(text) {
  return {type:'paragraph',content:[{type:'text',text}]}
}

function reportBody(run, recipients = [], sharedOnly=false) {
  if (!validRun(run)) throw Error('Incomplete agent report')
  const content = [paragraph((sharedOnly?shared:marker) + run.id)]
  for (const [key,label] of Object.entries(fields)) if(!sharedOnly||!privateFields.includes(key))content.push(paragraph(label + ': ' + run[key]))
  const invite = paragraph('Open AMAgent on this issue to play your briefing and ask questions.')
  for (const user of recipients) {
    invite.content.push({type:'text',text:' '},
      {type:'mention',attrs:{id:user.accountId,text:'@'+user.displayName}})
  }
  content.push(invite)
  return {type:'doc',version:1,content}
}

function parseReport(body, issueKey) {
  if (body?.type !== 'doc' || !Array.isArray(body.content)) return
  const line = block => Array.isArray(block?.content)
    ? block.content.map(item => item?.type === 'text' ? item.text : '').join('').trim() : ''
  const header = line(body.content[0])
  const common=header.startsWith(shared)
  if (!common&&!header.startsWith(marker)) return
  const run = {id:header.slice(marker.length)}
  let index = 1
  for (const [key,label] of Object.entries(fields)) {
    if(common&&privateFields.includes(key))continue
    const row = line(body.content[index++])
    if (!row.startsWith(label + ': ')) return
    run[key] = row.slice(label.length + 2)
  }
  if(common){
    // Only shared facts go on the issue. Notifications carry the agent's
    // original team instructions directly to their configured recipients.
    run.engineering='Review '+(run.files||'the changes').slice(0,95)+' against the recorded verification.'
    run.product='Check release readiness. '+(run.risk||'').slice(0,180)
    run.support='Confirm customer impact before sharing an update. '+(run.change||'').slice(0,150)
  }
  if (run.issueKey === issueKey && validRun(run)) return run
}

function findRuns(comments, issueKey, publisher) {
  const runs = new Map()
  for (const comment of comments) {
    if (publisher && (comment.author?.accountId !== publisher ||
        (comment.updateAuthor && comment.updateAuthor.accountId !== publisher))) continue
    const run = parseReport(comment.body,issueKey)
    if (run && !runs.has(run.id)) runs.set(run.id,{...run,commentId:comment.id})
  }
  // A late delivery from an older run must not supersede a newer assignment.
  return [...runs.values()].sort((a,b) => Date.parse(b.started)-Date.parse(a.started) ||
    Date.parse(b.finished)-Date.parse(a.finished)).slice(0,2)
}

function attachRuns(data,runs) {
  const [current,previous] = runs.map(run => ({
    ...run,ref:data.comments.findIndex(c => c.id === run.commentId)+1
  }))
  if (!current?.ref) return data
  return {...data,run:current,agentTask:current.task,...(previous?.ref?{previousRun:previous}:{})}
}

function validEvidence(value,run){
  if(!value||value.version!==1||value.id!==run.id||value.issueKey!==run.issueKey)return false
  const text=s=>typeof s==='string'&&s.length<=600&& !/[\r\n]/.test(s)
  const strings=a=>Array.isArray(a)&&a.length<=30&&a.every(text)
  const e=value.environment
  if(value.screenshots){
    for(const phase of ['before','after']){
      const image=value.screenshots[phase]
      if(!text(image?.status))return false
      if(image.status==='captured'&&(!/^[a-f0-9]{64}$/.test(image.sha256)||!Number.isInteger(image.parts)||image.parts<1||image.parts>7))return false
    }
  }
  return !!e&&text(value.base)&&strings(value.steps)&&strings(value.failedBefore)&&strings(value.tests)&&
    ['node','platform','arch','branch','head','tree','observed'].every(k=>text(e[k]))&&Number.isFinite(Date.parse(e.observed))
}

module.exports = {validEvidence,reportBody,parseReport,findRuns,attachRuns,validId}
