function plain(node) {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (node.type === 'text') return node.text
  if (node.type === 'mention') return node.attrs?.text || ''
  if (node.type === 'hardBreak') return ' '
  return (node.content || []).map(plain).join('') + (['paragraph','heading','listItem'].includes(node.type) ? ' ' : '')
}
function normalizeKey(key) {
  if (typeof key !== 'string' || !/^[a-z][a-z0-9_]*-[1-9]\d*$/i.test(key)) throw new Error('Provide a Jira issue key.')
  return key.toUpperCase()
}
function mentions(node,id){
  if(!node)return false
  if(node.type==='mention'&&(id===null?!!node.attrs?.id:!!id&&node.attrs?.id===id))return true
  return Array.isArray(node.content)&&node.content.some(child=>mentions(child,id))
}
function summarize(issue, comments, viewer) {
  const f = issue.fields
  const relation = viewer.accountId && viewer.accountId === f.assignee?.accountId ? 'Assignee'
    : viewer.accountId && viewer.accountId === f.reporter?.accountId ? 'Reporter' : 'Teammate'
  return {
    key:issue.key, summary:f.summary, status:f.status.name,
    ...(f.assignee?.accountType==='app'?{agentTask:f.summary}:{}),
    viewer:viewer.displayName, relation, assignee:f.assignee?.displayName || 'Unassigned',
    updated:issue.fields.updated,
    comments:comments.map(c=>({
      id:c.id, author:c.author?.displayName || 'Former user', app:c.author?.accountType==='app',
      forViewer:mentions(c.body,viewer.accountId),directed:mentions(c.body,null),
      mine:!!viewer.accountId&&c.author?.accountId===viewer.accountId,
      text:plain(c.body).replace(/\s+/g,' ').trim().slice(0,900), created:c.created
    })).filter(c=>c.text)
  }
}
module.exports = {summarize,normalizeKey,plain}
