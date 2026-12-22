const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const demo = 'example.atlassian.net'
const existing = {site:demo,product:'Jira',environment:'development',status:'Up-to-date'}
const list = 'install list --environment development --json'
const command = 'install --site '+demo+' --product jira --environment development'

function install(t, {target,rows=[],fail='',siteURL='https://'+demo}={}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'amagent-site-'))
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}))
  fs.mkdirSync(path.join(cwd,'node_modules/.bin'),{recursive:true})
  fs.writeFileSync(path.join(cwd,'node_modules/.bin/forge'),`#!/bin/sh
echo "$@" >> calls
if [ "$*" = "$FAIL" ]; then exit 1; fi
case "$*" in
  "site provision") echo "│ example │ $SITE_URL │ active │";;
  "install list "*) echo "$ROWS";;
esac
`,{mode:0o755})
  const args=[path.resolve(__dirname,'../scripts/demo.sh'),'--install-only']
  if(target)args.push(target)
  const run=spawnSync('sh',args,{cwd,encoding:'utf8',env:{...process.env,FAIL:fail,SITE_URL:siteURL,ROWS:JSON.stringify(rows)}})
  run.calls=fs.readFileSync(path.join(cwd,'calls'),'utf8').trim().split('\n')
  return run
}
test('missing demo install provisions, checks and installs without redeploying',t=>{
  const run=install(t)
  assert.equal(run.status,0,run.stderr)
  assert.deepEqual(run.calls,['site provision',list,command])
})
test('existing development installation is a successful no-op',t=>{
  const run=install(t,{rows:[existing]})
  assert.equal(run.status,0,run.stderr)
  assert.deepEqual(run.calls,['site provision',list])
  assert.match(run.stdout,/already up to date/)
})
for(const status of ['Outdated permissions','Outdated app']){
  test(status+' uses --upgrade for an existing site',t=>{
    const run=install(t,{target:'https://'+demo+'/jira',rows:[{...existing,status}]})
    assert.equal(run.status,0,run.stderr)
    assert.deepEqual(run.calls,[list,command+' --upgrade'])
  })
}
test('other sites, environments, and products do not affect the requested site',t=>{
  const run=install(t,{target:demo,rows:[{...existing,site:'second.atlassian.net'},
    {...existing,environment:'production'},{...existing,product:'Confluence'}]})
  assert.equal(run.status,0,run.stderr)
  assert.deepEqual(run.calls,[list,command])
})
test('failed or incomplete provisioning stops before installation',t=>{
  for (const args of [{fail:'site provision'},{siteURL:''}]) {
    const run=install(t,args)
    assert.equal(run.status,1)
    assert.deepEqual(run.calls,['site provision'])
  }
})
test('a failed lookup or unknown status never triggers a blind install',t=>{
  for(const args of [{fail:list},{rows:[{...existing,status:'Unknown'}]}]){
    const run=install(t,{target:demo,...args})
    assert.equal(run.status,1)
    assert.deepEqual(run.calls,[list])
  }
})
