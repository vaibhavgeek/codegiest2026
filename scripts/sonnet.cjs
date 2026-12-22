const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const {store,load}=require('../agent/bedrock-key.cjs')
const {requestBody,answerFrom,converse,model,modelName}=require('../src/sonnet')
async function main(){
  process.umask(0o077)
  const mode=process.argv[2]
  if(mode==='store')return console.log('Bedrock credential saved · '+store(fs.readFileSync(0,'utf8').trim()))
  const override=process.env.AWS_BEARER_TOKEN_BEDROCK?.trim()
  const key=override||load()
  if(!key)throw Error(fs.existsSync('.amagent/bedrock.login')?
    'Keychain unavailable. Run in your signed-in Mac terminal with the login keychain unlocked.':
    'Missing server credential. Set AWS_BEARER_TOKEN_BEDROCK privately.')
  if(mode==='check'||mode==='setup'){
    console.log('Checking '+model+' in us-east-1 using '+(override?'AWS_BEARER_TOKEN_BEDROCK':'the saved credential')+'.')
    console.log('Bedrock may take up to two minutes to prepare the response schema on first use.')
    const sample={key:'DEMO-1',run:{task:'Check a fictional demo',verification:'Three checks passed.'}}
    const reply=await converse(requestBody(sample,'How many checks passed?'),key,fetch,120000)
    answerFrom(reply,1)
    console.log('Verified '+modelName+' on Amazon Bedrock.')
    if(mode==='check')return
  }
  if(mode!=='forge'&&mode!=='setup')throw Error('Use setup, check or forge.')
  const env={...process.env,ATL_FORGE_ATTRIBUTION_SKILL_NAME:'forge-app-builder'}
  delete env.AWS_BEARER_TOKEN_BEDROCK
  const run=spawnSync('./node_modules/.bin/forge',['variables','set','--encrypt','--read-secret-value','--environment','development','AWS_BEARER_TOKEN_BEDROCK'],{
    input:key+'\n',timeout:45000,stdio:['pipe','ignore','ignore'],env})
  if(run.status!==0)throw Error('Forge could not store the development variable. Verify Forge login and network access.')
  console.log('Saved encrypted Bedrock variable for Forge development. Redeploy the app to activate it.')
}
main().catch(e=>{
  let message='Sonnet setup or verification failed.'
  if(e.cause?.code==='ENOTFOUND')message='Bedrock DNS unavailable.'
  else if(e.name==='TimeoutError')message='Bedrock timed out preparing the answer. Retry npm run sonnet:setup.'
  else if(/^(Bedrock returned HTTP \d+|Forge could not store|Missing server credential|Keychain unavailable|Sonnet returned an incomplete answer)/.test(e.message))message=e.message
  console.error(message)
  process.exitCode=1
})
