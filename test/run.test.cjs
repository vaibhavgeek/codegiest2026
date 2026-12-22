const test=require('node:test')
const assert=require('node:assert/strict')
const {reportBody,parseReport,findRuns,attachRuns}=require('../src/run')
const {publish,bindIssue}=require('../agent/jira.cjs')
const {summarize}=require('../src/brief')
const {liveAnswer}=require('../web/live')

const run=(over={})=>({id:'11111111-2222-4333-8444-555555555555',issueKey:'APD-1',agent:'Codex',
  task:'Prevent duplicate checkout charges',outcome:'completed',change:'Retries reuse one in-flight charge per order.',
  reason:'A cached promise per order stops parallel retries from charging twice.',
  verification:'5 of 5 tests passed. node --test payment.spec.cjs (exit 0). Before the change, 2 of 5 tests passed.',
  risk:'Production release still needs a human approval.',engineering:'Review payment.cjs.',
  product:'Release stays on hold until approval.',support:'Keep duplicate-charge cases open.',
  files:'payment.cjs',revision:'Isolated checkout exercise',
  started:'2026-12-22T10:00:00.000Z',finished:'2026-12-22T10:05:00.000Z',...over})
const comment=(id,r,author='bot',created=r.finished)=>({id,created,author:{accountId:author,displayName:'Publisher'},body:reportBody(r)})

test('the Jira report round-trips every structured field',()=>{
  const r=run()
  assert.deepEqual(parseReport(reportBody(r),'APD-1'),r)
  assert.equal(parseReport(reportBody(r),'APD-2'),undefined)
})
test('reports reject incomplete runs and multiline fields',()=>{
  assert.throws(()=>reportBody(run({risk:''})))
  assert.throws(()=>reportBody(run({change:'one\ntwo'})))
  assert.throws(()=>reportBody(run({outcome:'approved'})))
})
test('a late delivery from an older run does not supersede the newer run',()=>{
  const older=run({id:'aaaaaaaa-2222-4333-8444-555555555555',started:'2026-12-22T08:00:00.000Z',finished:'2026-12-22T11:00:00.000Z',outcome:'blocked'})
  const newer=run({id:'bbbbbbbb-2222-4333-8444-555555555555',started:'2026-12-22T09:00:00.000Z',finished:'2026-12-22T09:30:00.000Z'})
  const [current,previous]=findRuns([comment('2',older),comment('1',newer)],'APD-1')
  assert.equal(current.id,newer.id)
  assert.equal(previous.id,older.id)
})
test('reports from another author or edited by someone else are ignored',()=>{
  const forged=comment('3',run(),'intruder')
  const edited={...comment('4',run()),updateAuthor:{accountId:'intruder'}}
  assert.deepEqual(findRuns([forged,edited],'APD-1','bot'),[])
  assert.equal(findRuns([comment('5',run())],'APD-1','bot').length,1)
})
test('the run report drives answers with a citation to its comment',()=>{
  const issue={key:'APD-1',fields:{summary:'Prevent duplicate checkout payments',status:{name:'In progress'},
    assignee:{accountId:'me',displayName:'Vaibhav'},reporter:{accountId:'me'},updated:'2026-12-22'}}
  const comments=[{id:'90',created:'2026-12-22T10:06:00.000Z',author:{accountId:'x',displayName:'QA'},body:'Unrelated note'},comment('89',run())]
  const data=attachRuns(summarize(issue,comments,{accountId:'me',displayName:'Vaibhav'}),findRuns(comments,'APD-1'))
  assert.equal(data.run.ref,2)
  assert.equal(data.agentTask,run().task)
  const why=liveAnswer('Why did you change the retry logic?',data)
  assert.match(why.text,/cached promise/)
  assert.deepEqual(why.refs,[2])
  assert.match(liveAnswer('Which tests ran?',data).text,/5 of 5/)
  assert.match(liveAnswer('Was this approved for release?',data).text,/cannot establish release approval/)
})

function fakeJira({failAfterWrite=false}={}){
  const comments=[]
  const jira=async(path,body)=>{
    if(path==='myself')return {accountId:'bot'}
    if(path.startsWith('issue/APD-1?'))return {key:'APD-1',id:'10001',fields:{assignee:{accountId:'me',displayName:'Vaibhav'},reporter:null}}
    if(body){
      const c={id:String(100+comments.length),author:{accountId:'bot'},body:body.body}
      comments.unshift(c)
      if(failAfterWrite)throw Error('timeout')
      return c
    }
    if(path.startsWith('issue/APD-1/comment'))return {comments,total:comments.length}
    throw Error('unexpected '+path)
  }
  return {jira,comments}
}
test('publishing is idempotent across retries',async()=>{
  const {jira,comments}=fakeJira()
  const binding=await bindIssue(jira,'APD-1',['assignee'])
  const first=await publish(jira,run(),binding)
  assert.equal(await publish(jira,run(),binding),first)
  assert.equal(comments.length,1)
  assert.equal(comments[0].body.content.at(-1).content.at(-1).type,'mention')
})
test('a timeout after Jira accepted the comment reconciles instead of duplicating',async()=>{
  const {jira,comments}=fakeJira({failAfterWrite:true})
  const id=await publish(jira,run(),{publisher:'bot',recipients:[]})
  assert.equal(id,'100')
  assert.equal(comments.length,1)
})
test('binding fails when a requested recipient is missing',async()=>{
  const {jira}=fakeJira()
  await assert.rejects(bindIssue(jira,'APD-1',['reporter']),/reporter/)
})
