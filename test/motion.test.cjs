const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {demoScenes,jiraScenes,sceneAt}=require('../motion')
const {answer,people,evidence}=require('../web/core')
const {liveAnswer}=require('../web/live')
const scripts=require('../web/scripts.json')
const clips=require('../web/replies.json')
const data={key:'OPS-15',summary:'Improve search',viewer:'Lee Fox',relation:'Assignee',assignee:'Lee Fox',status:'In Review',comments:[
  {text:'Production approval is pending.',author:'Pat'},
  {text:'Regression tests passed.',author:'Test runner'}
]}
test('video scene changes match the voice and source record',()=>{
  const scenes=demoScenes('engineering')
  assert.deepEqual([0,3.66,7,10.54,12.1].map(t=>sceneAt(scenes,t)),[0,1,2,3,4])
  assert.equal(evidence[scenes[sceneAt(scenes,8)].ref].id,'Build #893')
  for(const key of Object.keys(scripts)){
    assert.equal(fs.readFileSync('AMAgent-'+key+'.mp4').subarray(4,8).toString(),'ftyp')
    assert.ok(demoScenes(key).every(s=>evidence[s.ref]))
  }
})
test('the viewer, visible reports and current status determine the Jira frames',()=>{
  const seq=jiraScenes(data,false)
  assert.match(seq[0].say,/you own/)
  assert.equal(seq[1].ref,2)
  assert.equal(seq[2].body,data.comments[0].text)
  assert.equal(seq.at(-1).title,data.status)
  assert.match(jiraScenes(data,true)[0].say,/Team update/)
  assert.equal(jiraScenes({...data,comments:[]},true)[1].kind,'empty')
  assert.ok(seq.every(s=>s.duration>0))
  assert.equal(JSON.stringify(seq).includes('PAY-482'),false)
})
test('release questions preserve evidence, including follow-ups and empty runs',()=>{
  assert.deepEqual(liveAnswer('Can we ship?',data).refs,[1])
  assert.deepEqual(liveAnswer('Why?',data,'Can we ship?').refs,[1])
  assert.match(liveAnswer('Can we ship?',{...data,comments:[]}).text,/No visible comment/)
  assert.match(answer('Why?','engineering','Can we ship?').text,/8 seconds/)
})
test('all common replies have voice clips and corresponding source evidence',()=>{
  for(const role of Object.keys(people))for(const q of ['Can we ship?', 'What failed?', 'Who owns the review?', 'What should I do?']){
    const result=answer(q,role)
    assert.ok(result.refs.length)
    const i=clips.indexOf(result.text)
    assert.ok(i>=0)
    assert.ok(fs.statSync('web/replies/'+i+'.mp3').size>10000)
  }
})
test('a UI run plays available images, omits missing tests and preserves the source in both views',()=>{
  const {checkpoints}=require('../web/check')
  const run={...require('../agent/replay/report.json'),agent:'Agent',task:'Build a chart',id:'example',ref:1,
    risk:'No browser interaction checks ran. Only sample data is shown.',
    evidence:{screenshots:{before:{status:'Blank (no preview page)'},after:{status:'captured'}}}}
  const focus={name:'Assignee',next:run.risk,ref:1}
  const sample={...data,run,agentTask:run.task,storyboard:{
    visual:{title:'Weekly sales',body:'Sample data',say:'The dashboard compares weekly values.'}}}
  for(const meeting of [true,false]){
    for(const verification of ['No tests ran. Work is unverified.','No complete test count. node --test (exit 0).','0 of 0 tests passed.',undefined]){
      run.verification=verification
      const seq=jiraScenes(sample,meeting,focus)
      const shot=seq.find(s=>s.kind==='interface')
      assert.equal(shot.ref,run.ref)
      assert.equal(shot.before,false)
      assert.equal(shot.after,true)
      assert.ok(shot.duration>=7)
      assert.equal(shot.title,'Weekly sales')
      assert.equal(seq.some(s=>s.label==='Verification'||s.stats),false)
      assert.equal(checkpoints(sample,seq,focus,meeting).some(q=>q.label==='Verification'||q.label==='Run outcome'),false)
      assert.doesNotMatch(seq.map(s=>s.say).join(' '),/No browser interaction checks/)
    }
  }
  run.verification='2 of 3 tests passed.'
  run.evidence.screenshots.before.status='captured'
  const seq=jiraScenes(sample,false,focus)
  const index=seq.findIndex(s=>s.stats)
  assert.equal(seq[index-1].kind,'interface')
  assert.equal(seq[index-1].before,true)
  assert.equal(checkpoints(sample,seq,focus).find(q=>q.label==='Verification').after,index)
  run.evidence.screenshots=undefined
  assert.equal(jiraScenes(sample,false,focus).some(s=>s.kind==='interface'),false)
})
