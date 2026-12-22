const fs=require('node:fs'),esbuild=require('esbuild')
const {read,template,css,common,standalone}=require('./player-bundle.cjs')
const base64=file=>fs.readFileSync(file).toString('base64')
const scripts=JSON.parse(read('scripts.json'))
const videos=Object.fromEntries(Object.keys(scripts).map(key=>[key,'data:video/mp4;base64,'+base64('AMAgent-'+key+'.mp4')]))
const spokenReplies=Object.fromEntries(JSON.parse(read('replies.json')).map((text,i)=>[text,'data:audio/mpeg;base64,'+base64('web/replies/'+i+'.mp3')]))
const demo='const bridge=null, scripts='+JSON.stringify(scripts)+', videos='+JSON.stringify(videos)+', spokenReplies='+JSON.stringify(spokenReplies)+';\n'+read('core.js')+'\n'+common
standalone('AMAgent.html',demo)
const demoClips=require('./demo-voice.cjs').cachedClips()
standalone('AMAgent-workflow.html',['const demoClips='+JSON.stringify(demoClips)+';',read('workflow.js'),read('simulation.js'),read('live.js'),common].join('\n'))
if(process.argv.includes('--forge')){
  fs.mkdirSync('dist',{recursive:true})
  fs.writeFileSync('dist/index.html',template.replace('<!--STYLE-->','<link rel="stylesheet" href="./style.css">').replace('<!--CODE-->','<script src="./app.js"></script>'))
  fs.writeFileSync('dist/style.css',css)
  esbuild.buildSync({
    stdin:{contents:"import {invoke,router,rovo} from '@forge/bridge';const bridge={invoke,router,rovo},demoClips={};\n"+read('live.js')+'\n'+common,resolveDir:process.cwd()},
    bundle:true,platform:'browser',outfile:'dist/app.js',target:'es2022',minify:true
  })
  console.log('Created Jira Custom UI in dist')
}
