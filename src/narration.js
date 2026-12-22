const {jiraScenes}=require('../motion/scenes')
const {liveView,liveAnswer,shortReply}=require('../web/live')
const {checkpoints,quizSpeech}=require('../web/check')

// Rebuild eligible narration from the viewer's freshly authorized sources.
// Never use a caller-provided transcript for text-to-speech.
function narration(data,payload){
  const meeting=payload.meeting===true
  const {department,sources}=liveView(data,meeting)
  const scenes=jiraScenes(data,meeting,department)
  const checks=checkpoints(data,scenes,department,meeting)
  const lines=[...scenes.map(s=>s.say),...checks.map(quizSpeech)]
  if(payload.reply){
    const {question,prior}=payload.reply
    if(typeof question!=='string'||question.length>500||typeof prior!=='string'||prior.length>500)return
    const result=liveAnswer(question,data,prior,department)
    const details=[data.summary+'. Current status, '+data.status+'.',...sources.slice(1).map(s=>s.detail)]
    lines.push(result.text,shortReply(result),...details,...details.map(text=>shortReply({text})))
  }
  return lines.find(line=>line&&line===payload.text&&line.length<=600)
}
module.exports={narration}
