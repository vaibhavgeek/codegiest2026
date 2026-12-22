const fs=require('node:fs')
const path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const visual=/\b(ui|ux|visual|layout|style|styling|redesign|responsive|frontend|front.end|page|homepage|dashboard|website|interface|button|screen|modal|css|html|theme|navigation|component|form|chart|table|header|sidebar|player)\b/i
const phases=['before','after']
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const filename=(dir,phase)=>path.join(dir,phase+'.jpg')
function source(config){
  if(config.website)return {sample:true}
  if(config.uiURL){
    const url=new URL(config.uiURL)
    if(url.protocol!=='http:'||!['localhost','127.0.0.1'].includes(url.hostname)||url.username||url.password||url.search||url.hash)
      throw Error('AMAGENT_UI_URL must be a loopback HTTP page without credentials or query parameters.')
    return {url:url.href}
  }
  const names=config.uiFile?[config.uiFile]:['index.html','dashboard.html','dist/index.html']
  for(const file of names){
    if(!/^[\w./ -]+\.html?$/i.test(file)||path.isAbsolute(file)||file.split('/').includes('..'))throw Error('Use a workspace-relative HTML file.')
    const page=path.resolve(fs.realpathSync(config.workspace),file)
    if(fs.existsSync(page)&&fs.realpathSync(page)===page&&fs.statSync(page).isFile())return {file}
  }
  return null
}
function sample(workspace){
  const result=spawnSync(process.execPath,['--permission','--allow-fs-read='+workspace,'-e',
    "process.stdout.write(require('./site.cjs').page().body)"],{cwd:workspace,env:{},encoding:'utf8',timeout:2500,maxBuffer:500000})
  if(result.status!==0||!result.stdout)throw Error('No homepage')
  return result.stdout
}
async function screenshot(config,target){
  const workspace=fs.realpathSync(config.workspace)
  const {chromium}=require('playwright-core')
  const options={headless:true,timeout:9000,env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR}}
  if(!fs.existsSync(chromium.executablePath()))options.channel='chrome'
  const browser=await chromium.launch(options)
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1,
      colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:false})
    page.setDefaultTimeout(8500)
    const url=target.url||'https://amagent.invalid/'+(target.file||'index.html')
    const origin=new URL(url).origin
    const body=target.sample?sample(workspace):null
    await page.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url())
      if(u.origin!==origin||req.method()!=='GET')return route.abort()
      if(target.url)return route.continue()
      if(target.sample)return u.href===url?route.fulfill({contentType:'text/html',body}):route.abort()
      try{
        const relative=decodeURIComponent(u.pathname.slice(1))
        const local=path.resolve(workspace,relative)
        if(!local.startsWith(workspace+path.sep)||!/^([\w -]+\/)*[\w -][\w .-]*\.(html?|css|m?js|png|svg|jpe?g|webp|woff2?|gif|ico)$/i.test(relative)||
          fs.realpathSync(local)!==local||!fs.statSync(local).isFile())return route.abort()
        return route.fulfill({path:local})
      }catch{return route.abort()}
    })
    const response=await page.goto(url,{waitUntil:'load'})
    if(!response?.ok()||new URL(page.url()).origin!==origin)throw Error('UI unavailable')
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(300)
    for(const quality of [78,55,34]){
      const jpeg=await page.screenshot({type:'jpeg',quality,animations:'disabled',mask:[page.locator('input[type=password],[data-private]')]})
      if(jpeg.length<=144000)return jpeg
    }
    throw Error('Screenshot too large')
  }finally{await browser.close()}
}
async function capture(dir,config,phase,render=screenshot){
  if(!phases.includes(phase))throw Error('Invalid phase.')
  const file=filename(dir,phase)
  if(phase==='before'&&config.completedWork&&!config.beforeCapture)return {status:'not recorded before edits'}
  try{
    const target=source(config)
    if(!target)return phase==='before'?
      {status:'Blank (no preview page)',hint:'Continue with the work. Leave beforeCapture unset and use ui=true to capture the result.'}:
      {status:'no preview page',hint:'Set AMAGENT_UI_FILE or AMAGENT_UI_URL.'}
    const bytes=phase==='before'&&config.beforeCapture?fs.readFileSync(config.beforeCapture):await render(config,target)
    if(bytes.length>144000||bytes[0]!==255||bytes[1]!==216)throw Error('Invalid screenshot')
    fs.writeFileSync(file,bytes,{mode:0o600,flag:'wx'})
    return {status:'captured',sha256:hash(bytes),parts:Math.ceil(bytes.length/21000),width:1280,height:800}
  }catch{return {status:'capture failed',hint:'Check the preview and Playwright Chromium installation. Retry before editing.'}}
}
function needsUI(config){
  return !!(config.website||!config.demo&&(config.ui||config.uiFile||config.uiURL||config.beforeCapture||visual.test(config.assignment||config.task)))
}
async function baseline(root,config){
  if(!config.workspace)throw Error('Set up a project workspace before capturing a UI.')
  const id=randomUUID(),dir=path.join(root,'.captures',id)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const result=await capture(dir,config,'before')
  if(result.status!=='captured')return result
  fs.writeFileSync(path.join(dir,'source.json'),JSON.stringify({workspace:config.workspace,target:source(config)}),{mode:0o600})
  return {status:result.status,beforeCapture:id,next:'Keep this ID. Pass beforeCapture to start_task for the same project.'}
}
function baselineFile(root,config,id){
  const dir=path.join(root,'.captures',id)
  const record=JSON.parse(fs.readFileSync(path.join(dir,'source.json'),'utf8'))
  if(record.workspace!==config.workspace||JSON.stringify(record.target)!==JSON.stringify(source(config)))throw Error('Different screenshot target.')
  return filename(dir,'before')
}
function pictures(dir,evidence){
  const images={}
  for(const phase of phases){
    const info=evidence?.screenshots?.[phase]
    if(info?.status!=='captured')continue
    const bytes=fs.readFileSync(filename(dir,phase))
    if(hash(bytes)!==info.sha256)throw Error('Screenshot identity mismatch.')
    images[phase]=bytes.toString('base64')
  }
  return images
}
async function publishImages(jira,dir,commentId,evidence){
  const images=pictures(dir,evidence)
  for(const [phase,base64] of Object.entries(images)){
    for(let i=0;i<base64.length;i+=28000){
      await jira('comment/'+commentId+'/properties/amagent-'+phase+'-'+(i/28000),
        {id:evidence.id,image:base64.slice(i,i+28000)},'PUT')
    }
  }
}
module.exports={capture,needsUI,source,baseline,baselineFile,pictures,publishImages}
