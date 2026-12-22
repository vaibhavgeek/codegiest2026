let checks=[], check=null, atCheck=false, checkDone=false
let visited=new Set(), firstTry=new Set(), attempted=new Set(), review=[]
function resetCheck(){
  visited.clear();firstTry.clear();attempted.clear();review=[]
  $('recap').hidden=true
  check=null
  showCheck(false)
}
function showCheck(on){
  atCheck=on
  $('quiz').hidden=!on
  $('controls').hidden=$('stage').hidden=on
  $('question').placeholder=on?'Answer A or B, or ask…':'Ask about this brief…'
  if(!on)$('script').hidden=$('captions').getAttribute('aria-expanded')!=='true'
}
function readCheck(){
  if(voiceOn||answering)endVoice()
  if(!atCheck)return
  const line=quizSpeech(check)
  $('repeat').hidden=!useCartesia()||(bridge.simulation&&!Object.hasOwn(demoClips,line))
  if($('repeat').hidden)return
  $('repeat').setAttribute('aria-label','Stop question')
  $('repeat').classList.add('speaking')
  sayText(line,stopQuestion,()=>{stopQuestion();notify('Cartesia unavailable. Read the question on screen.')})
}
function stopQuestion(){
  if(!answering)cancelSpeech()
  $('repeat').setAttribute('aria-label','Read question aloud')
  $('repeat').classList.remove('speaking')
}
$('repeat').onclick=()=>$('repeat').classList.contains('speaking')?stopQuestion():readCheck()
function pauseForCheck(after,force){
  const prompt=force||checks.find(c=>c.after===after&&!visited.has(c))
  if(!prompt||atCheck)return false
  haltVideo()
  check=prompt;checkDone=false
  showCheck(true);menu(false)
  $('script').hidden=true
  $('step').textContent=(review.length?'Review':'Check '+(checks.indexOf(check)+1)+' of '+checks.length)+' · '+check.label
  $('intro').textContent=check.intro||''
  $('intro').hidden=!check.intro
  $('quizTitle').textContent=check.question
  $('quizTitle').focus({preventScroll:true})
  $('choices').replaceChildren()
  $('feedback').replaceChildren()
  $('next').replaceChildren()
  $('skip').hidden=false
  check.options.forEach((text,i)=>{
    const b=button('','',()=>grade(i))
    b.append(el('b','',i?'B':'A'),el('span','',text))
    $('choices').append(b)
  })
  readCheck()
  if(!review.length)preloadLine(scenes[check.after+1]?.say)
  return true
}
function grade(index){
  if(!atCheck||checkDone)return
  if(voiceOn||answering)endVoice()
  stopQuestion()
  const ok=index===check.correct
  if(ok&&!attempted.has(check)&&!review.length)firstTry.add(check)
  attempted.add(check)
  const choices=[...$('choices').children]
  choices[index].className=ok?'correct':'wrong'
  choices[index].disabled=true
  $('feedback').textContent=(ok?'Correct. ':'Try again. ')+check.why+' '
  refs($('feedback'),[check.ref])
  $('next').replaceChildren()
  if(ok){
    checkDone=true
    $('skip').hidden=true
    choices.forEach(b=>b.disabled=true)
    const cont=button('',review.length===1?'Finish review':check.after===-1&&!review.length?'Play brief':'Continue',resumeCheck)
    cont.id='resume';cont.append(icon('right',16));$('next').append(cont)
    cont.focus({preventScroll:true})
  }else{
    if(check.after>=0&&!review.length)$('next').append(button('','Replay scene',()=>{
      stopQuestion();endVoice();showCheck(false)
      if(bridge)playScene(check.after)
      else{movie.currentTime=scenes[check.after].start;startVideo()}
    }))
    else $('next').append(button('','Show source',()=>details(view.sources[check.ref])))
    choices[1-index].focus({preventScroll:true})
  }
}
function resumeCheck(){
  if(!atCheck)return
  endVoice();stopQuestion();visited.add(check);attempted.add(check)
  showCheck(false)
  $('play').focus({preventScroll:true})
  if(review.length){
    review.shift()
    if(review.length)return pauseForCheck(null,review[0])
    return completeBrief()
  }
  if(bridge)playScene(check.after+1)
  else startVideo()
}
function showRecap(){
  $('recap').hidden=false
  $('score').textContent=firstTry.size+' of '+checks.length+' correct on the first try'
  $('review').hidden=firstTry.size===checks.length
}
$('review').onclick=()=>{
  endVoice();$('recap').hidden=true
  review=checks.filter(q=>!firstTry.has(q))
  pauseForCheck(null,review[0])
}
function answerByVoice(text){
  const key=text.toLowerCase().replace(/[.?!,]/g,'').trim()
  if(/^(?:skip|continue|resume|next|play brief)$/.test(key)){resumeCheck();$('question').value='';return true}
  if(/^(?:repeat|read (?:it|question)|say it again)$/.test(key)){readCheck();$('question').value='';return true}
  if(checkDone)return false
  const m=key.match(/^(?:(?:option|answer|choice|i choose|i think|the answer is) )?(a|b|one|two|1|2|first|second|ay|bee)$/)
  const i=m?(/^(a|one|1|first|ay)$/.test(m[1])?0:1):check.options.findIndex(o=>o.toLowerCase().replace(/[.?!,]/g,'').trim()===key)
  if(i<0)return false
  grade(i);$('question').value=''
  return true
}
$('skip').onclick=resumeCheck
