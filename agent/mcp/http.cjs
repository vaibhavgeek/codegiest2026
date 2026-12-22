const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {randomBytes,timingSafeEqual}=require('node:crypto')
const {WebStandardStreamableHTTPServerTransport}=require('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js')
const {createServer,settings}=require('./server.cjs')

const assets=new Map([['/','console.html'],['/console.js','console.js'],['/console.css','console.css']])
function handler(origin,token,config=settings(process.env)){
  const expected=Buffer.from('Bearer '+token)
  return async request=>{
    const url=new URL(request.url)
    const from=request.headers.get('origin')
    if(url.origin!==origin||request.headers.get('host')!==url.host||(from&&from!==origin))
      return new Response('Invalid host or origin',{status:403})
    if(request.method==='GET'&&assets.has(url.pathname)){
      const type={'/':'text/html','/console.js':'text/javascript','/console.css':'text/css'}[url.pathname]
      return new Response(fs.readFileSync(path.join(__dirname,assets.get(url.pathname))),{
        headers:{'content-type':type+'; charset=utf-8'}
      })
    }
    if(url.pathname!=='/mcp')return new Response(null,{status:404})
    if(request.method!=='POST')return new Response(null,{status:405,headers:{allow:'POST'}})
    const supplied=Buffer.from(request.headers.get('authorization')||'')
    if(expected.length!==supplied.length||!timingSafeEqual(expected,supplied))
      return new Response('Use the private console link printed by the server.',{status:401})
    const server=createServer(config)
    const transport=new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:65536
    })
    try{
      await server.connect(transport)
      return await transport.handleRequest(request)
    }finally{await server.close()}
  }
}
function listener(origin,token){
  const respond=handler(origin,token)
  return http.createServer(async(req,res)=>{
    try{
      const method=req.method
      const request=new Request(new URL(req.url,origin),{method,headers:req.headers,
        ...(method==='POST'?{body:req,duplex:'half'}:{})})
      const response=await respond(request)
      res.writeHead(response.status,{...Object.fromEntries(response.headers),
        'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',
        'content-security-policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self' blob:; frame-ancestors 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'"})
      res.end(Buffer.from(await response.arrayBuffer()))
    }catch{
      if(!res.headersSent)res.writeHead(500)
      res.end('AMAgent request failed.')
    }
  })
}
if(require.main===module){
  process.umask(0o077)
  const port=Number(process.env.AMAGENT_PORT||4390)
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Choose a port between 1024 and 65535.')
  const origin='http://127.0.0.1:'+port
  const token=process.env.AMAGENT_MCP_TOKEN||randomBytes(32).toString('hex')
  if(!/^[a-zA-Z0-9_-]{32,128}$/.test(token))throw Error('Use a random URL-safe AMAGENT_MCP_TOKEN of 32–128 characters.')
  const httpServer=listener(origin,token)
  httpServer.once('error',error=>{
    console.error(error.code==='EADDRINUSE'?'Port in use. Set AMAGENT_PORT to another local port.':
      'Could not listen on localhost ('+error.code+'). Try npm run mcp:demo over stdio.')
    process.exitCode=1
  })
  httpServer.listen(port,'127.0.0.1',()=>{
    console.log('MCP endpoint '+origin+'/mcp')
    console.log('Private console link (keep it off camera) '+origin+'/#'+token)
  })
}
module.exports={handler,listener}
