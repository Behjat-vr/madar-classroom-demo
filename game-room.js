"use strict";
(() => {
  const get=id=>document.getElementById(id);
  const [games,play,title,rules,score,prompt,choices,feedback,guide,next]=
    ["games","play","game-title","rules","score","prompt","choices","feedback","guide","next"].map(get);
  const fa=n=>n.toLocaleString("fa-IR");
  const pick=n=>Math.floor(Math.random()*n);
  const question=(text,answer,others,hint,reason)=>({text,answer:String(answer),choices:others.map(String),hint,reason});
  const numbers=(text,n,hint,reason)=>question(text,fa(n),[fa(n+1),fa(n+2)],hint,reason);
  const sets={
    space:[
      question("کدام سیاره به خورشید نزدیک‌تر است؟","عطارد",["زمین","مریخ"],"از ترتیب سیاره‌ها از خورشید شروع کن.","عطارد نخستین سیاره از سمت خورشید است."),
      question("شب و روز بیشتر حاصل چه حرکتی است؟","چرخش زمین به دور خودش",["گردش ماه","گردش زمین به دور خورشید"],"به سمت روشن و تاریک زمین فکر کن.","هر بخش زمین با چرخش زمین رو به خورشید و سپس پشت به آن قرار می‌گیرد."),
      question("منبع اصلی نور ماه در آسمان چیست؟","خورشید",["زمین","خود ماه"],"ماه مثل آینه نور را بازمی‌تاباند.","نوری که از ماه می‌بینیم بیشتر بازتاب نور خورشید است.")
    ],
    nature:[
      question("در زنجیرهٔ علف، خرگوش، روباه، تولیدکننده کدام است؟","علف",["خرگوش","روباه"],"کدام جاندار با نور خورشید مادهٔ غذایی می‌سازد؟","علف با فتوسنتز مادهٔ غذایی می‌سازد."),
      question("کدام جانور مهره‌دار است؟","قورباغه",["کرم خاکی","پروانه"],"به داشتن ستون مهره فکر کن.","قورباغه ستون مهره دارد."),
      question("گیاه آب را بیشتر با کدام بخش جذب می‌کند؟","ریشه",["گل","برگ"],"به بخشی فکر کن که در تماس با خاک است.","ریشه معمولاً آب را از خاک جذب می‌کند.")
    ],
    matter:[
      question("تبدیل آب مایع به بخار چه نام دارد؟","تبخیر",["انجماد","میعان"],"به خشک شدن لباس خیس فکر کن.","در تبخیر، آب مایع به بخار تبدیل می‌شود."),
      question("قطره‌های بیرون لیوان سرد حاصل چه فرایندی‌اند؟","میعان",["ذوب","انجماد"],"بخار آب هوا نزدیک لیوان سرد می‌شود.","بخار آب روی سطح سرد به قطرهٔ مایع تبدیل می‌شود."),
      question("کدام ماده در دمای اتاق شکل ظرف را می‌گیرد و حجم تقریباً ثابتی دارد؟","آب مایع",["سنگ","هوا"],"به چیزی فکر کن که می‌توانی در لیوان بریزی.","مایع شکل ظرف را می‌گیرد و حجمش تقریباً ثابت می‌ماند.")
    ],
    energy:[
      question("برای روشن‌شدن لامپ در مدار ساده چه لازم است؟","مسیر بسته",["سیم قطع‌شده","باتری جدا از مدار"],"الکتریسیته به راه پیوسته نیاز دارد.","در مدار بسته، جریان می‌تواند از لامپ عبور کند."),
      question("کدام جسم معمولاً جریان برق را بهتر عبور می‌دهد؟","سیم مسی",["چوب خشک","پلاستیک"],"فلزها معمولاً رسانا هستند.","مس رسانای برق است."),
      question("کدام وسیله انرژی نور را به انرژی الکتریکی تبدیل می‌کند؟","صفحهٔ خورشیدی",["بلندگو","پنکه"],"به وسیله‌ای فکر کن که رو به خورشید نصب می‌شود.","سلول خورشیدی انرژی نور را به برق تبدیل می‌کند.")
    ],
    measure:[
      question("برای اندازه‌گیری طول مداد چه واحدی مناسب‌تر است؟","سانتی‌متر",["لیتر","کیلوگرم"],"طول را با واحد فاصله می‌سنجیم.","سانتی‌متر واحد طول است."),
      question("برای مقایسهٔ حجم دو ظرف آب چه ابزاری مناسب است؟","پیمانهٔ مدرج",["ترازو","دماسنج"],"ابزار باید درجهٔ حجم داشته باشد.","پیمانهٔ مدرج حجم مایع را نشان می‌دهد."),
      question("کدام ابزار دما را اندازه می‌گیرد؟","دماسنج",["خط‌کش","زمان‌سنج"],"نام واحد اندازه‌گیری آن می‌تواند درجهٔ سلسیوس باشد.","دماسنج برای اندازه‌گیری دماست.")
    ]
  };
  const catalog=[
    ["🚀","کاوش فضایی","علوم زمین و فضا",false,sets.space],
    ["🌿","ردپای طبیعت","جانداران و زنجیرهٔ غذایی",false,sets.nature],
    ["💧","آزمایشگاه آب","حالت‌های ماده",false,sets.matter],
    ["⚡","مدار روشن","برق و انرژی",true,sets.energy],
    ["📏","کارآگاه اندازه","واحدها و ابزار اندازه‌گیری",false,sets.measure],
    ["➕","جمع سریع","جمع دو عدد",false,()=>{const a=2+pick(10),b=2+pick(9);return numbers(fa(a)+" + "+fa(b)+" چند است؟",a+b,"از عدد بزرگ‌تر شروع کن و به اندازهٔ عدد دیگر جلو برو.","با جمع دو دسته، "+fa(a+b)+" به دست می‌آید.");}],
    ["🍕","نبرد کسرها","جمع کسرهای هم‌مخرج",true,()=>{const d=5+pick(5),a=1+pick(2),b=1+pick(2);return numbers("در جمع "+fa(a)+"/"+fa(d)+" و "+fa(b)+"/"+fa(d)+" صورت کسر حاصل چیست؟",a+b,"اندازهٔ قسمت‌ها ثابت می‌ماند. فقط تعداد قسمت‌ها را جمع کن.","صورت‌ها جمع می‌شوند و مخرج "+fa(d)+" می‌ماند.");}],
    ["🔎","رمز الگو","دنباله‌های عددی",true,()=>{const a=1+pick(8),d=2+pick(5);return numbers([a,a+d,a+2*d].map(fa).join("، ")+"، …",a+3*d,"اختلاف بین دو عدد پشت سر هم را حساب کن.","در هر مرحله "+fa(d)+" به عدد قبلی اضافه می‌شود.");}]
  ];
  let current,round,points,teacherPoints,active,order;
  function draw(){
    const [,name,,duo,source]=current;
    if(round===3){
      prompt.textContent="پایان بازی";choices.replaceChildren();guide.hidden=true;
      feedback.textContent="پاسخ‌های درست: "+fa(points)+" از ۳"+(duo?" · استاد رضایی "+fa(teacherPoints)+" از ۳":"");
      next.textContent="بازی دوباره";next.hidden=false;return;
    }
    active=typeof source==="function"?source():source[order[round]];
    active.answered=false;
    score.textContent="دور "+fa(round+1)+" از ۳ · پاسخ‌های درست "+fa(points)+(duo?" · استاد رضایی "+fa(teacherPoints):"");
    prompt.textContent=active.text;feedback.textContent="";choices.replaceChildren();next.hidden=true;guide.hidden=false;
    for(const value of shuffle([active.answer,...active.choices])){
      const button=document.createElement("button");button.textContent=value;
      button.onclick=()=>{
        if(active.answered)return;
        active.answered=true;
        const correct=value===active.answer;
        if(correct)points++;
        if(duo)teacherPoints++;
        for(const option of choices.children)option.disabled=true;
        if(correct)button.setAttribute("aria-pressed","true");
        feedback.textContent=(correct?"درست بود! ":"این بار پاسخ درست «"+active.answer+"» بود. ")+(duo?"نوبت استاد رضایی: «"+active.answer+"». ":"")+active.reason;
        guide.hidden=true;next.textContent="دور بعد ←";next.hidden=false;
      };
      choices.append(button);
    }
  }
  function shuffle(values){
    const result=[...values];for(let i=result.length-1;i>0;i--){const j=pick(i+1);[result[i],result[j]]=[result[j],result[i]];}return result;
  }
  function start(game){
    current=game;round=points=teacherPoints=0;order=shuffle([0,1,2]);play.hidden=false;
    title.textContent=game[0]+" "+game[1];rules.textContent=game[3]?"اول تو پاسخ می‌دهی. بعد استاد رضایی پاسخ خودش را همراه دلیل می‌گوید.":"در هر دور یک گزینه را انتخاب کن. برای دیدن سرنخ از استاد رضایی کمک بگیر.";
    let coach=play.querySelector(".game-coach");
    if(!coach){
      coach=document.createElement("img");coach.className="game-coach";coach.width=82;coach.height=82;
      coach.src="assets/rezai/game.webp";coach.alt="";play.prepend(coach);
    }
    coach.hidden=!game[3];draw();title.focus();
  }
  for(const game of catalog){
    const card=document.createElement("button"),label=document.createElement("strong"),desc=document.createElement("span");
    label.textContent=game[0]+" "+game[1];desc.textContent=game[2]+" · "+(game[3]?"دونفره با استاد":"تک‌نفره");
    card.append(label,desc);card.onclick=()=>start(game);games.append(card);
  }
  guide.onclick=()=>{feedback.textContent="استاد رضایی: "+active.hint;};
  next.onclick=()=>{if(round===3)start(current);else{round++;draw();if(round<3)choices.firstElementChild.focus();else next.focus();}};
})();
