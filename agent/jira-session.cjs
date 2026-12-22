// Project defaults are public. Never put credentials in MCP arguments, run files or .mcp.json.
const path=require('node:path')
const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const {jiraClient}=require('./jira.cjs')
const defaultSite='one-atlas-y3n6d.atlassian.net'
const defaultProject='APD'
const directory=path.resolve(__dirname,'../.amagent')
function siteName(host){
  if(!/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/.test(host))throw Error('Use a Jira Cloud site hostname.')
  return host
}
const service=site=>site.startsWith('app:')?'AMAgent.OAuth.'+siteName(site.slice(4)):'AMAgent.Jira.'+siteName(site)
const marker=site=>path.join(directory,service(site)+'.login')
const account='amagent-local'
function remember(site,auth){
  if(process.platform!=='darwin')return false
  // Pass private data through stdin, never the command line or a repository file.
  const data=Buffer.from(JSON.stringify(auth)).toString('base64')
  const saved=spawnSync('/usr/bin/security',['-i'],{input:'add-generic-password -U -a '+account+' -s '+service(site)+' -w '+data+'\n',
    timeout:30000,stdio:['pipe','ignore','ignore']})
  if(saved.status!==0)return false
  fs.mkdirSync(directory,{recursive:true,mode:0o700})
  fs.writeFileSync(marker(site),'macOS Keychain\n',{mode:0o600})
  const read=fromKeychain(site)
  return !!read&&JSON.stringify(read)===JSON.stringify(auth)
}
function fromKeychain(site){
  if(process.platform!=='darwin'||!fs.existsSync(marker(site)))return null
  const result=spawnSync('/usr/bin/security',['find-generic-password','-s',service(site),'-a',account,'-w'],
    {timeout:15000,encoding:'utf8'})
  if(result.status!==0)return null
  try{
    const auth=JSON.parse(Buffer.from(result.stdout.trim(),'base64').toString())
    if(site.startsWith('app:'))return auth.clientId&&auth.secret?auth:null
    if(auth.bearer&&auth.cloudId&&(auth.refreshToken||auth.expiresAt>Date.now()+60000))return auth
    if(auth.email&&auth.token)return auth
  }catch{}
  return null
}
function forget(site){
  if(!fs.existsSync(marker(site)))return
  const result=spawnSync('/usr/bin/security',['delete-generic-password','-s',service(site),'-a',account],{stdio:'ignore'})
  if(result.status!==0&&result.status!==44)throw Error('Could not remove the AMAgent login from Keychain.')
  fs.unlinkSync(marker(site))
}
// A sandboxed setup can stage one app in a private macOS user temp directory.
// The project marker contains only the private directory path, never the secret.
function pendingApp(site){
  const pointer=marker('app:'+siteName(site))+'.pending'
  if(process.platform!=='darwin'||!fs.existsSync(pointer))return null
  const dir=fs.readFileSync(pointer,'utf8').trim()
  if(!/^\/(?:private\/)?var\/folders\/[\w-]+\/[\w-]+\/T\/amagent-setup-[a-zA-Z0-9]{6}$/.test(dir))
    throw Error('Invalid AMAgent setup marker.')
  const file=path.join(dir,'oauth.json')
  if(!fs.existsSync(file))return null
  const ownerOnly=stat=>stat.uid===process.getuid()&&!(stat.mode&0o077)
  const folder=fs.lstatSync(dir),item=fs.lstatSync(file)
  if(!folder.isDirectory()||!ownerOnly(folder)||!item.isFile()||!ownerOnly(item)||item.nlink!==1||item.size>8192)
    throw Error('AMAgent setup requires a private file owned by this user.')
  let app
  try{app=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
  if(![app?.clientId,app?.secret].every(v=>typeof v==='string'&&v&&!/\s/.test(v)))
    throw Error('Invalid AMAgent OAuth configuration.')
  return {app,clear(){
    fs.rmSync(file,{force:true})
    fs.rmSync(pointer,{force:true})
    try{fs.rmdirSync(dir)}catch{}
  }}
}
function saveApp(site,app){
  const staged=pendingApp(site)
  if(!remember('app:'+siteName(site),app))return false
  staged?.clear()
  return true
}
function application(site,env){
  if(env.AMAGENT_OAUTH_CLIENT_ID || env.AMAGENT_OAUTH_CLIENT_SECRET){
    if(!env.AMAGENT_OAUTH_CLIENT_ID||!env.AMAGENT_OAUTH_CLIENT_SECRET)throw Error('Both AMAgent OAuth client settings are required.')
    return {clientId:env.AMAGENT_OAUTH_CLIENT_ID,secret:env.AMAGENT_OAUTH_CLIENT_SECRET}
  }
  const staged=pendingApp(site)
  if(!staged)return fromKeychain('app:'+siteName(site))
  if(remember('app:'+site,staged.app))staged.clear()
  return staged.app
}
function loginHint(site,id){
  return {status:'login_required',site,tool:'jira_login',
    message:'Sign in with AMAgent jira_login.'+(id?' Then retry publish_report with the same ID.':'')}
}
async function validate(site,auth,project,issue,client=jiraClient(site,auth)){
  const self=await client('myself')
  if(!self.accountId)throw Error('Jira did not return a signed-in account.')
  const target=await client(issue?'issue/'+issue+'?fields=summary':'project/'+project)
  if(target.key!==(issue||project))throw Error('Jira returned a different target.')
  return self.accountId
}
module.exports={fromKeychain,saveApp,application,defaultSite,defaultProject,siteName,loginHint,remember,forget,validate}
