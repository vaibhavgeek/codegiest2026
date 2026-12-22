const fs=require('node:fs')
const path=require('node:path')
const esbuild=require('esbuild')
const read=name=>fs.readFileSync(path.join(__dirname,'../web',name),'utf8')
const template=read('index.html'),css=read('style.css')
const bundle=esbuild.buildSync({
  entryPoints:[path.join(__dirname,'../motion/index.js')],bundle:true,globalName:'BriefMotion',
  platform:'browser',write:false,minify:true,target:'es2022'
}).outputFiles[0].text
const common=[bundle,...['check.js','ui.js','narrator.js','player.js','interaction.js',
  'local-voice.js','conversation.js'].map(read),'init()'].join('\n')
function standalone(file,code){
  new (require('node:vm').Script)(code)
  const html=template.replace('<!--STYLE-->',()=>'<style>'+css+'</style>')
    .replace('<!--CODE-->',()=>'<script>\n'+code.replace(/<\/script/gi,'<\\/script')+'\n</script>')
  fs.writeFileSync(file,html)
  console.error('Created standalone '+file)
}
module.exports={read,template,css,common,standalone}
