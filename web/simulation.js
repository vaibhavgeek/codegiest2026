let passed=false
const bridge={simulation:true,invoke:async()=>workflowIssue(passed),preview:name=>workflowIssue(passed,name),start:startSimulation}
function startSimulation(){
  const trigger=$('rerun')
  trigger.hidden=false
  function apply(value){
    passed=value
    trigger.textContent=passed?'Reset scenario':'Simulate QA rerun'
    const data=bridge.preview(role[0].toUpperCase()+role.slice(1))
    if(live.updated!==data.updated)updateBrief(data)
  }
  apply(false)
  // Share the scenario step only between open copies of this file where supported.
  const key='amagent-walkthrough-step'
  trigger.onclick=()=>{
    apply(!passed)
    try{localStorage.setItem(key,JSON.stringify({passed,at:Date.now()}))}catch{}
  }
  window.addEventListener('storage',event=>{
    if(event.key!==key||!event.newValue)return
    try{const next=JSON.parse(event.newValue).passed;if(typeof next==='boolean')apply(next)}catch{}
  })
}
