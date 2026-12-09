"use strict";
(() => {
  const root=document.querySelector("#studio"), notice=document.querySelector("#notice");
  const remote=location.hostname==="behjat-vr.github.io";
  const url=remote?"https://slvr-zheli-lab.mh-rezaiy-vr.workers.dev/api/studio":"/api/school/studio";
  const agentToolsUrl="/api/school/agent-tools";
  const keyName="slvr.lesson-studio.teacher.v1";
  const draftPrefix="slvr.lesson-studio.draft.v2:";
  const invite=new URLSearchParams(location.hash.slice(1)).get("class");
  let secret="",state,tab="lesson",selected=null,dirty=false,busy=false;
  let filters={search:"",tag:"",difficulty:"",includeArchived:false};
  let reportFilters={classId:"",mode:"",onlyNeedsReview:false};
  try {if (!invite) secret=new URLSearchParams(location.hash.slice(1)).get("member")||sessionStorage.getItem(keyName)||"";} catch {}
  const errors={
    "question-count":"تعداد تمرین و تکلیف را مشخص کن. هر درس حداکثر ۲۰ سؤال دارد.",
    "placement-unclear":"شمارهٔ سؤال و جایگاه آن را روشن بنویس. سؤال‌ها در فهرست بالا شماره‌گذاری شده‌اند.",
    session:"برای ادامه وارد حساب مدرسه شو یا کلید ورود معلم را بررسی کن.",
    forbidden:"اجازهٔ این عملیات را نداری.",
    changed:"این نسخه تغییر کرده است. آخرین نسخه را بارگیری کن و دوباره مرور کن.",
    invalid:"مقدارها، طول نوشته‌ها و انتخاب سؤال‌ها را بررسی کن.",
    "questions-needed":"دست‌کم یک سؤال از بانک انتخاب و درس را ذخیره کن.",
    "generation-failed":"استاد رضایی فعلاً پیش‌نویس نداد. نوشته‌هایت حفظ شده‌اند.",
    "personal-info":"لطفاً شماره تلفن، ایمیل یا نشانی شخصی در پیام ننویس.",
    "already-closed":"این سؤال با نظر نهایی معلم بسته شده است.",
    rate:"لطفاً کمی بعد دوباره تلاش کن."
  };
  const placements={practice:"تمرین",homework:"تکلیف",both:"هر دو"};
  const qTypes={"short-answer":"پاسخ کوتاه",mcq:"چندگزینه‌ای","fill-blank":"جای‌خالی"};
  const qDiffs={"":"پیش‌فرض","1":"۱ · آسان","2":"۲ · متوسط","3":"۳ · چالشی"};
  const traits={persistence:"پشتکار",curiosity:"کنجکاوی",accuracy:"دقت","help-seeking":"کمک‌خواهی به‌موقع",growth:"پیشرفت"};
  const labels={correct:"درست",partial:"تا حدی درست",incorrect:"نیاز به تمرین",review:"در انتظار بررسی معلم"};

  function el(tag,text){const n=document.createElement(tag);if(text)n.textContent=text;return n;}
  function button(text,run,primary=false){
    const b=el("button",text);b.type="button";if(primary)b.className="primary";
    b.onclick=()=>void act(run,b);return b;
  }
  function showError(e){
    const detail=e?.details?.message;
    notice.textContent=detail || errors[e?.message] || "عملیات کامل نشد. اتصال را بررسی کن و دوباره تلاش کن.";
  }
  async function act(run,trigger){
    if(busy)return;
    busy=true;
    if(trigger)trigger.disabled=true;
    notice.textContent="در حال انجام…";
    try{await run();if(notice.textContent==="در حال انجام…")notice.textContent="";}
    catch(e){showError(e);}
    finally{if(trigger)trigger.disabled=false;busy=false;}
  }
  async function api(data){
    const headers={"Content-Type":"application/json"};
    if(remote && secret && !invite)headers.Authorization="Bearer "+secret;
    const r=await fetch(url,{method:"POST",headers,credentials:remote?"omit":"same-origin",redirect:"error",cache:"no-store",
      body:JSON.stringify({...data,...(invite?{invite}:{})})});
    const v=await r.json();
    if(!r.ok)throw Object.assign(Error(v.error||"failed"),{status:r.status,details:v.details||null});
    return v;
  }
  async function callTool(tool,args={}){
    if(remote)return api({action:"call-tool",tool,args});
    const r=await fetch(agentToolsUrl,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",redirect:"error",cache:"no-store",
      body:JSON.stringify({tool,args})});
    const v=await r.json();
    if(!r.ok)throw Object.assign(Error(v.error||"failed"),{status:r.status,details:v.details||null});
    return v;
  }
  function field(parent,title,value="",multiline=false,max=120){
    const label=el("label"),head=el("span",title),counter=el("small");
    counter.className="char-count";
    const n=el(multiline?"textarea":"input");
    n.value=value;if(max)n.maxLength=max;
    const updateCount=()=>{if(max)counter.textContent=n.value.length.toLocaleString("fa-IR")+" / "+max.toLocaleString("fa-IR");};
    updateCount();n.addEventListener("input",updateCount);
    const top=el("div");top.className="field-head";top.append(head,counter);
    label.append(top,n);parent.append(label);return n;
  }
  function section(title){const s=el("section");s.append(el("h2",title));return s;}
  function allowChange(){return !dirty || confirm("تغییرهای ذخیره‌نشده کنار گذاشته شوند؟");}
  function saveLocalDraft(docKey,payload){try{sessionStorage.setItem(draftPrefix+docKey,JSON.stringify(payload));}catch{}}
  function loadLocalDraft(docKey){try{const raw=sessionStorage.getItem(draftPrefix+docKey);return raw?JSON.parse(raw):null;}catch{return null;}}
  function clearLocalDraft(docKey){try{sessionStorage.removeItem(draftPrefix+docKey);}catch{}}

  async function load(){
    const payload={action:"list"};
    if(state?.role==="teacher" || (!state && secret) || !remote){
      if(filters.includeArchived)payload.includeArchived=true;
      if(filters.search.trim())payload.search=filters.search.trim();
      if(filters.tag.trim())payload.tag=filters.tag.trim();
      if(filters.difficulty)payload.difficulty=Number(filters.difficulty);
    }
    state=await api(payload);
    dirty=false;
    render();
  }
  function start(){
    root.replaceChildren();
    const s=section("ورود به کارگاه");root.append(s);
    if(!remote){const a=el("a","ورود از پنل مدرسه");a.href="panel.html";s.append(a);return;}
    if(invite){s.append(el("p","دعوت کلاس در دسترس نیست یا اتصال برقرار نشد."),button("تلاش دوباره",load));return;}
    const name=field(s,"نام کلاس جدید","",false,90);
    s.append(button("ساخت فضای خصوصی معلم",async()=>{
      const v=await api({action:"create-workspace",name:name.value});remember(v.secret);await load();
      notice.textContent="کلاس آماده شد. کلید ورود را از «دسترسی کلاس» برای بازگشت نگه دار.";
    },true));
    const input=field(s,"کلید ورود به فضای قبلی","",false,200);input.type="password";
    s.append(button("ورود معلم",async()=>{remember(input.value.trim());await load();}));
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
  function contents(parent,data,teacher){
    parent.append(el("h3",data.title),el("p",data.goal),el("p",data.body));
    const list=el("ol");
    for(const q of data.questions){
      const li=el("li",teacher?q.prompt:q);
      if(teacher){
        li.append(el("strong"," · "+placements[q.mode]));
        if(q.type && q.type!=="short-answer")li.append(el("small"," ("+qTypes[q.type]+")"));
        if(q.points)li.append(el("small"," · "+q.points.toLocaleString("fa-IR")+" نمره"));
        li.append(el("p","پاسخ مرجع · "+q.answer));
      }
      list.append(li);
    }
    parent.append(list);
  }
  function gradeText(row){return (row.revision?"نظر نهایی معلم · ":"")+labels[row.verdict]+(row.score==null?"":" · "+row.score.toLocaleString("fa-IR")+" از ۲۰");}
  function resultText(row){return gradeText(row)+" · "+row.feedback;}

  function students(){
    root.replaceChildren(el("h2","درس‌های منتشرشده"));
    if(state.tracked){
      const bar=section("همراهی هوشمند استاد رضایی");
      const actions=el("div");actions.className="actions";
      const output=el("div");
      actions.append(
        button("برنامهٔ مرور امروز",async()=>{
          const rev=await callTool("plan_spaced_review",{});
          output.replaceChildren(el("p",rev.summary));
          if(rev.queue?.length){
            const ul=el("ul");
            for(const item of rev.queue)ul.append(el("li",item.title+" · "+item.prompt+" ("+item.reason+")"));
            output.append(ul);
          }
        }),
        button("خسته‌ام / وقفهٔ کوتاه",async()=>{
          const res=await callTool("set_learning_habit_or_break",{mood:"tired"});
          output.replaceChildren(el("p",res.supportiveMessage),el("small","این وقفه هیچ اثری روی نمرهٔ تو ندارد."));
        }),
        button("تشویق‌ها و هدف‌های من",async()=>{
          const j=await callTool("get_pedagogical_journal",{});
          output.replaceChildren();
          if(!j.notes?.length){output.append(el("p","هنوز یادداشت تشویقی یا هدفی ثبت نشده است."));return;}
          const ul=el("ul");
          for(const n of j.notes)ul.append(el("li",(n.kind==="praise"?"🌟 ":"🎯 ")+n.message));
          output.append(ul);
        })
      );
      bar.append(actions,output);
      root.append(bar);
    }
    if(!state.lessons.length)root.append(el("p","هنوز درسی برای این کلاس منتشر نشده است."));
    for(const l of state.lessons){
      const a=el("article");
      a.append(el("small",state.classes.find(c=>String(c.id)===l.classId)?.name));
      a.append(el("h3",l.title),el("p",l.goal),el("small",new Date(l.approvedAt).toLocaleString("fa-IR")));
      if(state.tracked)a.append(button("شروع یا ادامهٔ درس با استاد رضایی",async()=>{
        const lesson=await api({action:"teach",release:l.release});
        function show(){
          a.replaceChildren(el("h3",l.title),el("p",lesson.text));
          const source=el("details");source.append(el("summary","متن تأییدشدهٔ معلم"),el("p",l.body));a.append(source);
          for(const mode of ["practice","homework"]){
            const tasks=lesson.tasks.filter(t=>t.mode===mode),done=lesson.answers.filter(t=>t.mode===mode);
            if(!tasks.length)continue;
            const heading=el("h4",(mode==="practice"?"تمرین":"تکلیف")+" · "+done.length+" از "+tasks.length+" پاسخ ثبت شده");a.append(heading);
            for(const t of tasks){
              const box=el("div");box.className="task-box";a.append(box);
              let rung=0;
              function draw(ans){
                box.replaceChildren();
                if(ans){
                  box.append(el("strong",t.prompt),el("p","پاسخ تو · "+ans.answer),el("p",resultText(ans)));
                  if(ans.revision || !["incorrect","partial"].includes(ans.verdict))return;
                  box.append(el("p","راهنمای استاد رضایی را بخوان و دوباره امتحان کن."));
                }
                const hintArea=el("div");
                const input=field(box,ans?"پاسخ تازه":t.prompt,"",true,1200);
                const row=el("div");row.className="actions";
                const scaffoldBtn=button("راهنمایی مرحله‌به‌مرحله",async()=>{
                  const nextRung=Math.min(3,rung+1);
                  const sc=await callTool("scaffold_student_step",{release:l.release,mode,idx:t.idx,rung:nextRung});
                  rung=sc.rung;
                  hintArea.replaceChildren(el("p","پلهٔ "+sc.rung.toLocaleString("fa-IR")+" از ۳ · "+sc.hint));
                  if(sc.rung>=3)scaffoldBtn.textContent="پلهٔ ۳ از ۳ (آخرین راهنما)";
                });
                row.append(
                  button(ans?"ثبت تلاش دوباره":"ثبت پاسخ",async()=>{
                    const result=await api({action:"answer",release:l.release,idx:t.idx,mode,answer:input.value,...(ans?{afterAttempt:ans.attempt}:{})});
                    lesson.answers=result.answers;
                    draw(result.answers.find(row=>row.idx===t.idx && row.mode===mode));
                    heading.textContent=(mode==="practice"?"تمرین":"تکلیف")+" · "+result.answers.filter(row=>row.mode===mode).length+" از "+tasks.length+" پاسخ ثبت شده";
                  },true),
                  scaffoldBtn
                );
                box.append(row,hintArea);
              }
              draw(done.find(row=>row.idx===t.idx));
            }
          }
        }
        show();
      },true));
      else {contents(a,l,false);a.append(el("p","برای ثبت پاسخ، پیوند خصوصی خودت را از معلم بگیر."));}
      root.append(a);
    }
  }

  function reports(rows){
    const s=section("نتایج تمرین و تکلیف");
    if(state.role==="teacher"){
      const bar=el("div");bar.className="filter-bar";
      const cls=el("select");cls.append(new Option("همهٔ کلاس‌ها",""));
      for(const c of state.classes)cls.append(new Option(c.name,String(c.id)));
      cls.value=reportFilters.classId;
      const md=el("select");md.append(new Option("تمرین و تکلیف",""),new Option("فقط تمرین","practice"),new Option("فقط تکلیف","homework"));
      md.value=reportFilters.mode;
      const revOnly=el("input");revOnly.type="checkbox";revOnly.checked=reportFilters.onlyNeedsReview;
      const revLbl=el("label","فقط در انتظار بررسی معلم");revLbl.className="inline-check";revLbl.prepend(revOnly);
      bar.append(cls,md,revLbl,button("اعمال فیلتر",async()=>{
        reportFilters={classId:cls.value,mode:md.value,onlyNeedsReview:revOnly.checked};
        const fresh=await api({action:"report",...(cls.value?{classId:cls.value}:{}),...(md.value?{mode:md.value}:{}),...(revOnly.checked?{onlyNeedsReview:true}:{})});
        s.replaceWith(reports(fresh));
      },true));
      s.append(bar);
    }
    if(!rows.length)s.append(el("p","پاسخی مطابق فیلتر فعلی ثبت نشده است."));
    for(const row of rows){
      const a=el("article");
      a.append(el("h3",row.name+" · "+row.title),el("small",(row.mode==="practice"?"تمرین":"تکلیف")+" · "+new Date(row.answered_at).toLocaleString("fa-IR")),el("p",row.prompt),el("p","پاسخ دانش‌آموز · "+row.answer),el("strong",gradeText(row)),el("p",row.feedback));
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
          const fresh=await api({action:"report",...(reportFilters.classId?{classId:reportFilters.classId}:{}),...(reportFilters.mode?{mode:reportFilters.mode}:{}),...(reportFilters.onlyNeedsReview?{onlyNeedsReview:true}:{})});
          root.replaceChildren(reports(fresh),button("بازگشت به ادیتور",render));
        },true));
        const ped=el("details");ped.append(el("summary","تشویق تربیتی یا توصیهٔ خانگی برای "+row.name));
        const trSel=el("select");
        for(const [k,v] of Object.entries(traits))trSel.append(new Option(v,k));
        const pMsg=field(ped,"پیام تشویق (قابل‌مشاهده برای دانش‌آموز و والد)","",true,350);
        const pCls=reportFilters.classId || (state.classes[0]?String(state.classes[0].id):"");
        ped.append(trSel,button("ثبت تشویق تربیتی",async()=>{
          await callTool("record_pedagogical_praise",{classId:pCls,learner:row.learner,trait:trSel.value,message:pMsg.value,visibleToParent:true});
          pMsg.value="";notice.textContent="تشویق تربیتی ثبت شد.";
        }));
        const fTopic=field(ped,"موضوع توصیهٔ خانگی (فقط برای والد)","",false,120);
        const fAct=field(ped,"فعالیت ۵ دقیقه‌ای پیشنهادی در خانه","",true,350);
        ped.append(button("ارسال توصیهٔ خانگی به والد",async()=>{
          await callTool("share_family_guidance",{classId:pCls,learner:row.learner,topic:fTopic.value,activity:fAct.value});
          fTopic.value="";fAct.value="";notice.textContent="توصیهٔ خانگی فقط برای والد ثبت شد.";
        }));
        a.append(ped);
      }
      s.append(a);
    }
    s.append(button("به‌روزرسانی نتایج",async()=>{
      const fresh=await api({action:"report",...(reportFilters.classId?{classId:reportFilters.classId}:{}),...(reportFilters.mode?{mode:reportFilters.mode}:{}),...(reportFilters.onlyNeedsReview?{onlyNeedsReview:true}:{})});
      s.replaceWith(reports(fresh));
    }));
    return s;
  }

  function renderParent(){
    root.replaceChildren(reports(state.results));
    const jSec=section("توصیه‌های معلم برای خانه و تشویق‌ها");
    const box=el("div", "در حال بارگیری…");
    jSec.append(box);
    root.append(jSec);
    callTool("get_pedagogical_journal",{}).then(j=>{
      box.replaceChildren();
      if(!j.notes?.length){box.append(el("p","هنوز توصیهٔ خانگی یا تشویقی برای فرزند شما ثبت نشده است."));return;}
      for(const n of j.notes){
        const a=el("article");
        a.append(el("strong",n.kind==="family-tip"?"🏠 توصیهٔ خانگی · "+n.trait:n.kind==="praise"?"🌟 تشویق معلم":"🎯 هدف مطالعه"),el("p",n.message));
        box.append(a);
      }
    }).catch(()=>{box.textContent="دفترچهٔ تربیتی در دسترس نیست.";});
  }

  function renderPacksAndPulse(){
    const wrap=el("div");
    const packSec=section("ساخت بستهٔ تمرین و تکلیف از نسخهٔ منتشرشده");
    const cls=el("select");
    for(const c of state.classes)cls.append(new Option(c.name,String(c.id)));
    const clsLbl=el("label","کلاس مقصد");clsLbl.append(cls);
    const instr=field(packSec,"درخواست به زبان ساده","برای همین درس، از سؤال‌های تأییدشده‌اش دو تمرین و یک تکلیف آماده کن.",true,400);
    const packOut=el("div");
    packSec.append(clsLbl,button("آماده‌سازی پیش‌نویس بسته",async()=>{
      const draft=await callTool("prepare_lesson_pack",{classId:cls.value,instruction:instr.value});
      packOut.replaceChildren(
        el("h3",draft.title+" (نسخهٔ #"+draft.release+")"),
        el("p","تمرین: "+draft.counts.practice+" · تکلیف: "+draft.counts.homework+(draft.deduplicated?" · (نسخهٔ تکراری از پیش آماده بود)":""))
      );
      if(draft.status!=="published"){
        packOut.append(button("تأیید معلم و انتشار بسته برای کلاس",async()=>{
          await callTool("publish_lesson_pack",{packId:draft.packId,signature:draft.signature,approved:true});
          notice.textContent="بسته با تأیید معلم برای کلاس منتشر شد.";
          await load();
        },true));
      } else {
        packOut.append(el("p","این بسته قبلاً برای کلاس منتشر شده است."));
      }
    },true),packOut);
    wrap.append(packSec);

    const pulseSec=section("نبض کلاس، بدفهمی‌ها و ارجاع‌های باز");
    const pulseOut=el("div");
    pulseSec.append(button("تحلیل بدفهمی‌های کلاس",async()=>{
      const diag=await callTool("diagnose_class_misconceptions",{classId:cls.value});
      pulseOut.replaceChildren(
        el("p",diag.remedialPlan),
        el("small","تعداد پاسخ‌ها: "+diag.totalSubmissions+" · ارجاع‌های باز: "+diag.openEscalationsCount)
      );
      if(diag.hardestQuestions?.length){
        const ul=el("ul");
        for(const q of diag.hardestQuestions){
          ul.append(el("li",q.title+" · سؤال #"+(q.idx+1)+" — نرخ چالش "+Math.round(q.struggleRate*100)+"٪ · داربست: "+q.scaffoldCount));
        }
        pulseOut.append(ul);
      }
    }),pulseOut);
    wrap.append(pulseSec);
    return wrap;
  }

  function render(){
    if(state.role==="parent"){renderParent();return;}
    if(state.role==="student"){students();return;}
    root.replaceChildren();
    const nav=el("nav");
    for(const [k,title] of [["lesson","درس‌ها"],["question","بانک سؤال"],["pulse","بسته‌ها و نبض کلاس"],...(remote?[["access","دسترسی کلاس"]]:[])]){
      const b=button(title,()=>{if(allowChange()){tab=k;selected=null;dirty=false;render();}});b.setAttribute("aria-pressed",String(tab===k));nav.append(b);
    }
    nav.append(button("نتایج دانش‌آموزان",async()=>{if(allowChange()){const rows=await api({action:"report"});dirty=false;root.replaceChildren(reports(rows),button("بازگشت به ادیتور",render));}}));
    root.append(nav);
    if(tab==="access"){root.append(access());return;}
    if(tab==="pulse"){root.append(renderPacksAndPulse());return;}

    const isLesson=tab==="lesson",library=section(isLesson?"درس‌های من":"سؤال‌های من");
    const filterBar=el("div");filterBar.className="filter-bar";
    const searchIn=el("input");searchIn.placeholder="جست‌وجو در عنوان، سؤال یا برچسب…";searchIn.value=filters.search;
    const tagIn=el("input");tagIn.placeholder="فیلتر برچسب";tagIn.value=filters.tag;
    const diffSel=el("select");
    for(const [v,lbl] of Object.entries(qDiffs))diffSel.append(new Option(lbl,v));
    diffSel.value=filters.difficulty;diffSel.hidden=isLesson;
    const archChk=el("input");archChk.type="checkbox";archChk.checked=filters.includeArchived;
    const archLbl=el("label","نمایش بایگانی‌ها");archLbl.className="inline-check";archLbl.prepend(archChk);
    filterBar.append(searchIn,tagIn,diffSel,archLbl,button("جست‌وجو",async()=>{
      filters={search:searchIn.value,tag:tagIn.value,difficulty:diffSel.value,includeArchived:archChk.checked};
      await load();
    }));
    library.append(filterBar);

    const row=el("div");row.className="actions";
    row.append(button(isLesson?"درس جدید":"سؤال جدید",()=>{if(allowChange()){selected=null;dirty=false;render();}}));
    for(const item of state.items.filter(i=>i.kind===tab)){
      const label=(item.archivedAt?"[بایگانی] ":"")+(item.title||item.prompt);
      const b=button(label,()=>{if(allowChange()){selected=item.id;dirty=false;render();}});b.setAttribute("aria-pressed",String(item.id===selected));row.append(b);
    }
    library.append(row);root.append(library);

    const item=state.items.find(i=>i.id===selected);
    const s=section(item?"ویرایش پیش‌نویس":isLesson?"ساخت درس":"افزودن سؤال");
    const docId=item?.id || crypto.randomUUID();
    const savedLocal=loadLocalDraft(tab+":"+docId);
    if(savedLocal){
      const restoreBar=el("div");restoreBar.className="actions";
      restoreBar.append(el("small","یک پیش‌نویس ذخیره‌نشده از نشست قبل پیدا شد."),button("بازگردانی پیش‌نویس محلی",()=>{
        for(const [k,n] of Object.entries(fields))if(savedLocal[k]!==undefined)n.value=savedLocal[k];
        dirty=true;restoreBar.remove();
      }),button("حذف پیش‌نویس محلی",()=>{clearLocalDraft(tab+":"+docId);restoreBar.remove();}));
      s.append(restoreBar);
    }

    const names=isLesson?[["title","عنوان درس",120],["goal","هدف یادگیری",350],["body","متن درس و مثال",3000]]:[["prompt","صورت سؤال",550],["answer","پاسخ مرجع معلم",550]];
    const fields={},refs=[];
    for(const [k,label,max] of names)fields[k]=field(s,label,item?.[k]||"",k!=="title",max);

    let metaControls=null;
    if(!isLesson){
      const meta=el("fieldset");meta.append(el("legend","تنظیمات اختیاری سؤال"));
      const typeSel=el("select");
      for(const [k,v] of Object.entries(qTypes))typeSel.append(new Option(v,k));
      typeSel.value=item?.type || "short-answer";
      const typeLbl=el("label","نوع سؤال");typeLbl.append(typeSel);
      const optsIn=field(meta,"گزینه‌ها (برای چندگزینه‌ای، هر خط یک گزینه)",Array.isArray(item?.options)?item.options.join("\n"):"",true,900);
      optsIn.parentElement.hidden=typeSel.value!=="mcq";
      typeSel.addEventListener("change",()=>{optsIn.parentElement.hidden=typeSel.value!=="mcq";dirty=true;});
      const diffIn=el("select");
      for(const [k,v] of Object.entries(qDiffs))diffIn.append(new Option(v,k));
      diffIn.value=item?.difficulty?String(item.difficulty):"";
      const diffLbl=el("label","سطح دشواری");diffLbl.append(diffIn);
      const tagsIn=field(meta,"برچسب‌ها (با ویرگول جدا کن)",Array.isArray(item?.tags)?item.tags.join("، "):"",false,240);
      const ptsIn=field(meta,"بارم سفارشی (۱ تا ۲۰، اختیاری)",item?.points?String(item.points):"",false,2);
      ptsIn.type="number";ptsIn.min="1";ptsIn.max="20";
      meta.prepend(typeLbl,diffLbl);
      s.append(meta);
      metaControls={typeSel,optsIn,diffIn,tagsIn,ptsIn};
    }

    if(isLesson){
      const bank=el("fieldset");bank.append(el("legend","انتخاب و ترتیب سؤال‌ها از بانک"));
      const questions=state.items.filter(i=>i.kind==="question" && !i.archivedAt);
      if(item)questions.sort((a,b)=>(item.questions.includes(a.id)?item.questions.indexOf(a.id):Infinity)-(item.questions.includes(b.id)?item.questions.indexOf(b.id):Infinity));
      const bankList=el("div");bank.append(bankList);
      const chosen=()=>refs.filter(ref=>ref.c.checked);
      const order=el("ol");
      function showOrder(){order.replaceChildren(...chosen().map(ref=>el("li",ref.prompt)));}
      function moveRef(ref,dir){
        const idx=refs.indexOf(ref),next=idx+dir;
        if(next<0 || next>=refs.length)return;
        [refs[idx],refs[next]]=[refs[next],refs[idx]];
        bankList.replaceChildren(...refs.map(r=>r.rowEl));
        dirty=true;preview.replaceChildren();showOrder();
      }
      for(const q of questions){
        const rowEl=el("div");rowEl.className="q-row";
        const l=el("label"),c=el("input"),select=el("select");
        const index=item?.questions.indexOf(q.id)??-1;
        c.type="checkbox";c.checked=index>=0;l.append(c,document.createTextNode(q.prompt));
        const placement=el("label","جایگاه");placement.append(select);select.setAttribute("aria-label","جایگاه "+q.prompt);
        for(const [value,title] of Object.entries(placements))select.append(new Option(title,value));
        select.value=index<0?"practice":item.modes?.[index]??(item.questions.length===1?"both":index<Math.ceil(item.questions.length/2)?"practice":"homework");
        placement.hidden=!c.checked;c.addEventListener("change",()=>{placement.hidden=!c.checked;showOrder();});
        const editBox=el("div");editBox.hidden=true;
        const refObj={id:q.id,prompt:q.prompt,reference:q.answer,c,select,rowEl,apply(proposal){
          if(!this.forked){this.id=crypto.randomUUID();this.forked=true;}
          editBox.hidden=false;editBox.replaceChildren();
          const pIn=field(editBox,"ویرایش دستی صورت سؤال بازنویسی‌شده",proposal.prompt,true,550);
          const aIn=field(editBox,"ویرایش دستی پاسخ مرجع",proposal.answer,true,550);
          Object.defineProperty(this,"prompt",{configurable:true,get(){return pIn.value;}});
          Object.defineProperty(this,"reference",{configurable:true,get(){return aIn.value;}});
          pIn.addEventListener("input",()=>{l.lastChild.textContent=pIn.value;showOrder();dirty=true;});
          l.lastChild.textContent=proposal.prompt;
          select.setAttribute("aria-label","جایگاه "+proposal.prompt);
        }};
        const moveBtns=el("div");moveBtns.className="actions";
        moveBtns.append(button("↑",()=>moveRef(refObj,-1)),button("↓",()=>moveRef(refObj,1)));
        rowEl.append(l,placement,moveBtns,editBox);
        refs.push(refObj);bankList.append(rowEl);
      }
      s.append(bank);
      const panel=el("details");panel.append(el("summary","تنظیم جایگاه سؤال‌ها با استاد رضایی"));
      panel.append(order);showOrder();bank.addEventListener("change",showOrder);
      const command=field(panel,"فرمان جایگاه سؤال‌ها","",true,600);
      command.placeholder="سؤال اول تمرین باشه، دومی تکلیف، سومی هر دو";
      panel.append(button("اعمال فرمان استاد رضایی در پیش‌نویس",async()=>{
        const selectedRefs=chosen();
        if(!selectedRefs.length){notice.textContent="ابتدا سؤال‌های این درس را انتخاب کن.";return;}
        const v=await api({action:"place-questions",instruction:command.value,questions:selectedRefs.map(ref=>ref.prompt)});
        for(const {position,mode} of v.edits)selectedRefs[position-1].select.value=mode;
        dirty=true;preview.replaceChildren();notice.textContent="جایگاه سؤال‌ها در فرم تنظیم شد. پیش‌نویس را ذخیره کن.";
      }));s.append(panel);

      const creator=el("details");creator.append(el("summary","ساخت سؤال برای همین درس با استاد رضایی"));
      const request=field(creator,"فرمان ساخت سؤال","",true,600);
      request.placeholder="دو تا سؤال تمرینی و یه سؤال تکلیف برای همین درس بساز";
      creator.append(button("ساخت سؤال‌ها و پاسخ مرجع",async()=>{
        const selectedRefs=chosen(),lesson={...data(),questions:selectedRefs.map(ref=>ref.id),modes:selectedRefs.map(ref=>ref.select.value)};
        const result=await api({action:"generate-questions",instruction:request.value,lesson});
        for(const q of result.questions){
          const box=el("fieldset"),c=el("input"),label=el("label","افزودن به این درس"),select=el("select");
          box.append(el("legend","سؤال پیشنهادی استاد رضایی"));c.type="checkbox";c.checked=true;label.prepend(c);box.append(label);
          const prompt=field(box,"صورت سؤال پیشنهادی",q.prompt,true,550),answer=field(box,"پاسخ مرجع پیشنهادی",q.answer,true,550);
          for(const [value,title] of Object.entries(placements))select.append(new Option(title,value));
          select.setAttribute("aria-label","جایگاه سؤال پیشنهادی");select.value=q.mode;box.append(select);bankList.append(box);
          refs.push({id:crypto.randomUUID(),rowEl:box,get prompt(){return prompt.value;},get reference(){return answer.value;},apply(proposal){prompt.value=proposal.prompt;answer.value=proposal.answer;},answer,c,select});
        }
        showOrder();dirty=true;preview.replaceChildren();notice.textContent="سؤال‌ها و پاسخ‌های مرجع در فرم آمادهٔ ویرایش‌اند.";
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
          notice.textContent="بازنویسی اعمال شد و فیلد ویرایش دستی آن نیز باز شده است.";
        }),button("کنار گذاشتن پیشنهاد",()=>comparison.replaceChildren()));
      }),comparison);s.append(revision);
    }

    const data=()=>{
      const base=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]));
      if(metaControls){
        if(metaControls.typeSel.value!=="short-answer")base.type=metaControls.typeSel.value;
        if(metaControls.typeSel.value==="mcq")base.options=metaControls.optsIn.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
        if(metaControls.diffIn.value)base.difficulty=Number(metaControls.diffIn.value);
        const parsedTags=metaControls.tagsIn.value.split(/[,،]+/).map(x=>x.trim()).filter(Boolean);
        if(parsedTags.length)base.tags=parsedTags;
        if(metaControls.ptsIn.value)base.points=Number(metaControls.ptsIn.value);
      }
      return base;
    };

    const helper=el("details");helper.append(el("summary","نوشتن یا ویرایش با استاد رضایی"));
    const instruction=field(helper,"موضوع، پایه یا تغییر موردنظر","",false,600);
    helper.append(button("پیشنهاد استاد رضایی",async()=>{
      const v=await api({action:"assist",kind:tab,instruction:instruction.value,current:data()});
      for(const [k,n] of Object.entries(fields))if(v.proposal[k]!==undefined)n.value=v.proposal[k];
      dirty=true;preview.replaceChildren();notice.textContent="پیشنهاد استاد رضایی در فرم قرار گرفت. آن را مرور و ذخیره کن.";
    }));s.append(helper);

    const formActions=el("div");formActions.className="actions";
    formActions.append(
      button("ذخیرهٔ پیش‌نویس",async()=>{
        const content=data();if(isLesson){
          const selectedRefs=refs.filter(ref=>ref.c.checked);
          content.questions=selectedRefs.map(ref=>ref.id);content.modes=selectedRefs.map(ref=>ref.select.value);
        }
        await api({action:"save",kind:tab,id:docId,rev:item?.rev||0,content,additions:refs.filter(r=>r.c.checked && (r.answer || r.forked)).map(r=>({id:r.id,prompt:r.prompt,answer:r.reference}))});
        clearLocalDraft(tab+":"+docId);
        selected=docId;await load();notice.textContent="پیش‌نویس ذخیره شد.";
      },true),
      button("بارگیری آخرین نسخه",async()=>{if(allowChange())await load();})
    );
    if(item){
      formActions.append(
        button("تکثیر (کپی)",async()=>{
          const dup=await api({action:"duplicate",id:item.id});
          selected=dup.id;await load();notice.textContent="کپی مستقل ساخته شد.";
        }),
        button(item.archivedAt?"بازگردانی از بایگانی":"بایگانی ایمن",async()=>{
          await api({action:item.archivedAt?"restore":"archive",id:item.id});
          if(!item.archivedAt && !filters.includeArchived)selected=null;
          await load();notice.textContent=item.archivedAt?"از بایگانی خارج شد.":"بایگانی شد (نسخه‌های منتشرشدهٔ کلاس حفظ شدند).";
        })
      );
    }
    s.append(formActions);
    const preview=el("div");
    s.addEventListener("input",e=>{
      if(e.target!==instruction){
        dirty=true;preview.replaceChildren();
        saveLocalDraft(tab+":"+docId,Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value])));
      }
    });
    root.append(s);

    if(!isLesson || !item)return;
    const publish=section("انتشار برای کلاس و تاریخچهٔ نسخه‌ها"),choice=el("select"),label=el("label","کلاس مقصد");
    for(const c of state.classes)choice.append(new Option(c.name,c.id));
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
    for(const r of state.published.filter(r=>r.lesson===item.id)){
      publish.append(el("p","آخرین انتشار · "+(state.classes.find(c=>String(c.id)===r.class_id)?.name||"")+" · "+new Date(r.time).toLocaleString("fa-IR")));
    }
    const hist=el("details");hist.append(el("summary","تاریخچهٔ نسخه‌های منتشرشده و بازگردانی"));
    const histBox=el("div");
    hist.append(button("نمایش نسخه‌های منتشرشدهٔ این درس",async()=>{
      const res=await api({action:"list-releases",lesson:item.id});
      histBox.replaceChildren();
      if(!res.releases.length){histBox.append(el("p","هنوز نسخه‌ای برای این درس منتشر نشده است."));return;}
      for(const rel of res.releases){
        const a=el("article");
        a.append(el("strong","نسخهٔ #"+rel.release+" · "+rel.title),el("small"," ("+rel.questionCount+" سؤال · "+new Date(rel.approvedAt).toLocaleString("fa-IR")+")"));
        a.append(button("بازگردانی به پیش‌نویس جدید",async()=>{
          const restored=await api({action:"restore-draft",release:rel.release});
          selected=restored.id;await load();notice.textContent="نسخهٔ #"+rel.release+" به‌عنوان پیش‌نویس تازه بازگردانی شد.";
        }));
        histBox.append(a);
      }
    }),histBox);
    publish.append(hist,preview);root.append(publish);
  }
  addEventListener("hashchange",()=>location.reload());
  addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue="";}});
  if(remote && !secret && !invite) start();
  else load().catch(e=>{start();showError(e);});
})();
