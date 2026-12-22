const test = require('node:test')
const assert = require('node:assert/strict')
const {summarize, normalizeKey}=require('../src/brief')
const {liveView, liveAnswer}=require('../web/live')
const {answer, people, evidence}=require('../web/core')
const user={accountId:'u1',displayName:'Rina Lee'}
const issue={key:'PAY-3',fields:{summary:'Retry update',status:{name:'In review'},assignee:user,reporter:{accountId:'u2'},updated:'2026-12-20'}}
const comments=[{id:'12',created:'2026-12-21',author:{displayName:'QA',accountType:'app'},body:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Two checks failed.'}]},{type:'paragraph',content:[{type:'mention',attrs:{text:'@Rina'}},{type:'text',text:' please review.'}]}]}},{id:'11',author:user,body:'No duplicates on staging.'}]
const live=summarize(issue,comments,user)
test('accepts Jira issue keys only',()=>{
  assert.equal(normalizeKey('pay-34'),'PAY-34')
  for(const key of ['','PAY-1/comment','PAY-0',null,{'key':'PAY-3'}])assert.throws(()=>normalizeKey(key))
})
test('matches the real viewer and preserves attribution in Atlassian documents',()=>{
  assert.equal(live.relation,'Assignee')
  assert.equal(live.comments[0].text,'Two checks failed. @Rina please review.')
  assert.equal(live.comments[0].app,true)
  assert.equal(live.comments[1].app,false)
  assert.equal(summarize(issue,[],{accountId:'u2'}).relation,'Reporter')
  assert.equal(summarize(issue,[],{accountId:'u3'}).relation,'Teammate')
})
test('personal and meeting contexts have separate greetings',()=>{
  assert.match(liveView(live,false).text,/Rina, you own PAY-3/)
  assert.match(liveView(live,true).text,/Team update for PAY-3/)
})
test('linked citations reference the correct Jira comment',()=>{
  const view=liveView(live,false)
  const result=liveAnswer('Did staging have duplicates?',live)
  assert.equal(view.sources[result.refs[0]].path,'/browse/PAY-3?focusedCommentId=11')
  assert.equal(liveAnswer('Who owns this?',live).refs[0],0)
  assert.match(liveAnswer('Latest update',live).text,/Two checks failed/)
})
test('missing evidence never substitutes sample data',()=>{
  const empty=summarize({...issue,fields:{...issue.fields,assignee:null}},[],user)
  assert.match(liveView(empty,false).text,/No visible comments/)
  assert.match(liveAnswer('Did staging pass?',empty).text,/No matching evidence/)
  assert.equal(empty.assignee,'Unassigned')
})
test('one demo run produces different actions and inspectable evidence',()=>{
  const actions=new Set()
  for(const role of Object.keys(people)){
    actions.add(answer('What should I do?',role).text)
    for(const q of ['Can we ship?','What failed?','Customer impact?','Who owns what?']){
      const {refs}=answer(q,role)
      assert.ok(refs.length&&refs.every(i=>evidence[i]))
    }
  }
  assert.equal(actions.size,4)
  assert.deepEqual(answer('How much did it cost?','support').refs,[])
})
