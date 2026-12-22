// Exercise the same capture and report path on a throwaway local page.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {capture}=require('../agent/screenshots.cjs')
const {render}=require('../agent/render.cjs')
const {randomUUID}=require('node:crypto')
async function main(){
  process.umask(0o077)
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-ui-'))
  const workspace=fs.mkdtempSync(path.join(root,'page-'))
  const screens={}
  const start=new Date().toISOString()
  try{
    for(const phase of ['before','after']){
      const heading=phase==='before'?'Customers':'Customers at risk'
      fs.writeFileSync(path.join(workspace,'index.html'),
        '<!doctype html><title>Preview</title><style>body{margin:12%;font:26px system-ui;color:#152f39}span{color:#087264}</style><h1>'+heading+'</h1><span>Fictional preview</span>')
      screens[phase]=await capture(root,{workspace},phase)
      if(screens[phase].status!=='captured')throw Error(phase+' screenshot failed. '+screens[phase].hint)
    }
    if(screens.before.sha256===screens.after.sha256)throw Error('Changed fixture yielded identical images.')
    const run={id:randomUUID(),agent:'UI check',task:'Clarify the dashboard heading',started:start,finished:new Date().toISOString(),
      outcome:'completed',change:'The new heading identifies customers at risk.',reason:'The list shows only at-risk accounts.',
      verification:'Two distinct screenshots captured.',files:'index.html',revision:'Local test',
      engineering:'Review the new heading.',product:'Check the heading against the filter.',support:'Confirm that the filter is clear.',
      risk:'This check uses a fictional page.'}
    run.evidence={id:run.id,base:'sample',steps:['Rendered both states'],environment:{observed:start,node:process.version,platform:process.platform,
      arch:process.arch,branch:'sample',tree:'sample',head:'sample'},tests:[],failedBefore:[],screenshots:screens}
    await render(root,run)
    const page=fs.readFileSync(path.join(root,'brief.html'),'utf8')
    for(const phase of ['before','after'])if(!page.includes(fs.readFileSync(path.join(root,phase+'.jpg'),'base64')))throw Error('Missing image.')
    console.log('Verified two distinct UI screenshots and both embedded images.')
  }finally{fs.rmSync(root,{recursive:true,force:true})}
}
main().catch(error=>{console.error(error.message);process.exitCode=1})
