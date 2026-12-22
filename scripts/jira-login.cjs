const fs=require('node:fs')
const path=require('node:path')
const {directory,read,publishSaved}=require('../agent/cli.cjs')
const {claudeSettings}=require('../agent/mcp/server.cjs')
const {remember,forget,validate,saveApp,application}=require('../agent/jira-session.cjs')
const {browserLogin}=require('../agent/jira-oauth.cjs')
async function main(){
  process.umask(0o077)
  const [mode,id,...extra]=process.argv.slice(2)
  if(extra.length)throw Error('Use npm run jira:login [-- RUN_ID].')
  const config=claudeSettings(process.env)
  if(mode==='setup'){
    const [clientId,secret]=fs.readFileSync(0,'utf8').trim().split(/\r?\n/)
    if(!clientId||!secret||/\s/.test(clientId+secret))throw Error('Enter both OAuth client settings.')
    if(!saveApp(config.site,{clientId,secret}))throw Error('Could not save the OAuth app in macOS Keychain.')
    console.log('Saved the AMAgent OAuth app in Keychain. Ask AMAgent to run jira_login.')
    return
  }
  if(mode==='logout'){
    forget(config.site)
    console.log('Removed the AMAgent Keychain session for '+config.site+'. Environment variables and Atlassian grants are unchanged.')
    return
  }
  if(!config.publishIssue&&!config.jiraProject)throw Error('Jira publishing is disabled. Check AMAGENT_DEMO_PUBLISH.')
  let saved
  if(id){
    saved=read(path.join(directory(id),'config.json'))
    const state=read(path.join(directory(id),'state.json'))
    if(!saved.publishRequested||config.site!==saved.site||!(config.jiraProject===saved.route.project||
       (config.publishIssue&&config.publishIssue===saved.issueKey)))throw Error('This run has a different Jira destination or no request to publish.')
    if(state.phase==='published')return console.log('Already posted · '+state.url)
    if(!require('../agent/handoff.cjs').resumable(state))throw Error('No finished work report is waiting for delivery.')
    console.log('After login, publish '+saved.task+' · '+(saved.issueKey||saved.route.project)+' · '+config.site)
  }
  if(mode==='check'){
    if(!id)console.log('Sign in for '+config.site+' · '+(config.publishIssue||config.jiraProject))
    return
  }
  let auth
  if(mode==='oauth'){
    const app=application(config.site,process.env)
    if(!app)throw Error('Configure the AMAgent OAuth app with npm run jira:setup first.')
    auth=await browserLogin(config.site,app.clientId,app.secret)
  }else if(mode==='operator'){
    const [email,token]=fs.readFileSync(0,'utf8').trim().split(/\r?\n/)
    if(!email||!token)throw Error('Sign-in cancelled.')
    auth={email,token}
  }else throw Error('Use npm run jira:login.')
  await validate(config.site,auth,config.jiraProject,config.publishIssue)
  console.log('Verified Jira access · '+config.site+' · '+(config.publishIssue||config.jiraProject))
  if(process.env.AMAGENT_REMEMBER==='1'){
    if(remember(config.site,auth))console.log('Saved to macOS Keychain. AMAgent can now use this session.')
    else if(id)console.warn('Keychain unavailable. Using this login for this run only.')
    else throw Error('Keychain unavailable. Use npm run jira:login -- RUN_ID to publish just one run.')
  }
  if(id){
    const receipt=await publishSaved(id,{...config,voice:saved.demo||config.voiceProject?config.voice:null},auth)
    console.log('Published · '+receipt.url)
    for(const [team,status] of Object.entries(receipt.teamDelivery||{}))console.log(team+' · '+status)
  }
}
main().catch(error=>{
  console.error(error.cause?.code==='ENOTFOUND'?'Jira sign-in could not reach Atlassian. Check your network and hostname.':error.message)
  process.exitCode=1
})
