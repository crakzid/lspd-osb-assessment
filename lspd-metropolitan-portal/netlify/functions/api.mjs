import { createClient } from "@supabase/supabase-js";

const URL = process.env.SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SECRET_KEY;
const PUBLISHABLE = process.env.SUPABASE_PUBLISHABLE_KEY;

const headers = {
  "Access-Control-Allow-Origin": process.env.URL || "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
// Netlify Functions (v2) must return a standard Response object.
const reply = (status, body) => Response.json(body, { status, headers });

// Error carrying an explicit HTTP status, so the catch block can answer with the right code.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const db = () => {
  if (!URL || !SERVICE) throw new HttpError(500, "Server configuration is incomplete.");
  return createClient(URL, SERVICE, { auth: { persistSession: false } });
};
const safeText = (v, max=180) => String(v ?? "").trim().slice(0,max);

async function adminClient(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Admin login required.");
  const supabase = db();
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) throw new HttpError(401, "Invalid or expired admin session.");
  const { data: role } = await supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
  if (role?.role !== "admin") throw new HttpError(403, "Admin permission required.");
  return supabase;
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." });
  try {
    let body;
    try {
      const raw = await req.text();
      body = JSON.parse(raw || "{}");
    } catch {
      return reply(400, { error: "Invalid JSON request body." });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply(400, { error: "Invalid request body." });
    const action = safeText(body.action, 50);
    const supabase = db();

    if (action === "public_config") {
      if (!URL || !PUBLISHABLE) throw new HttpError(500, "Public Supabase configuration is incomplete.");
      return reply(200, { url: URL, publishable_key: PUBLISHABLE });
    }

    if (action === "public_exam") {
      const { data: exams, error } = await supabase.from("assessments")
        .select("id,title,access_code,duration_minutes,pass_mark")
        .eq("is_published", true).order("created_at", { ascending: false }).limit(1);
      if (error) throw error;
      if (!exams?.length) return reply(404, { error: "Assessment is not currently published." });
      const exam = exams[0];
      const platoon = safeText(body.platoon, 20);
      if (!["B-Platoon","D-Platoon","ASD","Detective Bureau"].includes(platoon)) return reply(400, { error: "Select a valid division or unit." });
      if (safeText(body.access_code,100) !== String(exam.access_code || "")) return reply(403, { error: "Invalid examination code." });
      const { data: qs, error: qe } = await supabase.from("questions")
        .select("id,question_code,question_text,options,division_scope,sort_order")
        .eq("assessment_id", exam.id).eq("is_active", true)
        .in("division_scope", ["ALL", platoon]).order("sort_order");
      if (qe) throw qe;
      if (!qs?.length) return reply(400, { error: "No questions are configured for this platoon." });
      const shuffled = [...qs].sort(() => Math.random() - 0.5);
      const { data: attempt, error: ae } = await supabase.from("attempts").insert({
        assessment_id: exam.id,
        candidate_name: safeText(body.candidate_name,100),
        callsign: safeText(body.callsign,40),
        platoon,
        status:"in_progress"
      }).select("id,started_at").single();
      if (ae) throw ae;
      return reply(200, {
        attempt_id: attempt.id, started_at: attempt.started_at,
        title: exam.title, duration_minutes: exam.duration_minutes,
        questions: shuffled.map(q => ({id:q.id, code:q.question_code, text:q.question_text, options:q.options}))
      });
    }

    if (action === "submit_exam") {
      const attemptId = safeText(body.attempt_id,80);
      const answers = Array.isArray(body.answers) ? body.answers : [];
      if (!attemptId) return reply(400,{error:"Missing attempt."});
      const { data: attempt, error: ae } = await supabase.from("attempts").select("*,assessments(duration_minutes,pass_mark)").eq("id",attemptId).single();
      if (ae || !attempt || attempt.status !== "in_progress") return reply(400,{error:"Attempt not found or already submitted."});
      const { data: questions, error: qe } = await supabase.from("questions").select("id").eq("assessment_id",attempt.assessment_id).eq("is_active",true).in("division_scope",["ALL",attempt.platoon]);
      if (qe) throw qe;
      const qids = new Set((questions||[]).map(q=>q.id));
      const clean = answers.filter(a=>qids.has(a.question_id) && ["A","B","C","D"].includes(a.selected_option));
      const { data: keys, error: ke } = await supabase.from("answer_keys").select("question_id,correct_option").in("question_id",[...qids]);
      if (ke) throw ke;
      const keyMap = new Map((keys||[]).map(k=>[k.question_id,k.correct_option]));
      const answerMap = new Map(clean.map(a=>[a.question_id,a.selected_option]));
      const total = qids.size;
      const correct = [...qids].filter(id=>answerMap.get(id) === keyMap.get(id) && keyMap.has(id)).length;
      const elapsed = (Date.now() - new Date(attempt.started_at).getTime())/60000;
      const timedOut = elapsed > Number(attempt.assessments.duration_minutes || 30) + 0.25;
      const integrityViolation = body.integrity_violation === true;
      const score = total ? Math.round((correct/total)*10000)/100 : 0;
      const passed = !timedOut && !integrityViolation && score >= Number(attempt.assessments.pass_mark || 85);
      const rows = [...qids].map(id=>({attempt_id:attemptId,question_id:id,selected_option:answerMap.get(id)||null}));
      if (rows.length) {
        const { error: ansErr } = await supabase.from("attempt_answers").insert(rows);
        if (ansErr) throw ansErr;
      }
      const { error: upErr } = await supabase.from("attempts").update({
        score, passed, status: (timedOut || integrityViolation) ? "failed" : "submitted", submitted_at:new Date().toISOString()
      }).eq("id",attemptId).eq("status","in_progress");
      if (upErr) throw upErr;
      return reply(200,{score,correct,total,passed:passed && !timedOut && !integrityViolation,timed_out:timedOut,integrity_violation:integrityViolation});
    }

    const admin = await adminClient(req);

    if (action === "admin_settings_get") {
      const {data,error}=await admin.from("assessments").select("*").order("created_at",{ascending:false}).limit(1);
      if(error) throw error;
      return reply(200,{assessment:data?.[0]||null});
    }
    if (action === "admin_settings_save") {
      const values = {
        title:safeText(body.title,120) || "LSPD Office of Special Operations Bureau Assessment",
        access_code:safeText(body.access_code,100),
        duration_minutes:Math.max(1,Math.min(240,Number(body.duration_minutes)||30)),
        pass_mark:Math.max(0,Math.min(100,Number(body.pass_mark)||0)),
        is_published:!!body.is_published
      };
      const {data:existing,error:findErr}=await admin.from("assessments").select("id").order("created_at",{ascending:false}).limit(1);
      if(findErr) throw findErr;
      const result = existing?.length
        ? await admin.from("assessments").update(values).eq("id",existing[0].id).select().single()
        : await admin.from("assessments").insert(values).select().single();
      if(result.error) throw result.error;
      return reply(200,{assessment:result.data});
    }
    if (action === "admin_questions_list") {
      const {data:exams,error:ee}=await admin.from("assessments").select("id").order("created_at",{ascending:false}).limit(1);
      if(ee) throw ee;
      if(!exams?.length) return reply(200,{questions:[]});
      const {data:qs,error}=await admin.from("questions").select("*,answer_keys(correct_option)").eq("assessment_id",exams[0].id).order("sort_order");
      if(error) throw error;
      return reply(200,{questions:qs||[]});
    }
    if (action === "admin_question_save") {
      const {data:exam,error:ee}=await admin.from("assessments").select("id").order("created_at",{ascending:false}).limit(1).single();
      if(ee) throw ee;
      const q = {
        assessment_id:exam.id,
        question_code:safeText(body.question_code,32).toUpperCase(),
        question_text:safeText(body.question_text,1200),
        options:{A:safeText(body.A,500),B:safeText(body.B,500),C:safeText(body.C,500),D:safeText(body.D,500)},
        division_scope:["ALL","B-Platoon","D-Platoon","ASD","Detective Bureau"].includes(body.division_scope)?body.division_scope:"ALL",
        sort_order:Number(body.sort_order)||0,
        is_active:body.is_active !== false
      };
      if(!q.question_code || !q.question_text || Object.values(q.options).some(v=>!v)) return reply(400,{error:"Question code, question text, and all four options are required."});
      let saved;
      if(body.id) {
        const {data,error}=await admin.from("questions").update(q).eq("id",body.id).select().single();
        if(error) {
          if(error.code === "23505") return reply(409,{error:"That question code is already in use. Please choose a unique code."});
          throw error;
        }
        saved=data;
      } else {
        const {data,error}=await admin.from("questions").insert(q).select().single();
        if(error) {
          if(error.code === "23505") return reply(409,{error:"That question code is already in use. Please choose a unique code."});
          throw error;
        }
        saved=data;
      }
      const {error:keyErr}=await admin.from("answer_keys").upsert({question_id:saved.id,correct_option:body.correct_option});
      if(keyErr) throw keyErr;
      return reply(200,{question:saved});
    }
    if (action === "admin_question_delete") {
      const {error}=await admin.from("questions").delete().eq("id",body.id);
      if(error) throw error;
      return reply(200,{ok:true});
    }
    if (action === "admin_results") {
      const {data,error}=await admin.from("attempts").select("id,candidate_name,callsign,platoon,score,passed,status,started_at,submitted_at").order("started_at",{ascending:false}).limit(500);
      if(error) throw error;
      return reply(200,{results:data||[]});
    }
    return reply(400,{error:"Unknown action."});
  } catch (err) {
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599 ? err.status : 400;
    if (status >= 500) console.error("API error:", err);
    return reply(status, { error: err?.message || "Request failed." });
  }
};
