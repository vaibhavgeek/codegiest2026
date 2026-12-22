const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')

function player(){
  const nodes={}
  function node(name){
    return {name,children:[],textContent:'',hidden:false,disabled:false,value:'',style:{},
      setAttribute(k,v){this[k]=v},append(...items){this.children.push(...items)},prepend(el){this.children.unshift(el)},
      replaceChildren(...items){this.children=items},focus(){}}
  }
  const get=id=>nodes[id]??=node(id)
  const calls=[],speech=[]
  const live={key:'APD-4',updated:'today',run:{id:'sample-run',commentId:'77',ref:1,verification:'5 of 5 tests passed.'}}
  const ctx={document:{getElementById:get,createElement:node,createElementNS:(_,name)=>node(name),
    querySelectorAll:()=>[],addEventListener(){}},window:{},bridge:{invoke:async (op,payload)=>{
      calls.push({op,payload})
      return {id:live.run.id,mp3:'voice',thread:{turns:[{question:payload.question}]},
        answer:{model:'Claude Sonnet 5.6',title:'Results',text:'The recorded test passed.',speech:'Passed.',
          panel:'summary',rows:[{label:'Change',value:'<img src=x onerror="unsafe()">'}],refs:[1]}}
    }},voiceOn:false,playing:false,answering:false,atCheck:false,active:1,scenes:[{}, {ref:1}],
    useCartesia:()=>true,voiceState(){},endVoice(){},readReply:(...args)=>speech.push(args),speechHint:'Ask away',
    shortReply:a=>a.speech}
  vm.createContext(ctx)
  vm.runInContext(fs.readFileSync('web/ui.js','utf8'),ctx)
  ctx.data=live
  vm.runInContext("live=data;view={sources:[{id:'Issue'},{id:'#77'}]}",ctx)
  return {ctx,nodes,calls,speech}
}
test('live player renders literal evidence, carries the same conversation and pairs each answer with its own clip',async()=>{
  const {ctx,nodes,calls,speech}=player()
  await ctx.ask('What changed?')
  assert.equal(calls[0].op,'ask')
  assert.equal(calls[0].payload.id,'sample-run')
  assert.equal(calls[0].payload.commentId,'77')
  assert.equal(calls[0].payload.scene,1)
  assert.equal(nodes.answerHeading.textContent,'Results')
  assert.match(nodes.answerEvidence.children[0].children[1].textContent,/^<img/)
  assert.equal(nodes.answerEvidence.children[0].children[1].children.length,0)
  assert.equal(speech[0][0],'Passed.')
  assert.equal(speech[0][1].clip,'voice')
  await ctx.ask('Why?')
  assert.equal(calls[1].payload.thread.turns[0].question,'What changed?')
  ctx.clearChat()
  await ctx.ask('What is next?')
  assert.equal(calls[2].payload.thread,null)
})
test('late answers after clearing the chat cannot speak or replace the briefing',async()=>{
  const {ctx,speech,nodes}=player()
  const reply=ctx.ask('What changed?')
  ctx.clearChat()
  await reply
  assert.equal(nodes.answerCard.hidden,true)
  assert.equal(speech.length,0)
  assert.equal(nodes.chat.children.length,0)
})
