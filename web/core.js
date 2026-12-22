const people = {
  engineering: {name:'Maya Chen', role:'Engineering', initials:'MC', next:'Review the timeout change in PR #317, then rerun both mobile checks on a slow connection.'},
  product: {name:'Alex Rivera', role:'Product', initials:'AR', next:'Pause the launch announcement until Maya confirms a green mobile build.'},
  support: {name:'Sam Patel', role:'Support', initials:'SP', next:'Keep cases open. Collect order references and link them to PAY-482 without promising a release time.'},
  meeting: {name:'Payments team', role:'Standup', initials:'PT', next:'Maya owns the review and rerun. Alex holds the announcement, and Sam keeps the cases open.'}
}
const evidence = [
  {id:'PAY-482',type:'Jira',icon:'jira', title:'Prevent duplicate charges', detail:'A second checkout attempt could create a second payment after a network timeout. Support needs the order reference for each report. Keep cases open until the fix is live.',meta:'In review · Assigned to Maya Chen'},
  {id:'PR #317',type:'Bitbucket',icon:'branch',title:'Reuse the payment key on retry',detail:'The retry now reuses the original idempotency key. The mobile client still stops waiting after 8 seconds, even though the payment service can take 12 seconds to respond. Maya Chen needs to review that timeout.',meta:'Open · Target branch main'},
  {id:'Build #893',type:'Pipelines',icon:'test',title:'Mobile regression run',detail:'46 of 48 checks passed. Slow 3G failed on iOS Safari and Android Chrome. Both clients stopped waiting at 8 seconds and left the spinner on screen. No duplicate charges in 500 staging retries.',meta:'Failed · Staging only'},
  {id:'PAY-491',type:'Jira',icon:'jira',title:'Checkout rollout decision',detail:'The production flag is off. Hold until both mobile checks pass and Maya signs off. Alex owns launch communications. Sam owns support follow-up. No release time has been set.',meta:'Blocked · Payments team'}
]
const events = [
  {agent:'Code agent',at:'02:14',text:'Patched duplicate payment retries',icon:'code',refs:[1,0]},
  {agent:'QA agent',at:'04:32',text:'Flagged 2 failed mobile checks',icon:'test',refs:[2]},
  {agent:'Release agent',at:'06:08',text:'Paused the production rollout',icon:'flag',refs:[3]}
]
function answer(question, role, prior=''){
  let q=question.toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim()
  if (/^(why|how so|tell me more|explain|what about that|and why)$/.test(q) && prior) q+=' '+prior.toLowerCase()
  const next = people[role].next
  const reply=(text,...refs)=>({text,refs})
  if (/how many|how much|number of/.test(q)&&/fail|pass|check|test/.test(q))return reply('46 checks passed. Two failed, both on slow mobile connections.',2)
  if (/how many|how much|number of/.test(q)&&/charge|duplicates|retries/.test(q))return reply('QA found no duplicate charges in 500 staging retries. There is no production count here.',2)
  if (/who are you|introduce yourself/.test(q))return reply('I’m AMAgent, your Jira handoff agent. I can explain the work and show you the evidence.',0)
  if (/task|assignment|goal|objective/.test(q))return reply('The code agent was asked to prevent duplicate charges during checkout retries.',0)
  if (/how many agents|which agents/.test(q))return reply('Three agents worked overnight. Code patched the retry, QA tested the change, and Release paused the rollout.',1,2,3)
  if (/^why( |$)|^how come/.test(q)&&/ship|hold|launch|deploy|rollout|release|wait|check|fail|mobile/.test(q))return reply('The mobile client gives up after 8 seconds. The payment service can take 12. On a slow connection, a customer can stay stuck on the spinner even when the charge went through.',1,2)
  if (/who|owner|assigned|responsible|maya|alex|sam\b/.test(q)) return reply('Maya Chen owns the timeout review and rerun. Alex handles launch communications and Sam handles customer cases.',3,1)
  if (/next|should i|should we do|action|todo|to do|my job|need (me|to)|what do i/.test(q)) return reply(next,3,role==='support'?0:1)
  if (/support|customer|user|shopper|impact|affected|people|case|refund/.test(q)) return reply('The patch is only in staging. On slow connections a shopper can still see a spinner after payment. There is no customer count in the evidence. '+(role==='support'?next:'Support is keeping cases open until release.'),0,2,3)
  if (/ship|safe|launch|release|rollout|roll out|production|deploy|go live|when|decision|hold|blocked|\beta\b|risk|ready|standup/.test(q)) return reply('Hold the rollout. The production flag is off and both slow-network checks need to pass before Maya signs off. There’s no confirmed release time. '+next,3,2)
  if (/fail|checks?\b|test|timeout|mobile|why|slow|device|browser|broken|build|893|block|spinner|cause/.test(q)) return reply(role==='engineering'?'46 of 48 passed. On slow 3G, Safari on iOS and Chrome on Android stop waiting at 8 seconds. The service can take 12, so the spinner never clears. Review the client timeout in PR #317.':'Two of 48 checks failed. Shoppers using Safari on iOS or Chrome on Android could see a spinner even after payment. The phone stops waiting before the service responds.',2,1)
  if (/change|overnight|fix|work|agent|summary|happen|diff|pr\b|317|retry|retries|charge|payment|update|done|patch/.test(q)) return reply('The code agent made retries reuse the original payment key. QA saw zero duplicate charges across 500 staging retries, but two mobile checks failed. The release agent paused rollout.',1,2,3)
  if (/source|evidence|proof|how do you know/.test(q)) return reply('The pull request records the fix, the pipeline records the failures, and the rollout ticket records the hold.',1,2,3)
  return reply('I can’t verify that from this run. I can explain the payment fix, the two failing checks, who owns the review, or the rollout decision.')
}
if(typeof module!=='undefined') module.exports={answer,evidence,people,events}
