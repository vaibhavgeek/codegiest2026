const session=require('./jira-session.cjs')
const oauth=require('./jira-oauth.cjs')

function setup(site){
  return {status:'setup_required',site,callback:oauth.redirect,scopes:oauth.scopes,
    message:'Configure the AMAgent OAuth app once with npm run jira:setup on this Mac. Never paste the client secret in chat. Then call AMAgent jira_login.'}
}
const fresh=auth=>auth?.expiresAt>Date.now()+120000

// Serialize login/rotation inside this MCP instance. Detached jobs reload the
// newest Keychain grant before rotating it, including after a long coding task.
function access(config,env,store=session,provider=oauth){
  const {site}=config
  let memory,pending,rejected
  const application=()=>store.application(site,env)
  function current(app){
    if(!app&&config.email&&config.token)return {email:config.email,token:config.token}
    if(!app)return null
    const auth=memory||store.fromKeychain(site)
    return auth?.clientId===app.clientId?auth:null
  }
  function status(){
    if(!config.publishIssue&&!config.jiraProject)return {status:'disabled'}
    const app=application()
    const auth=current(app)
    if(!auth&&!app)return setup(site)
    if(!auth||rejected)return session.loginHint(site)
    return {site,status:fresh(auth)||auth.token?'configured':'refresh_required',method:auth.token?'operator':'oauth'}
  }
  async function authorize(){
    if(!config.publishIssue&&!config.jiraProject)throw Error('Jira publishing is disabled.')
    const app=application()
    let auth=current(app)
    let changed=false
    if(auth?.bearer&&!fresh(auth)&&!rejected){
      try{auth=await provider.refresh(site,app,auth);changed=true}
      catch(error){if(error.status!==401)throw error;auth=null}
    }
    for(let attempt=0;attempt<2;attempt++){
      if(!auth||rejected){
        if(!app)return {jiraLogin:setup(site)}
        auth=await provider.browserLogin(site,app.clientId,app.secret)
        changed=true
      }
      if(changed){
        memory=store.remember(site,auth)?null:auth
      }
      try{
        const accountId=await session.validate(site,auth,config.jiraProject,config.publishIssue)
        rejected=false
        return {auth,accountId,app,storage:auth.token?'environment':memory?'process only':'Keychain'}
      }catch(error){
        if(error.status!==401)throw error
        rejected=true
        if(changed||!app)throw error
      }
    }
  }
  return {status,reject:()=>{rejected=true},authorize:()=>pending??=authorize().finally(()=>{pending=null})}
}

async function permissions(jira,project,issue){
  const keys=['BROWSE_PROJECTS','ADD_COMMENTS','EDIT_OWN_COMMENTS','EDIT_ALL_COMMENTS']
  if(!issue)keys.push('CREATE_ISSUES')
  const query=new URLSearchParams({...(issue?{issueKey:issue}:{projectKey:project}),permissions:keys.join(',')})
  const data=await jira('mypermissions?'+query)
  const has=key=>data.permissions?.[key]?.havePermission===true
  const missing=keys.filter(key=>!key.startsWith('EDIT_')&&!has(key))
  if(!has('EDIT_OWN_COMMENTS')&&!has('EDIT_ALL_COMMENTS'))missing.push('EDIT_OWN_COMMENTS or EDIT_ALL_COMMENTS')
  if(missing.length)throw Error('Missing Jira permissions for '+(issue||project)+' — '+missing.join(', ')+'. Ask a Jira project administrator for access.')
  return {browse:true,comment:true,attachEvidence:true,...(!issue?{create:true}:{})}
}

async function workerSession(site,auth,app,store=session,provider=oauth){
  if(!auth?.bearer||fresh(auth))return auth
  if(!app)throw Object.assign(Error('Jira login expired. Resume with publish_report.'),{status:401})
  const saved=store.fromKeychain(site)
  if(saved?.clientId===app.clientId&&saved.cloudId===auth.cloudId&&saved.expiresAt>auth.expiresAt)auth=saved
  if(fresh(auth))return auth
  const next=await provider.refresh(site,app,auth)
  store.remember(site,next)
  return next
}
module.exports={access,permissions,workerSession}
