// AMAgent is the OAuth client. Browser output must never touch MCP stdout.
const http=require('node:http')
const {randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process')
const redirect='http://localhost:4389/jira/callback'
const scopes=['read:jira-work','write:jira-work','read:jira-user']
function authorizationURL(clientId,state){
  const url=new URL('https://auth.atlassian.com/authorize')
  url.search=new URLSearchParams({audience:'api.atlassian.com',client_id:clientId,
    scope:[...scopes,'offline_access'].join(' '),redirect_uri:redirect,state,response_type:'code',prompt:'consent'})
  return url.href
}
function openBrowser(url){
  const command=process.platform==='darwin'?'open':'xdg-open'
  return new Promise((resolve,reject)=>{
    const child=spawn(command,[url],{stdio:'ignore',env:{PATH:process.env.PATH,HOME:process.env.HOME,
      DISPLAY:process.env.DISPLAY,XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR,DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS}})
    child.once('error',reject)
    child.once('exit',status=>status===0?resolve():reject(Error('Browser unavailable.')))
  })
}
async function grant(site,clientId,secret,fields,request){
  const response=await request('https://auth.atlassian.com/oauth/token',{
    method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(15000),
    body:JSON.stringify({client_id:clientId,client_secret:secret,...fields})})
  if(!response.ok){
    const expired=fields.refresh_token&&[400,403].includes(response.status)&&(await response.json().catch(()=>({}))).error==='invalid_grant'
    throw Object.assign(Error(expired?'Jira authorization expired.':'Atlassian rejected sign-in. Check the OAuth app and callback URL.'),{status:expired?401:response.status})
  }
  const {access_token:bearer,refresh_token:refreshToken,expires_in:seconds}=await response.json()
  if(typeof bearer!=='string'||!bearer||!Number.isFinite(seconds)||seconds<=60||
    typeof refreshToken!=='string'||!refreshToken)throw Error('Invalid OAuth session. Grant offline access to AMAgent.')
  const sites=await request('https://api.atlassian.com/oauth/token/accessible-resources',{
    headers:{Authorization:'Bearer '+bearer,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!sites.ok)throw Error('Could not verify which Jira sites are available.')
  const entry=(await sites.json()).find(s=>s.url==='https://'+site&&scopes.every(scope=>s.scopes?.includes(scope)))
  if(!entry||!/^[a-f0-9-]{36}$/i.test(entry.id))throw Error('Grant Jira read and write access for '+site+' and try again.')
  return {bearer,refreshToken,clientId,cloudId:entry.id,expiresAt:Date.now()+seconds*1000}
}
function exchange(site,clientId,secret,code,request=fetch){
  return grant(site,clientId,secret,{grant_type:'authorization_code',code,redirect_uri:redirect},request)
}
async function refresh(site,app,previous,request=fetch){
  if(!previous.refreshToken||previous.clientId!==app.clientId)throw Object.assign(Error('Sign in again to AMAgent.'),{status:401})
  const auth=await grant(site,app.clientId,app.secret,{grant_type:'refresh_token',refresh_token:previous.refreshToken},request)
  if(auth.cloudId!==previous.cloudId)throw Error('The authorized Jira site changed.')
  return auth
}
function callbackHandler(state,finish){
  return (req,res)=>{
    res.setHeader('Content-Type','text/plain; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    let callback
    try{callback=new URL(req.url,redirect)}catch{}
    if(req.method!=='GET'||req.headers.host!=='localhost:4389'||callback?.origin!=='http://localhost:4389'||
      callback.pathname!=='/jira/callback'||callback.searchParams.get('state')!==state){
      res.writeHead(400).end('Invalid callback.')
      return
    }
    const code=!callback.searchParams.has('error')&&callback.searchParams.get('code')
    res.end(code?'Return to AMAgent to check sign-in. You can close this tab.':'Sign-in cancelled. Return to AMAgent.')
    finish(code)
  }
}
async function browserLogin(site,clientId,secret){
  if(!clientId||!secret)throw Error('Configure the AMAgent OAuth app first.')
  const state=randomUUID()
  const code=await new Promise((resolve,reject)=>{
    const server=http.createServer(callbackHandler(state,finish))
    const timer=setTimeout(()=>finish(),180000)
    let done=false
    function finish(code,message){
      if(done)return
      done=true
      clearTimeout(timer)
      server.close()
      if(code)resolve(code)
      else reject(Error(message||'Jira sign-in was cancelled or timed out. Retry jira_login.'))
    }
    server.once('error',()=>finish(null,'Jira login needs localhost port 4389.'))
    server.listen(4389,'127.0.0.1',()=>{
      openBrowser(authorizationURL(clientId,state)).catch(()=>finish(null,'Could not open the default browser for AMAgent.'))
    })
  })
  return exchange(site,clientId,secret,code)
}
module.exports={browserLogin,exchange,refresh,authorizationURL,callbackHandler,redirect,scopes}
