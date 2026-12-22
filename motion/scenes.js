// Each cut is tied to the start of a phrase in the corresponding recording.
function demoScenes(role) {
  const variants={
    engineering:[
      [0,'run','Overnight run','Checkout reliability','Three agents worked while you were away.',0],
      [3.66,'fix','Code agent','Duplicate charges stopped','500 retries in staging. No second charge.',2],
      [7,'checks','QA agent','Two mobile tests failed','Slow 3G on iOS Safari and Android Chrome.',2],
      [10.54,'hold','Release agent','Hold the rollout','The production flag is off.',3],
      [12.1,'review','Your next step','Review PR #317','Check the timeout before standup. Then rerun both tests.',1]
    ],
    product:[
      [0,'run','Product update','Checkout reliability','Morning, Alex.',0],
      [1.34,'fix','In staging','Duplicate charges stopped','The patch passed 500 retries in staging.',2],
      [4.26,'checks','Customer impact','Shoppers can get stuck','Slow mobile connections can leave a spinner on screen.',2],
      [8.76,'hold','Release status','No rollout yet','The production flag is off.',3],
      [11.42,'review','Your next step','Hold the launch','Wait for both mobile checks to pass before announcing.',3]
    ],
    support:[
      [0,'fix','Support update','The fix is in staging','The new retry logic prevents a second charge in staging.',2],
      [4.44,'checks','Release timing','Two mobile tests failed','There is no confirmed release time.',2],
      [8.42,'hold','Customer cases','Keep cases open','Do not promise a release time.',3],
      [10.58,'review','Your next step','Link the order','Collect the order reference and add it to PAY-482.',0]
    ],
    meeting:[
      [0,'run','Team standup','Checkout reliability','Three agents worked on the rollout.',0],
      [2.32,'fix','Code agent','Duplicate charges stopped','500 staging retries passed without a duplicate.',2],
      [7.16,'checks','QA agent','Two mobile tests failed','Both failures were on slow connections.',2],
      [10.24,'hold','Release decision','Hold the rollout','Production is still off.',3],
      [12.42,'review','Review owner','Maya to review','Check the timeout and rerun both mobile tests.',1]
    ]
  }
  return variants[role].map(([start,kind,label,title,body,ref])=>({start,kind,label,title,body,ref}))
}

function timed(scenes){
  let start=0
  for(const scene of scenes){
    scene.start=start
    scene.duration=Math.max(scene.kind==='interface'?7:scene.slot?4:2,scene.say.split(/\s+/).length/2.6+.4)
    start+=scene.duration
  }
  return scenes
}
function runScenes(data,meeting,focus,brief){
  const {run,viewer,key}=data
  const {ref}=run
  const name=meeting?'Standup':focus.name
  const intro=meeting?'Team update. ':viewer.split(' ')[0]+', '
  const report=run.agent+' reported this run as '+run.outcome+'.'
  const verification=run.verification||''
  const grid=verification.match(/^(\d+) of (\d+) tests passed\b/)
  const stats=grid&&+grid[1]<=+grid[2]&&+grid[2]>0&&+grid[2]<=64?
    {passed:Number(grid[1]),total:Number(grid[2])}:null
  const shots=run.evidence?.screenshots
  const before=shots?.before?.status==='captured',after=shots?.after?.status==='captured'
  const scenes=[
    {kind:'issue',slot:'intro',label:key+' · '+name,title:brief(run.task,53),body:report,ref,
      say:intro+report},
    {kind:'report',slot:'change',label:'Agent report · '+run.agent,title:run.outcome==='completed'?'What changed':'Run outcome',
      body:brief(run.change,115),ref,say:run.change}
  ]
  if(before||after){
    const label=before&&after?'Before and after':after?'After':'Before'
    const say=before&&after?'Compare the interface before and after the change.':after?
      'Here is the interface captured at the end of the run.':'Here is the original interface before editing.'
    scenes.push({kind:'interface',slot:'visual',label,title:'Interface changes',body:say,say,ref,before,after})
  }
  const hasResults=verification.trim()&&!/^(?:no (?:tests?|complete test count)|0 of 0 tests|verification skipped|not (?:run|available)|unavailable|none\b|n\/a\b)/i.test(verification.trim())
  if(hasResults){
    scenes.push({kind:'report',label:'Verification',title:stats?stats.passed+' of '+stats.total+' passed':'Test result',
      body:brief(verification,115),ref,stats,say:verification})
  }
  const linked=(data.context||[]).findIndex(c=>name==='Engineering'?c.type!=='Confluence':c.type==='Confluence')
  if(linked>=0){
    const item=data.context[linked]
    scenes.push({kind:'linked',label:item.type+' · Teamwork Graph',title:brief(item.title,44),
      body:brief(item.text,95),say:item.type+'. '+brief(item.text,95),ref:data.comments.length+1+linked})
  }
  const copy=value=>hasResults?value:value.replace(/(?:^|(?<=[.!?])\s+)(?:no (?:browser interaction |automated |unit )?(?:checks?|tests?)\b|verification is incomplete\b)[^.!?]*[.!?]?/gi,' ').trim()
  const next=copy(focus.next)||'Review the recorded changes with the issue owner.'
  scenes.push({kind:'report',label:name,title:meeting?'Team decision':'Your next step',
    body:brief(next,115),say:next,ref:focus.ref})
  const closing=focus.next.includes(run.risk)||!copy(run.risk)?'Current Jira status, '+data.status+'.':copy(run.risk)
  scenes.push({kind:'owner',label:'Jira · '+key,title:brief(data.status,38),body:brief(closing,110),say:closing,
    ref:focus.next.includes(run.risk)?0:ref})
  return timed(scenes.map(scene=>{
    const line=scene.slot&&data.storyboard?.[scene.slot]
    return line?{...scene,title:line.title,body:line.body,say:line.say}:scene
  }))
}
function jiraScenes(data, meeting, department){
  const {key,viewer,assignee,relation,comments,summary,status}=data
  const brief=(str,length)=>str.length>length?str.slice(0,length-1).replace(/\s+\S*$/,'')+'…':str
  if(data.run)return runScenes(data,meeting,department||data.viewerBrief||{name:'Team',next:data.run.risk,ref:data.run.ref},brief)
  const greeting=meeting?'Team update':viewer.split(' ')[0]+', '+(relation==='Assignee'?'you own this issue':relation==='Reporter'?'you reported this issue':'here’s your update')
  const team=meeting?null:department
  const viewerTeam=!meeting&&data.graph?.matchedTeam?data.graph.label:''
  const intro=team?.direct?greeting+'. You were mentioned.':team&&!team.byRole?greeting+'. '+team.question:greeting+'.'
  const ownership=meeting||relation!=='Assignee'?(assignee==='Unassigned'?' No assignee yet.':' Owner: '+assignee+'.'):''
  const scenes=[{kind:'issue',label:key+(viewerTeam?' · '+viewerTeam:team?' · '+team.name:''),title:brief(summary,54),body:intro+ownership,ref:0,say:intro+' '+brief(summary,70)+'.'+(meeting?'':ownership)}]
  const items=data.context||[]
  // Keep each external source attached to its original citation, even when
  // the viewer's role changes the order or only one item is shown.
  const changes=items.findIndex(c=>c.type!=='Confluence')
  const decision=items.findIndex(c=>c.type==='Confluence')
  const choices=team?.name==='Engineering'?[changes,decision]:[decision,changes]
  const extra=choices.filter(i=>i>=0).slice(0,meeting||!team?2:1)
  for(const i of extra){
    const c=items[i],report=brief(c.text,74)
    scenes.push({kind:'linked',label:c.type+' · Teamwork Graph',title:brief(c.title,44),body:report,
      ref:comments.length+i+1,say:c.type+' — '+report})
  }
  // Always include the newest report. Preserve the original source indexes.
  const refs=comments.length>1&&(!extra.length||team?.ref>1)?[team?.ref>1?team.ref:2,1]:comments.length?[1]:[]
  for(const ref of refs){
    const c=comments[ref-1], report=brief(c.text,115)
    const label=ref===1?'Latest update':ref===team?.ref?(team.direct?'You were mentioned':team.name+' · Earlier report'):'Earlier update'
    const match=report.match(/^\s*(?:QA (?:agent )?report\s*[-—:]\s*)?(\d+) (?:of|out of) (\d+) (?:tests|checks) passed\b/i)
    const stats=match&&+match[1]<=+match[2]&&+match[2]>0&&+match[2]<=64?{passed:+match[1],total:+match[2]}:null
    const reportTitle=stats?stats.passed+' of '+stats.total+' passed':brief(c.author,36)
    const say=(c.mine&&!meeting?'You':brief(c.author,32))+' reported, '+report
    scenes.push({kind:'report',label:stats?label+' · '+brief(c.author,22):label,title:reportTitle,body:report,ref,say,number:ref,stats})
  }
  if(!comments.length&&!extra.length)scenes.push({kind:'empty',label:'Evidence',title:'No visible updates',body:'There are no visible comments on this issue.',ref:0,say:'No comments are visible yet.'})
  const focus=assignee==='Unassigned'?'No assignee yet':relation==='Assignee'&&!meeting?'You own the next update':'Assigned to '+assignee
  const owner=team&&!team.ref?'No matching '+team.name+' report. '+focus:focus
  scenes.push({kind:'owner',label:'Current status',title:brief(status,38),body:owner,ref:0,say:'Current status, '+status+'. '+owner+'.'})
  return timed(scenes)
}
module.exports={demoScenes,jiraScenes}
