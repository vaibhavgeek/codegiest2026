// Bundled only in the local walkthrough. No calls to Jira.
function workflowIssue(passed=false,department='Engineering'){
  const notes=[
    ['Code agent','[Engineering] Review the payment retry fix and check the mobile test results.'],
    ['Product lead','[Product] Hold the launch announcement until production is approved.'],
    ['Support lead','[Support] Keep cases open. Collect order IDs and avoid promising a release time.'],
    ['QA agent','46 of 48 tests passed. Two mobile checks failed. Production is on hold.']
  ]
  if(passed)notes.push(['QA agent','48 of 48 tests passed on rerun. Production approval is still pending.'])
  const comments=notes.map(([author,text],i)=>({id:String(101+i),author,text,app:author.endsWith('agent'),
    created:'2026-12-21T08:0'+i+':00Z'})).reverse()
  const viewer=department==='Product'?'Alex Rivera':department==='Support'?'Sam Patel':'Maya Chen'
  return {key:'PAY-482',viewer,relation:viewer==='Maya Chen'?'Assignee':viewer==='Alex Rivera'?'Reporter':'Teammate',assignee:'Maya Chen',
    graph:{label:department,department,tag:department,matchedTeam:true,assigned:viewer==='Maya Chen'},context:[],
    agentTask:'Prevent duplicate checkout charges',summary:'Prevent duplicate checkout charges',status:'In review',updated:comments[0].created,comments}
}
if(typeof module!=='undefined')module.exports={workflowIssue}
