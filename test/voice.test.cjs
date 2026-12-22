const {test}=require('node:test')
const assert=require('node:assert/strict')
const {synthesize}=require('../src/cartesia')
const {narration}=require('../src/narration')
const {workflowIssue}=require('../web/workflow')
const {checkpoints,quizSpeech}=require('../web/check')
const {liveView,liveAnswer}=require('../web/live')
const {jiraScenes}=require('../motion/scenes')
const {sampleLines}=require('../scripts/demo-voice.cjs')
const {summarize}=require('../src/brief')
const mp3=Buffer.concat([Buffer.from('ID3'),Buffer.alloc(130)])

test('the private Cartesia client requests MP3 and validates the response',async()=>{
  const line=sampleLines()[0]
  const clip=await synthesize(line,async (url,opt)=>{
    assert.equal(url,'https://api.cartesia.ai/tts/bytes')
    assert.equal(opt.headers.Authorization,'Bearer test-only')
    assert.equal(opt.headers['Cartesia-Version'],'2026-08-14')
    assert.equal(opt.redirect,'error')
    const body=JSON.parse(opt.body)
    assert.deepEqual(body.output_format,{container:'mp3',bit_rate:96000,sample_rate:44100})
    assert.equal(body.model_id,'sonic-3.6')
    assert.equal(body.voice,'cast')
    assert.match(body.transcript,/I’m A M Agent/)
    assert.ok(!opt.body.includes('test-only'))
    return {ok:true,arrayBuffer:async()=>mp3}
  },'test-only','cast')
  assert.deepEqual(clip,mp3)
  await assert.rejects(synthesize(line,async()=>({ok:false,status:401}),'test-only'),/HTTP 401/)
  await assert.rejects(synthesize(line,async()=>({ok:true,arrayBuffer:async()=>Buffer.alloc(1200)}),'test-only'),/Invalid/)
})
test('the voice resolver accepts exactly the generated questions, scenes and supported answers',()=>{
  for(const team of ['Engineering','Product','Support'])for(const passed of [false,true]){
    const data=workflowIssue(passed,team)
    const {department:focus}=liveView(data,false)
    const scenes=jiraScenes(data,false,focus)
    const quiz=checkpoints(data,scenes,focus)
    assert.deepEqual(quiz.map(q=>q.after),[-1,1,2])
    assert.equal(quiz[0].options[quiz[0].correct],data.summary)
    assert.ok(quiz[1].question.includes(team))
    assert.ok(quizSpeech(quiz[0]).includes(data.viewer.split(' ')[0]))
    assert.equal(quiz[2].ref,1)
    for(const text of [...quiz.map(quizSpeech),...scenes.map(s=>s.say)]){
      assert.equal(narration(data,{text}),text)
      assert.ok(sampleLines().includes(text))
    }
    const reply={question:'Can we ship?',prior:''}
    const text=liveAnswer(reply.question,data,'',focus).text
    assert.equal(narration(data,{text,reply}),text)
    assert.equal(narration(data,{text:'Unrelated sentence',reply}),undefined)
    assert.equal(narration(data,{text:quizSpeech(quiz[0]),meeting:true}),undefined)
    assert.equal(narration(data,{text,reply:{question:'x'.repeat(501),prior:''}}),undefined)
  }
})
test('the task comes from the issue and an app assignee is distinguished from a human',()=>{
  for(const accountType of ['app','atlassian']){
    const issue={key:'SRE-1',fields:{summary:'Review search outage',status:{name:'In progress'},assignee:{accountType,displayName:'Lee'}}}
    const data=summarize(issue,[],{displayName:'Mina'})
    const quiz=checkpoints(data,jiraScenes(data,false))
    assert.equal(quiz.length,2)
    assert.equal(quiz[0].options[quiz[0].correct],issue.fields.summary)
    assert.equal(quiz[0].question.includes('agent tasked'),accountType==='app')
    assert.equal(quiz[1].ref,0)
    assert.match(liveAnswer('Who are you?',data).text,/handoff agent/)
    assert.match(liveAnswer('What were you tasked to complete?',data).text,/search outage/)
  }
})
test('a changed or qualified release report cannot be graded as a definite hold',()=>{
  for(const text of ['Production was on hold. Now approved.', 'If production is on hold, ask QA.', 'Production is on hold?']){
    const data=workflowIssue()
    data.comments[0].text=text
    const scenes=jiraScenes(data,false)
    const checks=checkpoints(data,scenes)
    assert.equal(checks.some(q=>q.options.includes('Release is still on hold')),false)
  }
})

test('MCP report bundles deduplicated Cartesia audio and falls back without leaking credentials',async()=>{
  const {prepareProfiles,narrate}=require('../agent/render.cjs')
  const run={...require('../agent/replay/report.json'),issueKey:'APD-1',id:'example',agent:'Checkout replay',
    task:'Prevent duplicate charges',verification:'5 of 5 tests passed.',finished:'2026-12-22T10:00:00Z'}
  const profiles=prepareProfiles(run)
  const voice={key:'sample-credential'}
  const requests=[]
  const result=await narrate(profiles,voice,async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer sample-credential')
    requests.push(JSON.parse(opts.body).transcript)
    return {ok:true,arrayBuffer:async()=>mp3}
  })
  assert.equal(requests.length,new Set(requests).size)
  assert.ok(requests.some(s=>s.includes('Hi, Maya')))
  assert.ok(requests.some(s=>s.includes('Hi, Sam')))
  assert.ok(requests.some(s=>s.includes('Team update')))
  assert.ok(requests.includes(run.product))
  assert.equal(result.clips[run.change],mp3.toString('base64'))
  assert.equal(result.summary.embedded,result.summary.total)
  assert.ok(!JSON.stringify(result).includes(voice.key))
  const failed=await narrate(profiles,voice,async()=>{throw Error(voice.key)})
  assert.equal(failed.summary.embedded,0)
  assert.match(failed.summary.warning,/captions/)
  assert.ok(!JSON.stringify(failed).includes(voice.key))
})

test('adding Cartesia to a saved checkout preserves the original on failure and saves only audio on success',async t=>{
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
  const {addVoice}=require('../scripts/report-voice.cjs')
  const id=require('node:crypto').randomUUID()
  const dir=path.join(os.tmpdir(),id)
  fs.mkdirSync(dir)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const run={...require('../agent/replay/report.json'),issueKey:'APD-1',id,agent:'Checkout replay',
    task:'Prevent duplicate charges',verification:'5 of 5 tests passed.',files:'payment.cjs',revision:'Local commit',
    started:'2026-12-22T09:00:00Z',finished:'2026-12-22T10:00:00Z'}
  const file=name=>path.join(dir,name)
  fs.writeFileSync(file('run.json'),JSON.stringify(run))
  fs.writeFileSync(file('state.json'),JSON.stringify({phase:'ready',id}))
  fs.writeFileSync(file('config.json'),JSON.stringify({demo:true,id,issueKey:'APD-1'}))
  fs.writeFileSync(file('brief.html'),'previous report')
  const voice={key:'test-secret-credential'}
  await assert.rejects(addVoice(dir,voice,async()=>({ok:false,status:401})),/HTTP 401/)
  assert.equal(fs.readFileSync(file('brief.html'),'utf8'),'previous report')
  const {summary}=await addVoice(dir,voice,async()=>({ok:true,arrayBuffer:async()=>mp3}))
  assert.ok(summary.total>0)
  assert.equal(summary.embedded,summary.total)
  assert.deepEqual(JSON.parse(fs.readFileSync(file('state.json'))).audio,summary)
  const html=fs.readFileSync(file('brief.html'),'utf8')
  assert.ok(html.includes(mp3.toString('base64')))
  assert.doesNotMatch(html,/speechSynthesis|SpeechSynthesisUtterance/)
  for(const f of fs.readdirSync(dir))assert.ok(!fs.readFileSync(file(f),'utf8').includes(voice.key))
})
test('Website Q&A pairs a short authorized spoken answer with a longer evidence card',()=>{
  const {shortReply}=require('../web/live')
  const {prepareProfiles,voiceLines}=require('../agent/render.cjs')
  const run={...require('../agent/replay/website.json'),issueKey:'APD-1',id:'sample',agent:'Agent',
    task:require('../agent/runner.cjs').siteTask,verification:'6 of 6 tests passed. Before the change, 2 of 6 tests passed.',
    revision:'abc',files:'site.cjs',finished:'2026-12-22T10:00:00Z',
    evidence:{exercise:'website',tests:[],steps:['Tool invoked · Edit'],failedBefore:['one','two','three','four'],
      base:'aaa',environment:{observed:'2026-12-22T10:00:00Z',node:'v24',branch:'main',head:'abc',tree:'clean'}}}
  const profiles=prepareProfiles(run)
  const data=profiles.Engineering
  for(const question of ['Is the website secure?','Which headers changed?','Which tests failed before?','Show the execution trace','What environment was used?','Can we ship?']){
    const result=liveAnswer(question,data)
    const text=shortReply(result)
    assert.ok(text.length<=145&&text!==result.text)
    assert.ok(voiceLines(profiles).includes(text),question)
    assert.equal(narration(data,{text,reply:{question,prior:''}}),text)
    assert.equal(narration(data,{text:'arbitrary response',reply:{question,prior:''}}),undefined)
  }
})
