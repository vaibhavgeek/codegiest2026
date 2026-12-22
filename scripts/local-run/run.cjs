#!/usr/bin/env node
const {spawnSync}=require('node:child_process')
const path=require('node:path')
const [name,...args]=process.argv.slice(2)
if(name!=='demo'||(args.length&&!args[0].startsWith('--'))){
  console.error('Use npx run demo [--replay] [--issue KEY].')
  process.exit(1)
}
const child=spawnSync('sh',['scripts/demo.sh',...args],{cwd:path.resolve(__dirname,'../..'),stdio:'inherit'})
process.exitCode=child.status??1
