import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const publicConfigResponse = await fetch("/.netlify/functions/api", {
  method:"POST", headers:{"Content-Type":"application/json"},
  body:JSON.stringify({action:"public_config"})
});
if (!publicConfigResponse.ok) throw new Error("Portal configuration is unavailable.");
const publicConfig = await publicConfigResponse.json();
const supabase = createClient(publicConfig.url,publicConfig.publishable_key);
const $ = id => document.getElementById(id);
let session=null, examState=null, timerHandle=null, remaining=0, questionCache=[];
const show = id => { ["home","exam","result","admin"].forEach(x=>$(x).classList.toggle("hidden",x!==id)); };
async function api(action,data={},auth=true){
 const headers={"Content-Type":"application/json"};
 if(auth && session?.access_token) headers.Authorization=`Bearer ${session.access_token}`;
 const r=await fetch("/.netlify/functions/api",{method:"POST",headers,body:JSON.stringify({action,...data})});
 const j=await r.json(); if(!r.ok) throw new Error(j.error||"Request failed"); return j;
}
function err(id,e){$(id).textContent=e.message||String(e);}
$("loginBtn").onclick=async()=>{
 $("loginError").textContent="";
 try{
  const {data,error}=await supabase.auth.signInWithPassword({email:$("adminEmail").value.trim(),password:$("adminPassword").value});
  if(error) throw error; session=data.session;
  await loadSettings(); await loadQuestions(); show("admin");
 }catch(e){err("loginError",e);}
};
$("logoutBtn").onclick=async()=>{await supabase.auth.signOut();session=null;show("home");};
async function loadSettings(){
 const d=await api("admin_settings_get");
 const a=d.assessment||{};
 $("setTitle").value=a.title||"LSPD Office of Special Operations Bureau Assessment";$("setCode").value=a.access_code||"";
 $("setDuration").value=a.duration_minutes||30;$("setPass").value=a.pass_mark??85;$("setPublished").checked=!!a.is_published;
}
$("saveSettings").onclick=async()=>{
 try{await api("admin_settings_save",{title:$("setTitle").value,access_code:$("setCode").value,duration_minutes:$("setDuration").value,pass_mark:$("setPass").value,is_published:$("setPublished").checked});$("settingsMsg").textContent="Configuration saved.";}
 catch(e){$("settingsMsg").textContent=e.message;}
};
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));["settings","questions","results"].forEach(t=>$("tab-"+t).classList.toggle("hidden",t!==b.dataset.tab));if(b.dataset.tab==="results")loadResults();});
async function loadQuestions(){
 const d=await api("admin_questions_list");questionCache=d.questions||[];
 $("questionTable").innerHTML=questionCache.length?questionCache.map((q,i)=>`<div class="qcard"><div class="topline"><b>${i+1}. ${escapeHtml(q.question_text)}</b><span class="muted">${escapeHtml(q.division_scope||"ALL")} • ${q.is_active?"Active":"Inactive"}</span></div><div class="muted">Question code: <b>${escapeHtml(q.question_code||"—")}</b> • Correct answer: ${q.answer_keys?.correct_option||"Not set"}</div><div class="actions"><button class="secondary" data-edit="${q.id}">Edit</button><button class="danger" data-delete="${q.id}">Delete</button></div></div>`).join(""):"<p class='muted'>No questions added yet. Use Add question to create your question bank.</p>";
 $("questionTable").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>editQuestion(questionCache.find(q=>q.id===b.dataset.edit)));
 $("questionTable").querySelectorAll("[data-delete]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this question?")){await api("admin_question_delete",{id:b.dataset.delete});loadQuestions();}});
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function editQuestion(q=null){
 $("questionEditor").innerHTML=`<div class="qcard"><h3>${q?"Edit question":"New question"}</h3><input id="qId" type="hidden" value="${q?.id||""}">
 <label>Question code (unique)</label><input id="qCode" maxlength="32" placeholder="e.g. DB-001 / ASD-001 / MET-B-001" value="${escapeHtml(q?.question_code||"")}">
 <label>Question</label><textarea id="qText">${escapeHtml(q?.question_text||"")}</textarea>
 ${["A","B","C","D"].map(k=>`<label>Option ${k}</label><input id="opt${k}" value="${escapeHtml(q?.options?.[k]||"")}">`).join("")}
 <label>Correct answer</label><select id="qCorrect">${["A","B","C","D"].map(k=>`<option ${q?.answer_keys?.correct_option===k?"selected":""}>${k}</option>`).join("")}</select>
 <label>Question applies to</label><select id="qScope">${["ALL","B-Platoon","D-Platoon","ASD","Detective Bureau"].map(v=>`<option ${((q?.division_scope||q?.platoon_scope||"ALL")===v)?"selected":""}>${v}</option>`).join("")}</select>
 <label>Display order</label><input id="qOrder" type="number" value="${q?.sort_order??questionCache.length+1}">
 <label><input id="qActive" type="checkbox" style="width:auto" ${q?.is_active===false?"":"checked"}> Active</label>
 <div class="actions"><button id="saveQuestion">Save question</button><button class="secondary" id="cancelQuestion">Cancel</button></div><div id="qMsg" class="error"></div></div>`;
 $("saveQuestion").onclick=async()=>{try{await api("admin_question_save",{id:$("qId").value||undefined,question_code:$("qCode").value,question_text:$("qText").value,A:$("optA").value,B:$("optB").value,C:$("optC").value,D:$("optD").value,correct_option:$("qCorrect").value,division_scope:$("qScope").value,sort_order:$("qOrder").value,is_active:$("qActive").checked});$("questionEditor").innerHTML="";await loadQuestions();}catch(e){err("qMsg",e);}};
 $("cancelQuestion").onclick=()=>$("questionEditor").innerHTML="";
}
$("newQuestion").onclick=()=>editQuestion();
async function loadResults(){
 try{const d=await api("admin_results");$("resultsTable").innerHTML=d.results.length?`<table><thead><tr><th>Name</th><th>Callsign</th><th>Division / Unit</th><th>Score</th><th>Status</th><th>Started</th></tr></thead><tbody>${d.results.map(r=>`<tr><td>${escapeHtml(r.candidate_name)}</td><td>${escapeHtml(r.callsign)}</td><td>${r.platoon}</td><td>${r.score??"—"}%</td><td>${r.passed===null?r.status:(r.passed?"PASSED":"FAILED")}</td><td>${new Date(r.started_at).toLocaleString()}</td></tr>`).join("")}</tbody></table>`:"<p class='muted'>No candidate attempts yet.</p>";}catch(e){$("resultsTable").textContent=e.message;}
}
$("refreshResults").onclick=loadResults;
$("startBtn").onclick=async()=>{
 $("candidateError").textContent="";
 try{
  const name=$("candidateName").value.trim(),callsign=$("candidateCallsign").value.trim(),platoon=$("candidatePlatoon").value,code=$("candidateCode").value;
  if(!name||!callsign||!code)throw new Error("Complete your name, callsign, and examination code.");
  const d=await api("public_exam",{candidate_name:name,callsign,platoon,access_code:code},false);
  examState={attempt_id:d.attempt_id,questions:d.questions,answers:{},submitted:false};
  $("examTitle").textContent=d.title;$("candidateMeta").textContent=`${name} • ${callsign} • ${platoon}`;
  $("questionList").innerHTML=d.questions.map((q,i)=>`<div class="qcard"><div class="muted">${escapeHtml(q.code||"")}</div><b>${i+1}. ${escapeHtml(q.text)}</b>${["A","B","C","D"].map(k=>`<label class="option"><input type="radio" name="q_${q.id}" value="${k}"> <b>${k}.</b> ${escapeHtml(q.options?.[k]||"")}</label>`).join("")}</div>`).join("");
  $("questionList").querySelectorAll("input[type=radio]").forEach(r=>r.onchange=()=>{const id=r.name.slice(2);examState.answers[id]=r.value;});
  remaining=d.duration_minutes*60;$("examError").textContent="";show("exam");
  const requestFull=()=>document.documentElement.requestFullscreen?.().catch(()=>{});
  requestFull();
  timerHandle=setInterval(()=>{remaining--;const m=Math.floor(Math.max(0,remaining)/60),s=Math.max(0,remaining)%60;$("timer").textContent=`${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;if(remaining<=0)submitExam(true);},1000);
 }catch(e){err("candidateError",e);}
};
let violationBusy=false;
async function violation(){if(examState&&!examState.submitted&&!violationBusy){violationBusy=true;await submitExam(true,"Exam terminated: page visibility or fullscreen change.");}}
document.addEventListener("visibilitychange",()=>{if(document.hidden)violation();});
document.addEventListener("fullscreenchange",()=>{if(!document.fullscreenElement&&examState&&!examState.submitted)violation();});
$("submitBtn").onclick=()=>submitExam(false);
async function submitExam(forceFail=false,reason=""){
 if(!examState||examState.submitted)return;examState.submitted=true;clearInterval(timerHandle);$("submitBtn").disabled=true;
 try{
  const answers=examState.questions.map(q=>({question_id:q.id,selected_option:examState.answers[q.id]||null}));
  const result=await api("submit_exam",{attempt_id:examState.attempt_id,answers,integrity_violation:forceFail},false);
  const failed=forceFail||result.timed_out||result.integrity_violation;
  $("resultHeading").textContent=failed?"ASSESSMENT FAILED":(result.passed?"ASSESSMENT PASSED":"ASSESSMENT FAILED");
  $("resultBody").innerHTML=`<div class="grid"><div><div class="muted">Candidate score</div><div style="font-size:42px;font-weight:850">${result.score}%</div></div><div><div class="muted">Correct answers</div><div style="font-size:28px;font-weight:800">${result.correct} / ${result.total}</div></div></div><p>${failed?escapeHtml(reason||"Time limit exceeded or examination rule violation."):result.passed?"You have met the passing requirement.":"You did not meet the passing requirement."}</p>`;
  show("result");
 }catch(e){examState.submitted=false;$("examError").textContent=e.message;$("submitBtn").disabled=false;}
}
