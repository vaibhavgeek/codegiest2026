const {reportBody,parseReport} = require('../src/run')

function jiraClient(site, credentials, request=fetch) {
  if (!/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/.test(site)) throw Error('Use a Jira Cloud site hostname.')
  const oauth=credentials?.bearer&&/^[a-f0-9-]{36}$/i.test(credentials.cloudId)
  if(!oauth&&(!credentials?.email||!credentials.token))throw Error('Sign in with AMAgent jira_login before publishing.')
  const auth=oauth?'Bearer '+credentials.bearer:'Basic '+Buffer.from(credentials.email+':'+credentials.token).toString('base64')
  const origin=oauth?'https://api.atlassian.com/ex/jira/'+credentials.cloudId:'https://'+site
  return async function jira(path, body, method=body?'POST':'GET') {
    const response = await request(origin+'/rest/api/3/'+path,{
      method,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:auth,Accept:'application/json','Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})
    })
    if(!response.ok){
      const message=response.status===401?'Jira login expired or rejected. Sign in again with AMAgent jira_login.':
        response.status===403?'Jira denied access. Check permissions on the selected project or issue.':'Jira returned HTTP '+response.status
      throw Object.assign(Error(message),{status:response.status})
    }
    if(response.status===204||method==='PUT'||path.endsWith('/notify'))return
    return response.json()
  }
}

async function bindIssue(jira, key, roles) {
  const [issue, self] = await Promise.all([
    jira('issue/'+key+'?fields=summary,assignee,reporter'),jira('myself')
  ])
  if (issue.key !== key || !issue.id || !self.accountId) throw Error('Jira issue or publisher did not match.')
  const recipients = new Map()
  for (const role of roles) {
    const user = issue.fields[role]
    if (!user?.accountId) throw Error('No Jira user for '+role)
    recipients.set(user.accountId, {accountId:user.accountId,displayName:user.displayName})
  }
  return {issueId:issue.id,publisher:self.accountId,recipients:[...recipients.values()]}
}

async function existing(jira, key, id, publisher) {
  let offset = 0
  while (true) {
    const page = await jira('issue/'+key+'/comment?orderBy=-created&startAt='+offset+'&maxResults=100')
    if (!Array.isArray(page.comments)||!Number.isInteger(page.total)) throw Error('Unexpected Jira comment page')
    for (const comment of page.comments) {
      if (comment.author?.accountId===publisher && parseReport(comment.body,key)?.id===id) return comment.id
    }
    offset+=page.comments.length
    if (offset>=page.total) return
    if (!page.comments.length) throw Error('Incomplete Jira history')
  }
}

async function publish(jira,run,binding) {
  const {issueKey:key,id}=run
  const prior=await existing(jira,key,id,binding.publisher)
  if (prior) return prior
  try {
    const comment=await jira('issue/'+key+'/comment',{body:reportBody(run,binding.recipients,true)})
    if (!comment.id) throw Error('Missing Jira comment ID')
    return comment.id
  } catch (error) {
    // Reconcile a lost response after a successful write before offering retry.
    const found=await existing(jira,key,id,binding.publisher)
    if (found) return found
    throw error
  }
}
module.exports={jiraClient,bindIssue,publish}
