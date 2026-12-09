"use strict";
(() => {
  const root=document.querySelector("#studio"), notice=document.querySelector("#notice");
  const remote=location.hostname==="behjat-vr.github.io";
  const url=remote?"https://slvr-zheli-lab.mh-rezaiy-vr.workers.dev/api/studio":"/api/school/studio";
  const keyName="slvr.lesson-studio.teacher.v1";
  const invite=new URLSearchParams(location.hash.slice(1)).get("class");
  const member=new URLSearchParams(location.hash.slice(1)).get("member");
  let secret="",state,tab="lesson",selected=null,dirty=false,busy=false;
  try {if (!invite) secret=member||sessionStorage.getItem(keyName)||"";} catch {}
  const errors={"question-count":"تعداد تمرین و تکلیف را مشخص کن. هر درس حداکثر ۲۰ سؤال دارد.","placement-unclear":"شمارهٔ سؤال و جایگاه آن را روشن بنویس. سؤال‌ها در فهرست بالا شماره‌گذاری شده‌اند.",session:"برای ادامه وارد حساب مدرسه شو یا کلید ورود معلم را بررسی کن.",forbidden:"اجازهٔ این عملیات را نداری.",changed:"این نسخه تغییر کرده است. آخرین نسخه را بارگیری کن و دوباره مرور کن.",invalid:"مقدارها، طول نوشته‌ها و انتخاب سؤال‌ها را بررسی کن.","questions-needed":"دست‌کم یک سؤال از بانک انتخاب و درس را ذخیره کن.","generation-failed":"استاد رضایی فعلاً پیش‌نویس نداد. نوشته‌هایت حفظ شده‌اند.","rate":"لطفاً کمی بعد دوباره تلاش کن."};
  function el(tag,text){const n=document.createElement(tag);if(text)n.textContent=text;return n;}
  function button(text,run,primary=false){
    const b=el("button",text);b.type="button";if(primary)b.className="primary";
    b.onclick=()=>void act(run);return b;
  }
  async function act(run){
    if(busy)return;
    busy=true;root.inert=true;notice.textContent="";
    try{await run();}catch(e){notice.textContent=errorText(e);}
    finally{root.inert=false;busy=false;}
  }
  function errorText(e){
    const detail=e.details?.details||e.details||{};
    const shortage=detail.shortage||detail.shortfall;
    if(e.message==="insufficient-questions" && shortage){
      if(typeof shortage!=="object")return "کمبود سؤال: "+shortage;
      return "کمبود سؤال: تمرین "+(shortage.practice||0)+"، تکلیف "+(shortage.homework||0)+"، مشترک "+(shortage.shared||0);
    }
    if(e.status===401)return "برای ادامه وارد حساب شو یا کلید ورود را بررسی کن.";
    if(e.status===403)return "این ابزار برای نقش یا کلاس فعلی در دسترس نیست.";
    return errors[e.message]||({"already-closed":"این سؤال بسته شده است.","personal-info":"لطفاً شماره تلفن، ایمیل یا لینک شخصی را در پیام ننویس.","ambiguous-context":"کلاس یا درس موردنظر را انتخاب کن."})[e.message]||detail.message||"عملیات کامل نشد. دوباره تلاش کن.";
  }
  async function api(data,target=url,method="POST"){

    const headers={"Content-Type":"application/json"};
    if(remote && secret && !invite)headers.Authorization="Bearer "+secret;
    const r=await fetch(target,{method,headers,credentials:remote?"omit":"same-origin",redirect:"error",cache:"no-store",
      body:method==="GET"?undefined:JSON.stringify({...data,...(invite?{invite}:{})})});
    const v=await r.json();if(!r.ok)throw Object.assign(Error(v.error),{status:r.status,details:v});return v;
  }
  const publicTools=remote?url.replace(/\/api\/studio$/,"/api/public-studio"):null;
  let toolRoute=publicTools,allowed=new Set();
  async function discover(){
    allowed=new Set();
    try{
      let result;
      if(remote){
        try{result=await api({action:"list-tools"},toolRoute);}
        catch(e){if(e.status!==404)throw e;toolRoute=url;result=await api({action:"list-tools"},toolRoute);}
      }else result=await api(null,"/api/school/agent-tools","GET");
      allowed=new Set(result.tools.map(t=>t.name));
    }catch(e){if(e.status!==404)notice.textContent=errorText(e);}
  }
  function tool(name,args={}){
    return remote?api({action:"call-tool",tool:name,args},toolRoute):api({tool:name,args},"/api/school/agent-tools");
  }
  function field(parent,title,value="",multiline=false,max=120){
    const label=el("label",title),n=el(multiline?"textarea":"input");
    n.value=value;n.maxLength=max;label.append(n);parent.append(label);return n;
  }
  function section(title){const s=el("section");s.append(el("h2",title));return s;}
  function allowChange(){return !dirty || confirm("تغییرهای ذخیره‌نشده کنار گذاشته شوند؟");}
  async function load(){state=await api({action:"list"});if(state.role!=="student"||state.tracked)await discover();else allowed.clear();dirty=false;render();}
  function start(){
    root.replaceChildren();
    if(!remote || invite || member){
      const s=section("ورود به کارگاه");root.append(s);
      if(!remote){const a=el("a","ورود از پنل مدرسه");a.href="panel.html";s.append(a);}
      else s.append(el("p","پیوند کلاس در دسترس نیست یا اتصال برقرار نشد."),button("تلاش دوباره",load));
      return;
    }
    const grid=el("div");grid.className="studio-entry";
    function entry(title,description,label,max,caption,submit,primary){
      const card=section(title);card.append(el("p",description));
      const form=el("form"),input=field(form,label,"",false,max);
      input.required=true;
      if(!primary){input.type="password";input.autocomplete="off";input.spellcheck=false;}
      const action=el("button",caption);action.type="submit";
      if(primary)action.className="primary";
      form.append(action);
      form.onsubmit=e=>{e.preventDefault();void act(()=>submit(input.value.trim()));};
      card.append(form);grid.append(card);
    }
    entry("ساخت فضای تازه","اگر اولین بار است وارد کارگاه می‌شوی، یک کلاس بساز.","نام کلاس جدید",90,"ساخت فضای خصوصی معلم",async name=>{
      const v=await api({action:"create-workspace",name});remember(v.secret);await load();
      notice.textContent="کلاس آماده شد. کلید ورود را از «دسترسی کلاس» برای بازگشت نگه دار.";
    },true);
    entry("ورود با کلید قبلی","برای باز کردن کلاس‌ها و پیش‌نویس‌هایت، کلید خصوصی معلم را وارد کن.","کلید ورود معلم",128,"ورود به فضای قبلی",async key=>{
      remember(key);
      try{await load();}catch(error){remember("");throw error;}
    },false);
    root.append(grid);
  }
  function remember(v){secret=v;try{if(v)sessionStorage.setItem(keyName,v);else sessionStorage.removeItem(keyName);}catch{}}
  function access(){
    const s=section("دسترسی کلاس");
    const info=el("details");info.append(el("summary","نمایش کلید خصوصی ورود معلم"),el("p","این کلید اختیار ویرایش و انتشار دارد. برای دانش‌آموز فقط پیوند کلاس را بفرست."),el("code",secret));s.append(info);
    for(const c of state.classes){
      const a=el("a","پیوند دانش‌آموزان «"+c.name+"»");const u=new URL(location.href);u.hash="class="+c.id;a.href=u.href;s.append(el("p"));
      s.lastChild.append(a);
      const learner=field(s,"نام دانش‌آموز در "+c.name,"",false,90),links=el("div");
      s.append(button("ساخت پیوندهای خصوصی دانش‌آموز و والد",async()=>{
        const v=await api({action:"add-member",classId:c.id,name:learner.value});
        links.replaceChildren(el("p","هر پیوند را فقط برای صاحب آن بفرست و پیش از خروج نگه دار."));
        for(const [role,label] of [["student","ورود دانش‌آموز"],["parent","گزارش والد"]]){
          const u=new URL(location.href);u.hash="member="+v[role];const link=el("a",label+" · "+learner.value);link.href=u.href;links.append(el("p"));links.lastChild.append(link);
        }
      }),links);
    }
    const name=field(s,"نام کلاس دیگر","",false,90);
    s.append(button("افزودن کلاس",async()=>{await api({action:"add-class",name:name.value});await load();}),button("خروج از فضای معلم",()=>{remember("");state=null;start();}));
    return s;
  }
  const placements={practice:"تمرین",homework:"تکلیف",both:"هر دو"};
  function contents(parent,data,teacher){
    parent.append(el("h3",data.title),el("p",data.goal),el("p",data.body));
    const list=el("ol");
    for(const q of data.questions){const li=el("li",teacher?q.prompt:q);if(teacher)li.append(el("strong"," · "+placements[q.mode]),el("p","پاسخ مرجع · "+q.answer));list.append(li);}
    parent.append(list);
  }
  function menu(parent,label,entries){
    const wrap=el("label",label),select=el("select");
    for(const [value,text] of entries){const option=el("option",text);option.value=value;select.append(option);}
    wrap.append(select);parent.append(wrap);return select;
  }
  function lines(parent,values,empty){
    const list=el("ul");for(const value of values)list.append(el("li",value));
    parent.append(values.length?list:el("p",empty));
  }
  function journal(parent,title){
    const card=section(title);
    card.append(button("نمایش دفترچه",async()=>{
      const data=await tool("get_pedagogical_journal");
      output.replaceChildren();
      const kinds={praise:"تشویق", "family-tip":"توصیهٔ خانه","habit-goal":"هدف مطالعه و وقفه"};
      lines(output,data.notes.map(n=>[kinds[n.kind],n.message].filter(Boolean).join(" · ")),"هنوز یادداشتی ثبت نشده است.");
      if(state.role==="teacher"){
        output.append(el("h3","ارجاع‌های باز"));
        lines(output,(data.openEscalations||[]).map(e=>[e.category,e.learner,e.classId].join(" · ")),"ارجاع بازی وجود ندارد.");
      }
    }));
    const output=el("div");output.setAttribute("aria-live","polite");card.append(output);parent.append(card);
  }
  function studentTools(){
    if(allowed.has("plan_spaced_review")){
      const card=section("برنامهٔ مرور امروز"),out=el("div");
      out.setAttribute("aria-live","polite");
      card.append(button("دیدن برنامهٔ مرور",async()=>{
        const v=await tool("plan_spaced_review");out.replaceChildren();
        if(v.returningAfterAbsence)out.append(el("p","خوش برگشتی! با یک مرور کوتاه شروع کن."));
        out.append(el("p",v.summary));lines(out,v.queue.slice(0,3).map(q=>q.title+" · "+q.prompt),"فعلاً سؤالی برای مرور نیست.");
      }),out);root.append(card);
    }
    if(allowed.has("set_learning_habit_or_break")){
      const card=section("وقفه و عادت مطالعه"),out=el("p");
      const mood=menu(card,"الان چه حسی داری؟",[["tired","خسته‌ام"],["frustrated","کلافه‌ام"],["calm","آرامم"],["curious","کنجکاوم"]]);
      const habit=field(card,"هدف مطالعه (اختیاری)","",false,240);
      out.setAttribute("role","status");card.append(button("خسته‌ام / وقفهٔ کوتاه",async()=>{
        const v=await tool("set_learning_habit_or_break",{mood:mood.value,...(habit.value.trim()?{habit:habit.value.trim()}:{})});
        out.textContent=v.supportiveMessage+(v.gradePenalty===false?" این انتخاب هیچ اثری روی نمره ندارد.":"");
      }),out);root.append(card);
    }
    if(allowed.has("get_pedagogical_journal"))journal(root,"تشویق‌ها و هدف‌های مطالعه");
  }
  function teacherTools(){
    const card=section("ابزارهای آموزشی استاد رضایی");
    const classroom=menu(card,"کلاس",[["","انتخاب خودکار"],...state.classes.map(c=>[c.id,c.name])]);
    const out=el("div");out.setAttribute("aria-live","polite");
    const scope=()=>classroom.value?{classId:classroom.value}:{};
    const counts=el("div");
    function count(label,value){const n=field(counts,label,value,false,2);n.type="number";n.min="0";n.max="20";return n;}
    const exercises=count("تعداد تمرین","2"),homework=count("تعداد تکلیف","1");
    const packView=el("div");packView.setAttribute("aria-live","polite");
    function pack(data){
      packView.replaceChildren(el("h3","پیش‌نویس بسته · "+data.title),el("p","نسخهٔ درس "+data.release+" · "+data.packId));
      for(const [key,title] of [["practice","تمرین‌ها"],["homework","تکلیف‌ها"]]){
        packView.append(el("h4",title));lines(packView,data[key].map(q=>q.prompt),"سؤالی در این بخش نیست.");
      }
      if(data.status==="published"){packView.append(el("p","این بسته منتشر شده است."));return;}
      packView.append(button("انتشار برای کلاس",async()=>{
        const v=await tool("publish_lesson_pack",{packId:data.packId,approved:true,...(data.signature?{signature:data.signature}:{})});
        pack(v);notice.textContent="بسته برای کلاس منتشر شد.";
      },true));
    }
    async function resolvePack(run,args){
      packView.replaceChildren();
      try{pack(await run(args));}
      catch(e){
        const d=e.details?.details||e.details||{};
        if(!["ambiguous-context","ambiguous-class","ambiguous-lesson"].includes(e.message))throw e;
        const candidates=d.candidates||d.lessons||d.classes||[];
        if(!candidates.length)throw e;
        const chooseClass=d.missing==="classId"||e.message==="ambiguous-class"||candidates.every(c=>!c.release&&!c.lesson);
        const select=menu(packView,chooseClass?"کلاس مقصد":"درس منتشرشده",candidates.map((c,i)=>[i,c.name||c.title||String(c.classId||c.release)]));
        packView.append(button("ادامه با انتخاب",()=>{
          const c=candidates[Number(select.value)];
          return resolvePack(run,{...args,...(c.classId||chooseClass?{classId:c.classId||c.id}:{}),...(chooseClass?{}:c.release?{release:Number(c.release)}:{lesson:c.lesson||c.id})});
        }));
      }
    }
    if(allowed.has("prepare_lesson_pack")){
      card.append(counts,button("آماده‌سازی بسته",()=>resolvePack(args=>tool("prepare_lesson_pack",args),{...scope(),practiceCount:exercises.valueAsNumber,homeworkCount:homework.valueAsNumber})));
      const command=field(card,"فرمان به استاد رضایی","",true,480);
      card.append(button("ارسال فرمان",()=>resolvePack(async args=>{
        const target=remote?new URL("/api/tutor/conversation",url).href:"/api/tutor/conversation";
        const v=await api({text:command.value,history:[],studioContext:args},target);
        out.textContent=v.reply?.text||"";
        const r=v.toolResult;
        if(r?.ok && r.tool==="prepare_lesson_pack")return r.data;
        if(r && !r.ok)throw Object.assign(Error(r.error),{status:r.status,details:r});
        throw Object.assign(Error("unmatched-command"),{details:{message:"برای آماده‌سازی بسته، تعداد تمرین و تکلیف را در فرمان مشخص کن."}});
      },scope())),packView);
    }
    if(allowed.has("diagnose_class_misconceptions"))card.append(button("تحلیل بدفهمی کلاس",async()=>{
      const v=await tool("diagnose_class_misconceptions",scope());out.replaceChildren(el("p",v.remedialPlan),el("p","ارجاع‌های باز: "+v.openEscalationsCount),el("h3","سخت‌ترین سؤال‌ها"));
      lines(out,v.hardestQuestions.map(q=>q.prompt+" · نرخ دشواری "+Math.round(100*q.struggleRate)+"٪ · "+q.scaffoldCount+" درخواست سرنخ"),"هنوز داده‌ای ثبت نشده است.");
      out.append(el("h3","دانش‌آموزان نیازمند توجه"));lines(out,v.studentsNeedingAttention.map(x=>x.name+" · شناسه: "+x.learner+" · بیشترین تلاش: "+x.maxAttempts),"موردی ثبت نشده است.");
    }));
    card.append(out);
    if(allowed.has("record_pedagogical_praise")||allowed.has("share_family_guidance")){
      const note=section("ثبت بازخورد تربیتی");
      const learner=field(note,"شناسهٔ دانش‌آموز","",false,64);
      note.append(el("small","شناسه را از تحلیل کلاس یا فهرست پاسخ‌ها بردار. کلاس را در بالای صفحه انتخاب کن."));
      const target=()=>({classId:classroom.value||String(state.classes.length===1?state.classes[0].id:""),learner:learner.value.trim()});
      if(allowed.has("record_pedagogical_praise")){
        const trait=menu(note,"ویژگی",[["persistence","پشتکار"],["curiosity","کنجکاوی"],["accuracy","دقت"],["help-seeking","کمک‌خواهی"],["growth","رشد"]]);
        const message=field(note,"متن تشویق","",true,350),label=el("label","نمایش به والد"),visible=el("input");
        visible.type="checkbox";visible.checked=true;label.prepend(visible);
        note.append(label,button("ثبت تشویق",async()=>{await tool("record_pedagogical_praise",{...target(),trait:trait.value,message:message.value,visibleToParent:visible.checked});message.value="";notice.textContent="تشویق ثبت شد.";}));
      }
      if(allowed.has("share_family_guidance")){
        note.append(el("h3","توصیه برای خانه"),el("p","این توصیه برای والد نمایش داده می‌شود و دانش‌آموز آن را نمی‌بیند."));
        const topic=field(note,"موضوع","",false,120),activity=field(note,"فعالیت پیشنهادی","",true,350);
        note.append(button("ثبت توصیهٔ خانگی",async()=>{await tool("share_family_guidance",{...target(),topic:topic.value,activity:activity.value});topic.value="";activity.value="";notice.textContent="توصیه ثبت شد.";}));
      }
      card.append(note);
    }
    root.append(card);
    if(allowed.has("get_pedagogical_journal"))journal(root,"دفترچهٔ تربیتی کلاس");
  }
  function students(){
    root.replaceChildren(el("h2","درس‌های منتشرشده"));
    if(!state.lessons.length)root.append(el("p","هنوز درسی برای این کلاس منتشر نشده است."));
    if(state.tracked)studentTools();
    const entries=[...(state.packs||[]).map(pack=>({...pack,goal:pack.lessonTitle,questions:[...pack.practice,...pack.homework].map(q=>q.prompt),approvedAt:pack.approvedAt})),...state.lessons];
    for(const l of entries){const a=el("article");a.append(el("small",state.classes.find(c=>String(c.id)===l.classId)?.name));a.append(el("h3",l.title),el("p",l.goal),el("small",new Date(l.approvedAt).toLocaleString("fa-IR")));
      if(state.tracked)a.append(button("شروع یا ادامهٔ درس با استاد رضایی",async()=>{
        const lesson=await api({action:"teach",release:l.release,...(l.packId?{packId:l.packId}:{})});
        function show(){
          a.replaceChildren(el("h3",l.title),el("p",lesson.text));
          if(l.body){const source=el("details");source.append(el("summary","متن تأییدشدهٔ معلم"),el("p",l.body));a.append(source);}
          for(const mode of ["practice","homework"]){
            const tasks=lesson.tasks.filter(t=>t.mode===mode),done=lesson.answers.filter(t=>t.mode===mode);
            if(!tasks.length)continue;
            const heading=el("h4",(mode==="practice"?"تمرین":"تکلیف")+" · "+done.length+" از "+tasks.length+" پاسخ ثبت شده");a.append(heading);
            for(const t of tasks){
              const box=el("div");a.append(box);
              function draw(ans){
                box.replaceChildren();
                if(ans){
                  box.append(el("strong",t.prompt),el("p","پاسخ تو · "+ans.answer),el("p",resultText(ans)));
                  if(ans.revision || !["incorrect","partial"].includes(ans.verdict))return;
                  box.append(el("p","راهنمای استاد رضایی را بخوان و دوباره امتحان کن."));
                }
                if(allowed.has("scaffold_student_step")){
                  let rung=0;const hint=el("p");hint.setAttribute("role","status");
                  const guide=button("راهنمایی مرحله‌به‌مرحله",async()=>{
                    try{
                      const v=await tool("scaffold_student_step",{release:l.release,mode,idx:t.idx,rung:rung+1,...(l.packId?{packId:l.packId}:{})});
                      rung=v.rung;hint.textContent="پلهٔ "+rung+" از ۳ · "+v.hint;guide.disabled=rung>=3;
                    }catch(e){if(e.message==="already-closed"){guide.disabled=true;hint.textContent=errorText(e);}else throw e;}
                  });
                  box.append(guide,hint);
                }
                const input=field(box,ans?"پاسخ تازه":t.prompt,"",true,1200);
                box.append(button(ans?"ثبت تلاش دوباره":"ثبت پاسخ",async()=>{
                  const result=await api({action:"answer",release:l.release,...(l.packId?{packId:l.packId}:{}),idx:t.idx,mode,answer:input.value,...(ans?{afterAttempt:ans.attempt}:{})});
                  lesson.answers=result.answers;
                  draw(result.answers.find(row=>row.idx===t.idx && row.mode===mode));
                  heading.textContent=(mode==="practice"?"تمرین":"تکلیف")+" · "+result.answers.filter(row=>row.mode===mode).length+" از "+tasks.length+" پاسخ ثبت شده";
                }));
              }
              draw(done.find(row=>row.idx===t.idx));
            }
          }
        }
        show();
      },true));else {contents(a,l,false);a.append(el("p","برای ثبت پاسخ، پیوند خصوصی خودت را از معلم بگیر."));}
      root.append(a);}
  }
  const labels={correct:"درست",partial:"تا حدی درست",incorrect:"نیاز به تمرین",review:"در انتظار بررسی معلم"};
  function gradeText(row){return (row.revision?"نظر نهایی معلم · ":"")+labels[row.verdict]+(row.score==null?"":" · "+row.score.toLocaleString("fa-IR")+" از ۲۰");}
  function resultText(row){return gradeText(row)+" · "+row.feedback;}
  function reports(rows){
    const s=section("نتایج تمرین و تکلیف");
    if(!rows.length)s.append(el("p","هنوز پاسخی ثبت نشده است."));
    for(const row of rows){
      const a=el("article");if(state.role==="teacher")a.append(el("small","شناسهٔ دانش‌آموز: "+row.learner));a.append(el("h3",row.name+" · "+row.title),el("small",(row.mode==="practice"?"تمرین":"تکلیف")+" · "+new Date(row.answered_at).toLocaleString("fa-IR")),el("p",row.prompt),el("p","پاسخ دانش‌آموز · "+row.answer),el("strong",gradeText(row)),el("p",row.feedback));s.append(a);
      const firstScore={correct:20,partial:10,incorrect:0}[row.first_verdict];
      a.append(el("p","پاسخ اول · "+row.first_answer+" · "+labels[row.first_verdict]),el("p","تعداد تلاش‌ها · "+row.attempt.toLocaleString("fa-IR")));
      if(row.attempt>1 && firstScore!=null && row.score!=null){
        const delta=row.score-firstScore;
        a.append(el("p","تغییر نمره · از "+firstScore.toLocaleString("fa-IR")+" به "+row.score.toLocaleString("fa-IR")+" از ۲۰ · "+(delta===0?"بدون تغییر":Math.abs(delta).toLocaleString("fa-IR")+" نمره "+(delta>0?"پیشرفت":"کاهش"))));
      }
      if(state.role==="teacher"){
        const score=field(a,"نمره از ۲۰",row.score??"",false,2);score.type="number";score.min="0";score.max="20";score.step="1";
        const message=field(a,"بازخورد معلم",row.feedback,true,500);
        a.append(button("ثبت نظر معلم",async()=>{
          if(!score.value || !score.checkValidity()){notice.textContent="نمره‌ای صحیح بین صفر و بیست وارد کن.";return;}
          const n=score.valueAsNumber;
          await api({action:"review",release:row.release_id,learner:row.learner,mode:row.mode,idx:row.idx,feedback:message.value,score:n,revision:row.revision,attempt:row.attempt,verdict:n===20?"correct":n===0?"incorrect":"partial"});
          root.replaceChildren(reports(await api({action:"report"})),button("بازگشت",render));
        }));
      }
    }
    s.append(button("به‌روزرسانی نتایج",async()=>{s.replaceWith(reports(await api({action:"report"})));}));return s;
  }
  function render(){
    if(state.role==="parent"){
      const result=el("div");root.replaceChildren(result);result.append(reports(state.results||[]));
      if(allowed.has("get_progress_report"))root.prepend(button("دریافت گزارش پیشرفت فرزند",async()=>{
        const v=await tool("get_progress_report");result.replaceChildren(reports(v.results));
      }));
      if(allowed.has("get_pedagogical_journal"))journal(root,"توصیه‌های معلم برای خانه و تشویق‌ها");
      return;
    }
    if(state.role==="student"){students();return;}
    root.replaceChildren();
    const nav=el("nav");
    for(const [k,title] of [["lesson","درس‌ها"],["question","بانک سؤال"],...(remote?[["access","دسترسی کلاس"]]:[])]){
      const b=button(title,()=>{if(allowChange()){tab=k;selected=null;dirty=false;render();}});b.setAttribute("aria-pressed",String(tab===k));nav.append(b);
    }
    nav.append(button("نتایج دانش‌آموزان",async()=>{if(allowChange()){const rows=await api({action:"report"});dirty=false;root.replaceChildren(reports(rows),button("بازگشت به ادیتور",render));}}));root.append(nav);
    if(allowed.size)nav.append(button("ابزارهای آموزشی",()=>{if(allowChange()){tab="tools";selected=null;dirty=false;render();}}));
    if(tab==="tools"){teacherTools();return;}
    if(tab==="access"){root.append(access());return;}
    const isLesson=tab==="lesson",library=section(isLesson?"درس‌های من":"سؤال‌های من"),row=el("div");row.className="actions";
    row.append(button(isLesson?"درس جدید":"سؤال جدید",()=>{if(allowChange()){selected=null;dirty=false;render();}}));
    for(const item of state.items.filter(i=>i.kind===tab)){
      const b=button(item.title||item.prompt,()=>{if(allowChange()){selected=item.id;dirty=false;render();}});b.setAttribute("aria-pressed",String(item.id===selected));row.append(b);
    }
    library.append(row);root.append(library);
    const item=state.items.find(i=>i.id===selected),s=section(item?"ویرایش پیش‌نویس":isLesson?"ساخت درس":"افزودن سؤال");
    const names=isLesson?[["title","عنوان درس",120],["goal","هدف یادگیری",350],["body","متن درس و مثال",3000]]:[["prompt","صورت سؤال",550],["answer","پاسخ مرجع معلم",550]];
    const fields={},refs=[];
    for(const [k,label,max] of names)fields[k]=field(s,label,item?.[k]||"",k!=="title",max);
    if(isLesson){
      const bank=el("fieldset");bank.append(el("legend","انتخاب سؤال از بانک"));
      const questions=state.items.filter(i=>i.kind==="question");
      if(item)questions.sort((a,b)=>(item.questions.includes(a.id)?item.questions.indexOf(a.id):Infinity)-(item.questions.includes(b.id)?item.questions.indexOf(b.id):Infinity));

      for(const q of questions){
        const l=el("label"),c=el("input"),select=el("select");
        const index=item?.questions.indexOf(q.id)??-1;
        c.type="checkbox";c.checked=index>=0;l.append(c,document.createTextNode(q.prompt));
        const placement=el("label","جایگاه سؤال");placement.append(select);select.setAttribute("aria-label","جایگاه "+q.prompt);
        for(const [value,title] of Object.entries(placements)){const option=el("option",title);option.value=value;select.append(option);}
        select.value=index<0?"practice":item.modes?.[index]??(item.questions.length===1?"both":index<Math.ceil(item.questions.length/2)?"practice":"homework");
        placement.hidden=!c.checked;c.addEventListener("change",()=>{placement.hidden=!c.checked;});
        refs.push({id:q.id,prompt:q.prompt,reference:q.answer,c,select,apply(proposal){
          if(!this.forked){this.id=crypto.randomUUID();this.forked=true;}
          this.prompt=proposal.prompt;this.reference=proposal.answer;l.lastChild.textContent=this.prompt;
          select.setAttribute("aria-label","جایگاه "+this.prompt);
        }});bank.append(l,placement);
      }
      s.append(bank);
      const panel=el("details");panel.append(el("summary","تنظیم جایگاه سؤال‌ها با استاد رضایی"));
      const order=el("ol");panel.append(order);
      const chosen=()=>refs.filter(ref=>ref.c.checked);
      function showOrder(){order.replaceChildren(...chosen().map(ref=>el("li",ref.prompt)));}
      showOrder();bank.addEventListener("change",showOrder);
      const command=field(panel,"فرمان جایگاه سؤال‌ها","",true,600);
      command.placeholder="سؤال اول تمرین باشه، دومی تکلیف، سومی هر دو";
      panel.append(button("اعمال فرمان استاد رضایی در پیش‌نویس",async()=>{
        const selected=chosen();
        if(!selected.length){notice.textContent="ابتدا سؤال‌های این درس را انتخاب کن.";return;}
        const v=await api({action:"place-questions",instruction:command.value,questions:selected.map(ref=>ref.prompt)});
        for(const {position,mode} of v.edits)selected[position-1].select.value=mode;
        dirty=true;preview.replaceChildren();notice.textContent="جایگاه سؤال‌ها در فرم تنظیم شد. پیش‌نویس را ذخیره کن و پیش‌نمایش کلاس را ببین.";
      }));s.append(panel);
      const creator=el("details");creator.append(el("summary","ساخت سؤال برای همین درس با استاد رضایی"));
      const request=field(creator,"فرمان ساخت سؤال","",true,600);
      request.placeholder="دو تا سؤال تمرینی و یه سؤال تکلیف برای همین درس بساز";
      creator.append(button("ساخت سؤال‌ها و پاسخ مرجع",async()=>{
        const selected=chosen(),lesson={...data(),questions:selected.map(ref=>ref.id),modes:selected.map(ref=>ref.select.value)};
        const result=await api({action:"generate-questions",instruction:request.value,lesson});
        for(const q of result.questions){
          const box=el("fieldset"),c=el("input"),label=el("label","افزودن به این درس"),select=el("select");
          box.append(el("legend","سؤال پیشنهادی استاد رضایی"));c.type="checkbox";c.checked=true;label.prepend(c);box.append(label);
          const prompt=field(box,"صورت سؤال پیشنهادی",q.prompt,true,550),answer=field(box,"پاسخ مرجع پیشنهادی",q.answer,true,550);
          for(const [value,title] of Object.entries(placements)){const o=el("option",title);o.value=value;select.append(o);}
          select.setAttribute("aria-label","جایگاه سؤال پیشنهادی");select.value=q.mode;box.append(select);bank.append(box);
          refs.push({id:crypto.randomUUID(),get prompt(){return prompt.value;},get reference(){return answer.value;},apply(proposal){prompt.value=proposal.prompt;answer.value=proposal.answer;},answer,c,select});
        }
        showOrder();dirty=true;preview.replaceChildren();notice.textContent="سؤال‌ها و پاسخ‌های مرجع در فرم آمادهٔ ویرایش‌اند. پس از بازبینی، پیش‌نویس را ذخیره کن.";
      }));s.append(creator);
      const revision=el("details");revision.append(el("summary","بازنویسی یک سؤال با استاد رضایی"));
      const sequence=el("ol"),comparison=el("div");revision.append(sequence);
      function revisionOrder(){sequence.replaceChildren(...chosen().map(ref=>el("li",ref.prompt)));comparison.replaceChildren();}
      revision.addEventListener("toggle",()=>{if(revision.open)revisionOrder();});
      bank.addEventListener("input",revisionOrder);
      const change=field(revision,"فرمان بازنویسی سؤال","",true,600);
      change.placeholder="سؤال دوم رو ساده‌تر کن";
      change.addEventListener("input",()=>comparison.replaceChildren());
      revision.append(button("دیدن پیشنهاد بازنویسی",async()=>{
        comparison.replaceChildren();revisionOrder();
        const words="اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم یازدهم دوازدهم سیزدهم چهاردهم پانزدهم شانزدهم هفدهم هجدهم نوزدهم بیستم".split(" ");
        const text=change.value.replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16));
        const matches=[...text.matchAll(/(?:سؤال|سوال|پرسش)\s+(?:شمارهٔ?\s+)?(\S+)/g)];
        const word=matches[0]?.[1].replace(/[،,.؟]/g,"").replace(/ی$/,"");
        const pos=/^\d+$/.test(word)?Number(word):words.indexOf(word)+1;
        const target=chosen()[pos-1];
        if(matches.length!==1 || !target || /(?:اول|دوم|سوم|\d+)\s*و\s*(?:اول|دوم|سوم|چهارم|\d+)/.test(text)){notice.textContent="شمارهٔ یک سؤال از فهرست را مشخص کن.";return;}
        const old={prompt:target.prompt,answer:target.reference};
        const {proposal}=await api({action:"revise-question",instruction:text,question:old,lesson:data()});
        for(const [label,q] of [["نسخهٔ قبلی",old],["پیشنهاد استاد رضایی",proposal]]){
          const group=el("fieldset");group.append(el("legend",label),el("p",q.prompt),el("p","پاسخ مرجع · "+q.answer));comparison.append(group);
        }
        comparison.append(button("تأیید بازنویسی همین سؤال",()=>{
          if(chosen()[pos-1]!==target || target.prompt!==old.prompt || target.reference!==old.answer){revisionOrder();return;}
          target.apply(proposal);dirty=true;preview.replaceChildren();showOrder();revisionOrder();
          notice.textContent="بازنویسی همین سؤال در پیش‌نویس اعمال شد.";
        }),button("کنار گذاشتن پیشنهاد",()=>comparison.replaceChildren()));
      }),comparison);s.append(revision);
    }
    const data=()=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]));
    const helper=el("details");helper.append(el("summary","نوشتن یا ویرایش با استاد رضایی"));
    const instruction=field(helper,"موضوع، پایه یا تغییر موردنظر","",false,600);
    helper.append(button("پیشنهاد استاد رضایی",async()=>{
      const v=await api({action:"assist",kind:tab,instruction:instruction.value,current:data()});
      for(const [k,n] of Object.entries(fields))n.value=v.proposal[k];dirty=true;preview.replaceChildren();
      notice.textContent="پیشنهاد استاد رضایی در فرم قرار گرفت. آن را مرور و ذخیره کن.";
    }));s.append(helper);
    const docId=item?.id || crypto.randomUUID();
    s.append(button("ذخیرهٔ پیش‌نویس",async()=>{
      const content=data();if(isLesson){
        const chosen=refs.filter(ref=>ref.c.checked);
        content.questions=chosen.map(ref=>ref.id);content.modes=chosen.map(ref=>ref.select.value);
      }
      await api({action:"save",kind:tab,id:docId,rev:item?.rev||0,content,additions:refs.filter(r=>r.c.checked && (r.answer || r.forked)).map(r=>({id:r.id,prompt:r.prompt,answer:r.reference}))});
      selected=docId;await load();notice.textContent="پیش‌نویس ذخیره شد.";
    },true),button("بارگیری آخرین نسخه",async()=>{if(allowChange())await load();}));
    const preview=el("div");
    s.addEventListener("input",e=>{if(e.target!==instruction){dirty=true;preview.replaceChildren();}});
    root.append(s);
    if(!isLesson || !item)return;
    const publish=section("انتشار برای کلاس"),choice=el("select"),label=el("label","کلاس مقصد");
    for(const c of state.classes){const o=el("option",c.name);o.value=c.id;choice.append(o);}
    choice.onchange=()=>preview.replaceChildren();label.append(choice);publish.append(label);
    if(!state.classes.length)publish.append(el("p","برای انتشار ابتدا کلاس معلم را در پنل مدرسه تعریف کنید."));
    else publish.append(button("پیش‌نمایش نسخهٔ کلاس",async()=>{
      if(dirty){notice.textContent="ابتدا تغییرهای فرم را ذخیره کن.";return;}
      const classId=choice.value,v=await api({action:"preview",id:item.id,classId});
      preview.replaceChildren(el("h3","بازبینی برای «"+choice.selectedOptions[0].textContent+"»"));contents(preview,v.snapshot,true);
      preview.append(button("تأیید معلم و انتشار برای همین کلاس",async()=>{
        await api({action:"publish",approved:true,id:item.id,classId,signature:v.signature});
        await load();notice.textContent="نسخهٔ تأییدشده برای کلاس منتشر شد.";
      },true));
    }));
    for(const r of state.published.filter(r=>r.lesson===item.id))publish.append(el("p","آخرین انتشار · "+(state.classes.find(c=>String(c.id)===r.class_id)?.name||"")+" · "+new Date(r.time).toLocaleString("fa-IR")));
    publish.append(preview);root.append(publish);
  }
  addEventListener("hashchange",()=>location.reload());
  addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue="";}});
  if(remote && !secret && !invite) start();
  else load().catch(e=>{start();notice.textContent=errors[e.message]||"بارگیری کارگاه انجام نشد.";});
})();
