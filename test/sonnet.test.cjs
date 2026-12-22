const test=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {requestBody,answerFrom,converse}=require('../src/sonnet')
const answer={title:'Checks',text:'Three checks passed.',speech:'Three passed.',panel:'tests',rows:[]}

test('Sonnet 5.6 uses Converse JSON schema without temperature or forced tools',()=>{
  const body=requestBody({run:{id:'sample'}},'What changed?',[],{before:'a',after:'b'})
  assert.equal(body.inferenceConfig.temperature,undefined)
  assert.equal(body.toolConfig,undefined)
  assert.equal(body.outputConfig.textFormat.type,'json_schema')
  const schema=JSON.parse(body.outputConfig.textFormat.structure.jsonSchema.schema)
  assert.equal(schema.additionalProperties,false)
  assert.equal(schema.properties.rows.items.additionalProperties,false)
  assert.deepEqual(schema.required,Object.keys(answer))
  assert.deepEqual(body.messages[0].content.filter(b=>b.image).map(b=>b.image.source.bytes),['a','b'])
})

test('only validated final JSON reaches the HTML and voice player',()=>{
  const reply=(text,stopReason='end_turn')=>({stopReason,output:{message:{content:[
    {reasoningContent:{reasoningText:{text:'private'}}},{text}]}}})
  assert.deepEqual(answerFrom(reply(JSON.stringify({...answer,extra:'unexpected'})),2),
    {...answer,model:'Claude Sonnet 5.6',refs:[2]})
  for(const response of [reply('bad json'),reply(JSON.stringify(answer),'max_tokens'),
    reply(JSON.stringify(answer),'refusal'),reply(JSON.stringify({...answer,speech:''}))]){
    assert.throws(()=>answerFrom(response,2),/incomplete answer/)
  }
})

test('Bedrock errors identify likely actions and keep upstream content private',async()=>{
  const id='12345678-1111-2222-3333-123456789abc'
  for(const [status,code,reason] of [
    [404,'FTUFormNotFilled',/use case details/],
    [404,'ResourceNotFoundException',/global\.anthropic\.claude-sonnet-5-6/],
    [403,'AccessDeniedException',/bedrock:InvokeModel/],
    [403,'AWS Marketplace',/subscription/],
    [401,'Unauthorized',/API key/],
    [429,'ThrottlingException',/quota/]
  ]){
    const request=async()=>Response.json({message:'private text'},{status,
      headers:{'x-amzn-errortype':code,'x-amzn-requestid':id}})
    await assert.rejects(converse({},'private token',request),error=>{
      assert.equal(error.status,status)
      assert.match(error.message,reason)
      assert.ok(error.message.endsWith(id))
      assert.doesNotMatch(error.message,/private/)
      return true
    })
  }
})

test('setup stores only the verified key in Forge development and aborts on 404 or malformed output',()=>{
  const mock=`
    const assert=require('node:assert/strict')
    const child=require('node:child_process')
    let verified=false
    global.fetch=async(url,options)=>{
      assert.equal(options.headers.Authorization,'Bearer fake-test-secret')
      assert.equal(options.redirect,'error')
      assert.equal(url,'https://bedrock-runtime.us-east-1.amazonaws.com/model/global.anthropic.claude-sonnet-5-6/converse')
      if(process.env.RESULT==='404') return Response.json({message:'fake-test-secret use case details'},{status:404})
      verified=true
      const text=process.env.RESULT==='ok'?JSON.stringify(${JSON.stringify(answer)}):'{}'
      return Response.json({stopReason:'end_turn',output:{message:{content:[{text}]}}})
    }
    child.spawnSync=(cmd,args,opts)=>{
      console.log('forge invoked')
      assert.equal(verified,true)
      assert.equal(cmd,'./node_modules/.bin/forge')
      assert.deepEqual(args,['variables','set','--encrypt','--read-secret-value','--environment','development','AWS_BEARER_TOKEN_BEDROCK'])
      assert.equal(opts.env.AWS_BEARER_TOKEN_BEDROCK,undefined)
      assert.equal(opts.input.trim(),'fake-test-secret')
      return {status:0}
    }
    require('./scripts/sonnet.cjs')
  `
  for(const result of ['404','invalid','ok']){
    const run=spawnSync(process.execPath,['-e',mock,'sonnet.cjs','setup'],{encoding:'utf8',
      env:{RESULT:result,AWS_BEARER_TOKEN_BEDROCK:'fake-test-secret'}})
    assert.doesNotMatch(run.stdout+run.stderr,/fake-test-secret/)
    assert.equal(run.status,result==='ok'?0:1,run.stderr)
    assert.equal(run.stdout.includes('forge invoked'),result==='ok')
    if(result==='404')assert.match(run.stderr,/HTTP 404.*use case details/)
    if(result==='invalid')assert.match(run.stderr,/incomplete answer/)
    if(result==='ok')assert.match(run.stdout,/Verified Claude Sonnet 5.6/)
  }
})
