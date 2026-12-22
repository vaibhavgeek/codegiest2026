const test=require('node:test')
const assert=require('node:assert/strict')
const {workflowIssue}=require('../web/workflow')
const {liveView,liveAnswer,departmentFocus}=require('../web/live')
const {jiraScenes}=require('../motion/scenes')

test('different demo viewers see the same conversation under their own names',()=>{
  const data=['Engineering','Product','Support'].map(team=>workflowIssue(false,team))
  assert.deepEqual(data.map(i=>i.viewer),['Maya Chen','Alex Rivera','Sam Patel'])
  assert.deepEqual(data.map(i=>i.relation),['Assignee','Reporter','Teammate'])
  for(const issue of data)assert.deepEqual(issue.comments,data[0].comments)
})

test('each team gets a different source and the same current QA outcome',()=>{
  for(const passed of [false,true]){
    const data=workflowIssue(passed)
    const refs=[]
    for(const team of ['Engineering','Product','Support']){
      const view=liveView(data,false,team)
      const focus=view.department
      const scenes=jiraScenes(data,false,focus)
      refs.push(focus.ref)
      assert.equal(scenes[1].ref,focus.ref)
      assert.ok(scenes[1].body.startsWith('['+team+']'))
      assert.deepEqual(scenes[2].stats,{passed:passed?48:46,total:48})
      assert.equal(scenes[2].ref,1)
      assert.equal(view.sources[scenes[2].ref].id,passed?'#105':'#104')
      for(const q of [focus.question,'What should I do?']){
        const response=liveAnswer(q,data,'',focus)
        assert.ok(response.text.includes('['+team+']'))
        assert.deepEqual(response.refs,[focus.ref,1])
      }
      const answer=liveAnswer('Can we ship?',data,'',focus)
      assert.match(answer.text,passed?/approval is still pending/:/Production is on hold/)
      assert.deepEqual(answer.refs,[1])
    }
    assert.equal(new Set(refs).size,3)
  }
})
test('standup drops department and viewer context, missing sources stay missing',()=>{
  const data=workflowIssue()
  const view=liveView(data,true,'Support')
  assert.equal(view.department,null)
  assert.equal(jiraScenes(data,true,departmentFocus(data,'Support'))[0].say.includes('Maya'),false)
  const empty={...data,comments:[]}
  const focus=departmentFocus(empty,'Product')
  assert.equal(focus.ref,0)
  assert.match(liveAnswer('What should I do?',empty,'',focus).text,/No visible Product report/)
  assert.match(jiraScenes(empty,false,focus).at(-1).body,/No matching Product/)
})
test('untagged reports match by topic and recent changes keep their source',()=>{
  const data=workflowIssue(true)
  data.comments=[{text:'Ticket reopened by a customer',author:'Sam'},...data.comments.slice(0,2)]
  const support=departmentFocus(data,'Support')
  assert.equal(support.ref,1)
  const seq=jiraScenes(data,false,support)
  assert.deepEqual(seq.map(s=>s.ref),[0,2,1,0])
  assert.equal(departmentFocus(data,'Product').ref,2)
  data.comments[0].text='90 of 48 tests passed'
  assert.equal(jiraScenes(data,false)[2].stats,null)
})
