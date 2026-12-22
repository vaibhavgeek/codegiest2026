// Used only in Forge functions and the developer's local voice setup script.
const endpoint='https://api.cartesia.ai/tts/bytes'
const defaultVoice='db6b0ed5-d5d3-463d-ae85-518a07d3c2b4'
async function synthesize(text,request,key,voice=defaultVoice){
  if(!key||!text||text.length>600)throw Error('Voice input unavailable')
  const response=await request(endpoint,{
    method:'POST',
    headers:{Authorization:'Bearer '+key,'Cartesia-Version':'2026-08-14','Content-Type':'application/json'},
    body:JSON.stringify({model_id:'sonic-3.6',voice,language:'en',
      transcript:text.replace(/\bAMAgent\b/g,'A M Agent').replace(/\[([^\]]+)\]/g,'$1. ').replace(/\s+/g,' ').trim(),
      output_format:{container:'mp3',sample_rate:44100,bit_rate:96000}}),
    signal:AbortSignal.timeout(9000),redirect:'error'
  })
  if(!response.ok)throw Error('Cartesia returned HTTP '+response.status)
  const bytes=Buffer.from(await response.arrayBuffer())
  if(bytes.length<100||bytes.length>1500000||
     !(bytes.toString('ascii',0,3)==='ID3'||bytes[0]===255&&(bytes[1]&224)===224))
    throw Error('Invalid Cartesia MP3')
  return bytes
}
module.exports={synthesize}
