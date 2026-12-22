const {interpolate,Easing}=require('remotion')
const {demoScenes,jiraScenes}=require('./scenes')
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v))
const ease=(v,a,b)=>interpolate(v,[a,b],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.out(Easing.cubic)})
const mint='#6cf4cb',paper='#f5fafc',muted='#b2ccd1',gold='#ffbe6a',blue='#95baff'
function sceneAt(scenes,seconds){
  let index=0
  while(index+1<scenes.length&&seconds>=scenes[index+1].start) index++
  return index
}
function draw(ctx,{scenes,sourceIds,audience,seconds,duration,reduced=false,opening,images={}}){
  const index=sceneAt(scenes,seconds), scene=scenes[index]
  const local=seconds-scene.start
  const end=scenes[index+1]?.start||duration
  const t=reduced?2.5:local+(index===0?.68:0)
  const accent=['checks','hold','empty'].includes(scene.kind)?gold:mint
  const enter=ease(t,0,.38),exit=reduced||index===scenes.length-1?0:1-ease(end-seconds,0,.16)
  ctx.save()
  ctx.setTransform(ctx.canvas.width/1280,0,0,ctx.canvas.height/720,0,0)
  const circle=(x,y,r,fill,stroke,w=2)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2)
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=w;ctx.stroke()}
  }
  function rect(x,y,w,h,r,c,border){
    if(w<=0||h<=0)return
    ctx.beginPath();ctx.roundRect(x,y,w,h,r)
    if(c){ctx.fillStyle=c;ctx.fill()}
    if(border){ctx.strokeStyle=border;ctx.lineWidth=2;ctx.stroke()}
  }
  function path(points,color,width=3,ratio=1){
    ctx.beginPath();ctx.moveTo(...points[0])
    for(let i=1;i<points.length;i++){
      const k=clamp(ratio*(points.length-1)-i+1),p=points[i-1],q=points[i]
      ctx.lineTo(p[0]+(q[0]-p[0])*k,p[1]+(q[1]-p[1])*k)
      if(k<1)break
    }
    ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
  }
  function type(str,x,y,size,color=paper,weight=500,align='left',width=1150){
    ctx.font=weight+' '+size+'px Arial, sans-serif';ctx.textAlign=align;ctx.fillStyle=color
    ctx.fillText(str,x,y,width)
  }
  function lines(str,size,width,weight){
    ctx.font=weight+' '+size+'px Arial, sans-serif'
    const out=[]
    for(const word of str.split(/\s+/)){
      const last=out.at(-1)
      if(last&&ctx.measureText(last+' '+word).width<=width)out[out.length-1]+=' '+word
      else out.push(word)
    }
    return out
  }
  function pointer(x,y,tx,ty,label,delay=0){
    const p=ease(t,.35+delay,.89+delay)
    if(!p)return
    const dir=tx>x?1:-1
    path([[tx,ty],[x+dir*36,ty],[x,y]],accent,3,p)
    ctx.save();ctx.globalAlpha*=p
    circle(x,y,6,accent);circle(x,y,12+(reduced?0:Math.sin(t*5)*3),null,accent+'70',2)
    type(label,tx,ty-15,25,accent,700,dir>0?'right':'left',290)
    ctx.restore()
  }
  const bg=ctx.createLinearGradient(0,0,1280,650)
  bg.addColorStop(0,'#091c29');bg.addColorStop(1,'#0d3039')
  ctx.fillStyle=bg;ctx.fillRect(0,0,1280,720)
  if(scene.kind==='interface'&&!opening){
    const before=scene.before&&images.before,after=scene.after&&images.after
    const ratio=clamp(local/(end-scene.start||1))
    const wipe=reduced?(before&&after&&ratio<.45?0:1):
      before&&after?ease(ratio,.32,.55):ease(ratio,.04,.2)
    const caption=after&&wipe>=.5?'AFTER':before?'BEFORE':after?'BEFORE  /  BLANK':'INTERFACE'
    const x=24,y=80,w=1232,h=552
    type(caption,32,51,24,mint,700,'left',230)
    type(scene.title,274,52,32,paper,700,'left',730)
    type(sourceIds[scene.ref],1246,50,24,muted,600,'right',200)
    ctx.save()
    rect(x,y,w,h,16,'#f5f6f6')
    ctx.clip()
    function picture(image){
      const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height
      const scale=reduced?Math.min(w/width,h/height):Math.min(w/width,1.5*h/height)
      const travel=Math.max(0,height*scale-h)
      const pan=ease(ratio,before&&after ? .58 : .32,.94)
      ctx.drawImage(image,x+(w-width*scale)/2,y+Math.max(0,(h-height*scale)/2)-travel*pan,width*scale,height*scale)
    }
    if(before)picture(before)
    if(after&&wipe>0){
      ctx.save()
      ctx.beginPath();ctx.rect(x,y,w*wipe,h);ctx.clip()
      picture(after)
      ctx.restore()
      if(wipe<1)path([[x+w*wipe,y],[x+w*wipe,y+h]],mint,5)
    }
    if(!before&&!after)type('Screenshot unavailable',640,368,36,'#375157',600,'center')
    ctx.restore()
    type(scene.body,36,684,28,paper,500,'left',1208)
    rect(0,714,1280*ratio,6,0,mint)
    ctx.restore()
    return index
  }
  const glow=ctx.createRadialGradient(950,340,8,950,340,380)
  glow.addColorStop(0,accent+'1c');glow.addColorStop(1,accent+'00')
  ctx.fillStyle=glow;ctx.fillRect(550,0,730,720)
  for(let i=690;i<1260;i+=24)for(let j=120;j<600;j+=24)circle(i,j,1.35,'#c8ffff20')
  for(let i=0;i<5;i++){
    const n=[12,26,42,26,12][i]
    rect(71+10*i,72-n/2,6,n,3,mint)
  }
  type('AMAgent',132,84,34,paper,700)
  type(audience,1207,82,28,muted,600,'right',550)
  path([[70,116],[1210,116]],'#beddee30',2)
  if(opening){
    type(sourceIds[0]+'    /    '+(opening.meeting?'STANDUP':'PERSONAL BRIEF'),72,211,28,mint,700,'left',590)
    type(opening.meeting?'Hello, team.':'Hi, '+opening.name+'.',68,318,78,paper,700,'left',635)
    type('I’m AMAgent.',68,409,78,paper,700)
    type('Your Jira handoff agent',73,469,36,muted,400)
    type(opening.count+' quick checks   ·   Ask me anytime',73,603,31,paper,600,'left',640)
    type(opening.audio,73,656,26,muted,500)
    const cx=950,cy=370
    for(let i=0;i<104;i++){
      const a=i*2*Math.PI/104
      const len=14+32*(1+Math.sin(5*a+1)*Math.cos(3*a))+13*Math.sin(13*a)
      const point=r=>[cx+Math.cos(a)*r,cy+Math.sin(a)*r]
      path([point(151),point(151+len)],i%13<8?mint+'ad':blue+'aa',5)
    }
    circle(cx,cy,126,'#103944','#72edca55',2)
    circle(cx,cy,93,mint)
    ctx.beginPath()
    ctx.moveTo(cx-22,cy-40);ctx.lineTo(cx+45,cy);ctx.lineTo(cx-22,cy+40)
    ctx.closePath();ctx.fillStyle='#0c2a33';ctx.fill()
    ctx.restore()
    return index
  }
  ctx.save()
  ctx.globalAlpha=clamp(.12+.88*enter-exit*.75)
  ctx.translate(-exit*35,30*(1-enter))
  rect(72,179,9,29,4,accent)
  type(scene.label.toUpperCase(),99,204,27,accent,700,'left',545)
  let size=76, title=lines(scene.title,size,604,700)
  while(title.length>2&&size>46){size-=3;title=lines(scene.title,size,604,700)}
  const titleY=title.length===1?348:305
  title.slice(0,3).forEach((line,i)=>type(line,68,titleY+i*(size+6),size,paper,700,'left',600))
  const y=titleY+(Math.min(3,title.length)-1)*(size+6)+68
  let bodySize=scene.body.length>70?29:34
  while(bodySize>23&&lines(scene.body,bodySize,585,400).length>3)bodySize--
  lines(scene.body,bodySize,585,400).slice(0,3).forEach((s,i)=>type(s,72,y+i*41,bodySize,muted,400,'left',585))
  ctx.save()
  ctx.translate(957,355)
  const reveal=.85+.15*enter
  ctx.scale(reveal,reveal)
  if(images.after&&scene.slot==='intro'){
    const preview=images.after
    const width=510,height=width*(preview.naturalHeight||preview.height)/(preview.naturalWidth||preview.width)
    const top=-height/2
    rect(-255,top-16,510,height+32,16,'#fff')
    ctx.drawImage(preview,-255,top,width,height)
    type('AFTER    /    '+sourceIds[scene.ref],0,height/2+59,22,mint,700,'center',485)
  } else if(scene.kind==='run'){
    const names=['Code','QA','Release']
    for(let i=0;i<3;i++){
      const y=-128+i*112
      const p=ease(t,.12*i,.12*i+.55)
      rect(-213,y-34,164,68,18,'#163946','#76c9c069')
      type(names[i],-131,y+10,29,paper,700,'center')
      path([[-49,y],[2,y],[68,-16],[108,-16]],mint,3,p)
      circle(-48,y,6,mint)
      const w=(t*.64+i/3)%1
      circle(-44+150*w,y+(-16-y)*clamp((w-.3)*2.3),6,'#ebfff8')
    }
    circle(136,-16,74,'#1a534f',mint,3)
    type('3',136,10,78,mint,700,'center')
    pointer(139,59,-16,189,'Agents',.25)
  } else if(scene.kind==='fix'){
    const p=ease(t,.04,1.05)
    for(let i=0;i<60;i++){
      const a=i*Math.PI/30-Math.PI/2,x=Math.cos(a),y=Math.sin(a)
      path([[x*139,y*139-13],[x*156,y*156-13]],i<60*p?mint:'#30545c',7)
    }
    type(String(Math.round(500*p)),0,-2,92,paper,700,'center')
    type('retries',0,46,32,muted,500,'center')
    pointer(-80,119,187,206,'0 duplicates',.31)
  } else if(scene.kind==='checks'||scene.stats){
    const {passed,total}=scene.stats||{passed:46,total:48}
    const cols=Math.min(8,total),rows=Math.ceil(total/cols),stride=rows>6?44:52
    for(let i=0;i<total;i++){
      const x=-19+(i%cols-(cols-1)/2)*52,y=-34-20+(Math.floor(i/cols)-(rows-1)/2)*stride,p=ease(t,.008*i,.008*i+.27)
      const c=i<passed?mint:gold
      rect(x,y+18*(1-p),40,40,9,i<passed?'#17514b':'#66452b',c+'5a')
      if(i<passed)path([[x+11,y+21],[x+18,y+28],[x+30,y+12]],c,3.4,p)
      else if(!scene.stats){path([[x+12,y+12],[x+28,y+28]],c,4,p);path([[x+28,y+12],[x+12,y+28]],c,4,p)}
      else path([[x+11,y+20],[x+29,y+20]],c,3.4,p)
    }
    pointer((cols-1)*26,-6+(rows-1)*stride/2,-199,210,scene.stats?passed+' of '+total+' passed':'2 of 48 failed',.13)
  } else if(scene.kind==='hold'){
    const p=ease(t,0,.39)
    for(let i=0;i<3;i++)circle(0,-28,122+26*i+Math.sin(t*3-i)*4,null,gold+(i===0?'bb':i===1?'50':'23'),3)
    for(const x of [-44,14])rect(x,-84,30,112*p,7,gold)
    pointer(0,99,-200,200,'Production off')
  } else if(scene.kind==='review'){
    const ticket=sourceIds[scene.ref]
    for(let i=2;i>=0;i--){
      const shift=i*17*ease(t,0,.63)
      rect(-202+shift,-158-shift,367,235,24,['#e6faf5','#77cdb9','#327b75'][i])
    }
    type(ticket,-166,-90,47,'#11333c',700,'left',300)
    for(let i=0;i<3;i++){
      rect(-160,-50+i*37,16,16,4,'#2b8379')
      rect(-124,-48+i*37,[221,166,195][i]*ease(t,.11*i,.4+.11*i),12,6,'#83bbb2')
    }
    pointer(45,32,205,172,'Follow up',.14)
  } else {
    const ref=sourceIds[scene.ref]
    rect(-190,-157,380,260,25,'#133945','#44938e')
    type(scene.kind==='report'?'COMMENT':scene.kind==='linked'?'LINKED WORK':scene.kind==='owner'?'JIRA STATUS':'JIRA ISSUE',-150,-97,24,muted,700)
    type(ref,-150,-16,51,accent,700,'left',305)
    for(let i=0;i<2;i++)rect(-148,20+i*30,(i?199:285)*ease(t,i*.15,i*.15+.45),11,5,'#52868b')
    pointer(67,51,197,184,scene.kind==='report'?'Source comment':scene.kind==='linked'?'Teamwork Graph':'Work item')
  }
  ctx.restore()
  ctx.restore()
  const gap=12, segment=(1136-gap*(scenes.length-1))/scenes.length
  scenes.forEach((s,i)=>{
    const x=72+i*(segment+gap)
    rect(x,600,segment,6,3,'#40616a')
    rect(x,600,segment*(i<index?1:i>index?0:clamp(local/(end-scene.start||1))),6,3,accent)
  })
  type(String(index+1).padStart(2,'0')+' / '+String(scenes.length).padStart(2,'0'),72,666,26,accent,700)
  type('Source   ·   '+sourceIds[scene.ref],1208,666,26,muted,600,'right',650)
  ctx.restore()
  return index
}
module.exports={draw,sceneAt,demoScenes,jiraScenes}
