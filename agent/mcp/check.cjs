// Use Claude Code's project MCP configuration. Only --publish ID can write to Jira.
const path=require('node:path')
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js')
const root=path.resolve(__dirname,'../..')
const expected=['start_task','task_status','get_report','ask_report','list_tasks','cancel_task','publish_report','jira_login']

async function check(){
  const {amagent}=require('../../.mcp.json').mcpServers
  if(amagent?.type!=='stdio')throw Error('Missing AMAgent stdio configuration in .mcp.json.')
  const client=new Client({name:'amagent-project-check',version:'1.0.0'})
  const transport=new StdioClientTransport({command:amagent.command,args:amagent.args,
    cwd:root,env:{...process.env,CLAUDE_PROJECT_DIR:root}})
  try{
    await client.connect(transport)
    const {tools}=await client.listTools()
    const missing=expected.filter(name=>!tools.some(tool=>tool.name===name))
    if(missing.length)throw Error('Missing MCP tools '+missing.join(', '))
    const result=await client.callTool({name:'list_tasks',arguments:{}})
    if(result.isError)throw Error(result.content[0].text)
    const info=result.structuredContent
    if(process.argv[2]==='--publish'){
      const id=process.argv[3]
      if(process.argv.length!==4||!id)throw Error('Use npm run jira:publish -- RUN_ID')
      async function call(name){
        const r=await client.callTool({name,arguments:{id}},undefined,{timeout:300000})
        if(r.isError)throw Error(r.content[0].text)
        return r.structuredContent
      }
      const state=await call('task_status')
      console.log('AMAgent · '+id+' · '+state.phase+' · '+(state.issueKey||state.route?.project||'no target'))
      if(state.verification?.summary)console.log(state.verification.summary)
      const receipt=await call('publish_report')
      if(receipt.phase!=='published'||!receipt.url)
        throw Error(receipt.jiraLogin?.message||'No Jira receipt yet. Retry the same run ID.')
      console.log('Published · '+receipt.url)
      for(const [team,status] of Object.entries(receipt.teamDelivery||{}))console.log(team+' · '+status)
      return
    }
    if(info.project&&!tools.some(t=>t.name==='capture_ui'))throw Error('Missing project screenshot tool.')
    const bedrock=info.sonnet&&(process.env.AWS_BEARER_TOKEN_BEDROCK||require('../bedrock-key.cjs').load())
    console.log('Live Q&A · '+(bedrock?'Sonnet 5.6 credential detected (run npm run sonnet:check to verify)':'Bedrock credential unavailable'))
    console.log('AMAgent MCP · project server check passed')
    console.log(tools.map(t=>t.name).join(' · '))
    console.log('Workspace · '+(info.project||'none')+' | Tests · '+(info.testFile||'discovery'))
    console.log('Worker · '+info.agent+' | Cartesia · '+(info.voice?'configured':'captions only')+
      ' | Jira · '+(info.jiraProject||info.publishIssue||'local preview'))
    console.log('Claude Code · /mcp · amagent')
    if(process.argv.includes('--login')){
      const login=await client.callTool({name:'jira_login',arguments:{}},undefined,{timeout:240000})
      if(login.isError)throw Error(login.content[0].text)
      const jira=login.structuredContent
      if(jira.status!=='connected')throw Error(jira.message)
      console.log('Verified Jira access · '+jira.site+' · '+jira.target+' · '+jira.session)
      if(jira.session==='process only')console.warn('Keychain unavailable. Sign in again from your active MCP client.')
    }else if(info.jira.message)console.log(info.jira.message)
    else if(info.jira.site)console.log('Jira · '+info.jira.site+' · '+info.jira.status+'. Run npx run demo --login to check access.')
    console.log('The check has finished. Claude Code manages its own stdio server.')
  }finally{await client.close()}
}
check().catch(error=>{console.error(error.message);process.exitCode=1})
