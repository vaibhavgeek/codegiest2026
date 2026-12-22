// One trusted operator. Credentials stay out of shell arguments, MCP, web resources
// and run artifacts. Bootstrap ciphertext and its temporary wrapping key are
// separated so copying the project cannot copy a usable Bedrock credential.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {spawnSync}=require('node:child_process')
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto')
// Keep the original Keychain identifier across model upgrades.
const service='AMAgent.Bedrock.Sonnet45'
const account='amagent-local'
const folder=path.resolve(__dirname,'../.amagent')
const pending=path.join(folder,'bedrock.pending')
const marker=path.join(folder,'bedrock.login')
const valid=value=>typeof value==='string'&&/^ABSK[A-Za-z0-9+/_=-]{40,3000}$/.test(value)
function readKeychain(){
  if(process.platform!=='darwin')return
  const r=spawnSync('/usr/bin/security',['find-generic-password','-a',account,'-s',service,'-w'],
    {encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']})
  if(r.status===0&&valid(r.stdout.trim()))return r.stdout.trim()
}
function saveKeychain(value){
  if(!valid(value)||process.platform!=='darwin')return false
  const r=spawnSync('/usr/bin/security',['-i'],{input:'add-generic-password -U -a '+account+' -s '+service+' -w '+value+'\n',
    timeout:15000,stdio:['pipe','ignore','ignore']})
  if(r.status!==0||readKeychain()!==value)return false
  fs.writeFileSync(marker,'macOS Keychain\n',{mode:0o600})
  return true
}
function privateFile(file){
  const s=fs.lstatSync(file)
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)||s.size>8192)throw Error('Invalid Bedrock setup permissions.')
  return fs.readFileSync(file)
}
function staged(){
  if(!fs.existsSync(pending))return
  const {dir,iv,tag,body}=JSON.parse(privateFile(pending).toString())
  if(!/^\/(?:private\/)?var\/folders\/[\w-]+\/[\w-]+\/T\/amagent-model-[a-zA-Z0-9]{6}$/.test(dir))throw Error('Invalid staging path.')
  if(!fs.existsSync(path.join(dir,'wrap')))return
  const base=fs.lstatSync(dir)
  if(!base.isDirectory()||base.uid!==process.getuid()||(base.mode&0o077))throw Error('Invalid staging folder.')
  const wrap=path.join(dir,'wrap')
  const read=createDecipheriv('aes-256-gcm',privateFile(wrap),Buffer.from(iv,'hex'))
  read.setAuthTag(Buffer.from(tag,'hex'))
  const value=Buffer.concat([read.update(Buffer.from(body,'base64')),read.final()]).toString()
  if(!valid(value))throw Error('Invalid Bedrock credential.')
  return {value,clear(){
    fs.rmSync(wrap,{force:true})
    fs.rmSync(pending,{force:true})
    try{fs.rmdirSync(dir)}catch{}
  }}
}
function store(value){
  if(!valid(value))throw Error('Expected an AWS Bedrock long-term API key.')
  fs.mkdirSync(folder,{mode:0o700,recursive:true})
  if(saveKeychain(value)){
    if(fs.existsSync(pending))staged()?.clear()
    return 'Keychain'
  }
  if(process.platform!=='darwin'||fs.existsSync(pending))throw Error('Keychain unavailable.')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'amagent-model-'))
  const key=randomBytes(32),iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  const body=Buffer.concat([cipher.update(value),cipher.final()]).toString('base64')
  fs.writeFileSync(path.join(dir,'wrap'),key,{flag:'wx',mode:0o600})
  fs.writeFileSync(pending,JSON.stringify({dir,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),body}),{flag:'wx',mode:0o600})
  if(staged()?.value!==value)throw Error('Bedrock credential staging failed.')
  return 'encrypted temporary storage'
}
function load(){
  const tmp=staged()
  if(!tmp)return fs.existsSync(marker)?readKeychain():undefined
  if(saveKeychain(tmp.value))tmp.clear()
  return tmp.value
}
module.exports={store,load}
