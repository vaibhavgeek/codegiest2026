// Each prompt points to the exact evidence used to grade it. -1 means before playback.
function makeCheck(question,right,other,why,ref,after,seed){
  const norm=s=>s?.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')
  if(!right||!other||norm(right)===norm(other))return null
  const flip=Array.from(String(seed)).reduce((s,c)=>s+c.charCodeAt(0),0)%2
  return {question,options:flip?[other,right]:[right,other],correct:flip,why,ref,after}
}
function openingCheck(data,meeting){
  const task=data?.agentTask||data?.summary||'Prevent duplicate charges'
  const key=data?.key||'PAY-482'
  const agent=!data||data.agentTask
  const alternative=/checkout|duplicate|payment/i.test(task)?'Add a new checkout payment method':
    /test|build|deploy|release/i.test(task)?'Update the team onboarding guide':'Prepare the quarterly release notes'
  const intro=(meeting?'Hello, team':data?'Hi, '+data.viewer.split(' ')[0]:'Hello')+
    '. I’m AMAgent, your Jira handoff agent.'
  const ask=agent?'What was the agent tasked to complete?':'What was I asked to brief you on?'
  const right=task.length>105?task.slice(0,101).trimEnd()+'…':task
  const quiz=makeCheck(ask,right,alternative,key+' lists “'+right+'” as the task.',0,-1,key)||
    makeCheck(ask,right,'Triage incoming support cases',key+' lists “'+right+'” as the task.',0,-1,key)
  if(data?.run){
    quiz.ref=data.run.ref
    quiz.why=data.run.agent+' reported the assignment as “'+right+'”.'
  }
  return {...quiz,intro,label:'The assignment'}
}
function ownerCheck(data,sequence){
  const owner=data.assignee
  const unassigned=owner==='Unassigned'
  return makeCheck('Who owns '+data.key+' in Jira?',unassigned?'No one yet':owner,
    unassigned?data.viewer:'No one yet',unassigned?'The assignee field is empty.':'Jira lists '+owner+' as assignee.',
    0,sequence.length-2,data.key)
}
function reportCheck(data,sequence,focus){
  if(!focus?.ref||focus.byRole)return null
  const i=sequence.findIndex(s=>s.ref===focus.ref)
  const note=sequence[i]?.body||''
  const clean=s=>s.replace(/^\[[^\]]+\]\s*/,'')
  const right=clean(note)
  const team=note.match(/^\[([^\]]+)\]/)?.[1]
  if(!team&&!focus.direct||i<=0||right.endsWith('…')||right.length>105)return null
  const other=data.comments.find((c,j)=>j+1!==focus.ref&&c.text.length<=105&&
    (focus.direct?!c.forViewer:/^\[[^\]]+\]/.test(c.text)&&!c.text.toLowerCase().startsWith('['+team.toLowerCase()+']')))
  if(!other)return null
  return makeCheck(focus.direct?'Which report mentioned you?':'Which update was for '+team+'?',right,clean(other.text),
    focus.direct?'The comment mentions you directly.':'The '+team+' report says “'+right+'”',
    focus.ref,i,data.comments[focus.ref-1].id)
}
function latestCheck(data,sequence,meeting){
  const last=data.comments[0]
  const idx=sequence.findIndex(s=>s.ref===1)
  const scene=sequence[idx]
  if(!last||!scene)return null
  const excerpt=scene.body
  if(/\b(?:production (?:is )?(?:on hold|paused)|production approval (?:is )?(?:still )?pending|do not ship)\b/i.test(excerpt)&&
     !/\b(?:released|deployed|approved|was on hold|no longer|previously|now live|lifted|no hold|not on hold|yesterday|used to|until recently|if|unless|might|could)\b|\?/i.test(excerpt)){
    return makeCheck(meeting?'What should the team report at standup?':data.relation==='Assignee'?'Can you confirm a production release?':'What does the latest report confirm?',
      'Release is still on hold','Production has been approved',excerpt,1,idx,last.id)
  }
  if(scene.stats){
    const {passed,total}=scene.stats
    return makeCheck('How many checks passed in this report?',passed+' of '+total,(passed===total?total-1:total)+' of '+total,excerpt,1,idx,last.id)
  }
  const earlier=sequence.find(s=>s.kind==='report'&&s.ref!==1)
  if(earlier&&earlier.body.length<=94&&excerpt.length<=94&&![earlier.body,excerpt].some(t=>t.endsWith('…'))){
    return makeCheck('Which update came most recently?',excerpt,earlier.body,'The most recent visible comment is from '+last.author+'.',1,idx,last.id)
  }
  return null
}
function checkpoints(data,sequence,focus,meeting=false){
  const checks=[openingCheck(data,meeting)]
  function add(q,label){
    if(q&&q.after>=0&&q.after<sequence.length-1&&!checks.some(c=>c.after===q.after))
      checks.push({...q,label})
  }
  if(data?.run){
    const run=data.run
    const i=sequence.findIndex(s=>s.label==='Verification')
    const stats=sequence[i]?.stats
    if(stats){
      const {passed,total}=stats
      add(makeCheck('How many tests passed in this run?',passed+' of '+total,
        (passed===total?total-1:total)+' of '+total,run.verification,run.ref,i,run.id),'Verification')
    }else if(i>=0){
      add(makeCheck('How did the agent report this run?',run.outcome,run.outcome==='completed'?'blocked':'completed',
        run.verification,run.ref,i,run.id),'Run outcome')
    }
    const next=sequence.length-2
    const action=sequence[next]
    const other=[run.product,run.engineering,run.support].find(s=>s&&s!==action.say&&s.length<=120)
    if(!meeting&&other&&action.say.length<=145){
      add(makeCheck('Which next step was in your briefing?',action.say,other,
        action.say,action.ref,next,run.id+'action'),'Your next step')
    }else{
      add(makeCheck('Does this run establish production approval?','No, check the release decision',
        'Yes, the coding run approved it','Release approval is a separate decision.',run.ref,next,run.id+'approval'),'Release decision')
    }
    return checks
  }
  if(!data){
    const find=kind=>sequence.findIndex(s=>s.kind===kind)
    add(makeCheck('Where was the retry fix tested?','In staging','In production',
      'The build records 500 staging retries.',2,find('fix'),'build'),'The evidence')
    add(makeCheck('What can the team announce?','The rollout is on hold','The fix is live in production',
      'The production flag is off. Both checks and the review are still outstanding.',3,find('hold'),'rollout'),'The decision')
  }else{
    const latest=latestCheck(data,sequence,meeting)
    add(latest,'The latest report')
    if(!meeting)add(reportCheck(data,sequence,focus),'Your update')
    const linked=sequence.findIndex(s=>s.kind==='linked')
    if(linked>=0){
      const s=sequence[linked],c=data.context[s.ref-data.comments.length-1]
      add(makeCheck('Where did “'+s.body+'” come from?',c.type,c.type==='Confluence'?'Jira comment':'Confluence',
        'Teamwork Graph returned “'+c.title+'”.',s.ref,linked,c.title),'Linked evidence')
    }
    const earlier=sequence.findIndex(s=>s.kind==='report'&&s.ref!==1)
    if(checks.length<3&&earlier>0){
      const s=sequence[earlier], c=data.comments[s.ref-1]
      const alt=data.comments.find(x=>x.author!==c.author)
      if(alt)add(makeCheck('Who reported “'+s.body+'”?',c.author,alt.author,'The report is attributed to '+c.author+'.',s.ref,earlier,c.id),'The source')
      else if(!s.body.endsWith('…')&&data.comments[0].text.length<=115)
        add(makeCheck('Which update did you just hear?',s.body,data.comments[0].text,'This was the earlier report.',s.ref,earlier,c.id),'The evidence')
    }
    if(checks.length<3){
      const owner=ownerCheck(data,sequence)
      if(owner)add({...owner,after:checks.some(q=>q.after===owner.after)?0:owner.after},'Ownership')
    }
    if(!latest&&checks.length<3&&data.comments[0]){
      const last=data.comments[0],after=sequence.findIndex(s=>s.ref===1)
      add(makeCheck('Who posted the latest update?',last.author,'No visible author','The latest report is from '+last.author+'.',1,after,last.id),'The latest report')
    }
  }
  return checks.sort((a,b)=>a.after-b.after)
}
function quizSpeech(q){
  return [q.intro,q.question,'A. '+q.options[0]+'.','B. '+q.options[1]+'.'].filter(Boolean).join(' ')
}
if(typeof module!=='undefined')module.exports={checkpoints,quizSpeech}
