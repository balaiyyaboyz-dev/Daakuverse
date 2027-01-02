// Transparent, opt-in compatibility heuristics. This is not a trained AI model.
const overlap=(a=[],b=[])=>{const A=new Set(a.map(x=>String(x).toLowerCase()));const B=new Set(b.map(x=>String(x).toLowerCase()));if(!A.size&&!B.size)return null;const union=new Set([...A,...B]);let n=0;A.forEach(x=>{if(B.has(x))n++});return n/union.size;};
export function scoreCompatibility(viewer={},candidate={}){
 const parts=[];
 const interests=overlap(viewer.interests,candidate.interests);if(interests!==null)parts.push({name:'Shared interests',score:interests,weight:.5});
 const goals=overlap(viewer.goals,candidate.goals);if(goals!==null)parts.push({name:'Shared goals',score:goals,weight:.3});
 if(viewer.communication&&candidate.communication)parts.push({name:'Communication style',score:viewer.communication===candidate.communication?1:0.35,weight:.2});
 const totalWeight=parts.reduce((s,p)=>s+p.weight,0);
 if(!totalWeight)return {score:null,label:'Not enough profile information',reasons:['Both people need to opt in and share a few preferences.']};
 const score=Math.round(parts.reduce((s,p)=>s+p.score*p.weight,0)/totalWeight*100);
 return {score,label:score>=75?'Strong shared interests':score>=50?'Some common ground':'Different perspectives',reasons:parts.sort((a,b)=>b.score-a.score).map(p=>p.name)};
}
const issueGuides={
 connection:{title:'Connection problem',steps:['Check your internet or local hotspot connection.','Reopen Daakuverse and retry.','If messages remain stuck, save the chat ID and report the issue.'],urgency:'normal'},
 account:{title:'Account or access problem',steps:['Confirm this device has been approved.','Check whether the current account has expired or was deleted.','Ask an Owner to review the device request if needed.'],urgency:'normal'},
 safety:{title:'Safety or harassment concern',steps:['Block the account using its profile or chat menu.','Save relevant evidence before deleting the conversation.','Submit a report and avoid engaging with the account.'],urgency:'high'},
 privacy:{title:'Privacy concern',steps:['Review profile visibility and sharing settings.','Do not share passwords, Owner Codes or private keys.','Report unexpected access or data exposure immediately.'],urgency:'high'},
 wellbeing:{title:'Personal wellbeing concern',steps:['Pause notifications and step away if the app feels overwhelming.','Reach out to someone you trust.','If you may be in immediate danger, contact local emergency services or a trusted person now.'],urgency:'high'},
 other:{title:'General support',steps:['Describe what happened and what you expected.','Try restarting the app.','Send a report with the screen name and steps to reproduce.'],urgency:'normal'}
};
export function getIssueGuidance(category){return issueGuides[category]||issueGuides.other;}

export function analyzeIssueText(input=''){
 const text=String(input).toLowerCase();
 const rules=[
  {category:'safety',words:['harass','threat','bully','stalk','abuse','impersonat','blackmail','unsafe']},
  {category:'privacy',words:['privacy','leak','exposed','hacked','unauthorized','accessed my','data stolen','tracking']},
  {category:'wellbeing',words:['overwhelmed','anxious','stress','upset','addicted','distress','panic','unsafe with myself']},
  {category:'connection',words:['offline','connect','network','internet','message stuck','not sending','call drop','disconnect']},
  {category:'account',words:['login','sign in','account','approval','passcode','owner code','expired','deleted']}
 ];
 const ranked=rules.map(r=>({category:r.category,hits:r.words.filter(w=>text.includes(w))})).sort((a,b)=>b.hits.length-a.hits.length);
 return ranked[0]?.hits.length?{...getIssueGuidance(ranked[0].category),category:ranked[0].category,matchedTerms:ranked[0].hits,confidence:Math.min(.9,.45+ranked[0].hits.length*.12)}:{...getIssueGuidance('other'),category:'other',matchedTerms:[],confidence:.25};
}
