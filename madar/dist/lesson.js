"use strict";
const fa = number => String(number).replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[digit]);
const fractionNames = { "1/4":"یک چهارم", "3/4":"سه چهارم", "4/3":"چهار سوم", "2/6":"دو ششم", "4/6":"چهار ششم", "6/2":"شش دوم" };
const stages = [
  {
    title:"صفحهٔ خورشیدی", skill:"شناخت قسمت‌های یک کل", symbol:"power",
    teaching:"به خانه‌های هم‌اندازه نگاه کن. تعداد همهٔ خانه‌ها را پایین خط کسر می‌نویسیم و تعداد خانه‌های روشن را بالای خط.",
    question:"چه کسری از صفحهٔ خورشیدی روشن است؟",
    diagram:"صفحه‌ای با چهار خانهٔ مساوی. سه خانه روشن و با علامت برق، یک خانه خاموش و با خط تیره.",
    choices:["1/4", "3/4", "4/3"], correct:1,
    feedback:["یک خانه خاموش است. این بار خانه‌هایی را بشمار که علامت برق دارند.", "", "چهار، تعداد همهٔ خانه‌هاست و پایین خط کسر می‌آید. بالای خط، تعداد خانه‌های روشن را بگذار."],
    hints:["اول همهٔ خانه‌های هم‌اندازه را بشمار. این عدد پایین خط کسر می‌آید.", "حالا فقط خانه‌هایی را بشمار که علامت برق دارند. تعدادشان بالای خط می‌آید."],
    takeaway:"سه خانه از چهار خانهٔ مساوی روشن است. این سهم را «سه چهارم» می‌خوانیم."
  },
  {
    title:"مخزن سوخت", skill:"نوشتن یک کسر", symbol:"fuel",
    teaching:"مخزن سفینه به خانه‌های مساوی تقسیم شده. خانه‌های قطره‌دار سوخت دارند.",
    question:"چه کسری از مخزن سوخت پر است؟",
    diagram:"مخزنی با شش بخش مساوی. در دو بخش علامت قطره است و چهار بخش خالی‌اند.",
    choices:["2/6", "6/2", "4/6"], correct:0,
    feedback:["", "شش، تعداد همهٔ بخش‌هاست. آن را پایین خط کسر بگذار و بخش‌های پُر را برای بالای خط بشمار.", "چهار، تعداد بخش‌های خالی است. برای سوخت، بخش‌هایی را بشمار که یک قطره دارند."],
    hints:["هر بخش مخزن به یک اندازه سوخت جا می‌گیرد. چند بخش هم‌اندازه می‌بینی؟", "فقط دو بخش قطره دارند. کدام کسر، دو بخش پُر از شش بخش را نشان می‌دهد؟"],
    takeaway:"دو بخش از شش بخش مساوی مخزن پر است. پس سوخت، دو ششم مخزن را پُر کرده است."
  },
  {
    title:"انتخاب باتری", skill:"مقایسهٔ دو کسر", symbol:"orbit",
    teaching:"دو باتری هم‌اندازه داریم. هر کدام چهار قسمت مساوی دارد و خانه‌های برق‌دار، شارژ را نشان می‌دهند.",
    question:"کدام باتری شارژ بیشتری دارد؟",
    diagram:"دو باتری هم‌اندازه با چهار خانهٔ مساوی. باتری الف دو خانهٔ روشن دارد و باتری ب سه خانهٔ روشن.",
    choices:["باتری الف", "هر دو برابرند", "باتری ب"], correct:2,
    feedback:["باتری الف دو خانهٔ روشن دارد. خانه‌های روشن باتری ب را هم بشمار و دوباره مقایسه کن.", "اندازهٔ دو باتری برابر است. برای مقایسهٔ شارژ، تعداد خانه‌هایی را که علامت برق دارند بشمار.", ""],
    hints:["چون باتری‌ها و خانه‌هایشان هم‌اندازه‌اند، می‌توانی خانه‌های روشن را یکی‌یکی مقایسه کنی.", "در باتری الف دو خانه و در باتری ب سه خانه روشن است. کدام بیشتر است؟"],
    takeaway:"وقتی کل‌ها هم‌اندازه و مخرج‌ها برابر باشند، کسری که صورت بزرگ‌تری دارد سهم بیشتری نشان می‌دهد. سه چهارم از دو چهارم بیشتر است."
  }
];

function cellRow({x, y, count, lit, width, height, fuel = false}) {
  const w = width / count;
  return Array.from({length:count}, (_, index) => {
    const active = index < lit;
    const center = x + w * (index + .5);
    const mid = y + height / 2;
    const mark = !active ? '<path d="M-4 0h8" stroke="#b388eb" stroke-width="2" stroke-linecap="round"/>' :
      fuel ? '<path d="M0-9Q-12 5-4 9Q2 13 6 7Q9 2 0-9Z" fill="#396e7c"/>' :
      '<path d="M2-10-6 2h5l-1 8L7-3H2Z" fill="#654f62"/>';
    return '<rect class="fraction-cell'+(active?' is-lit':'')+'" x="' + (x + index*w + 1.5) + '" y="' + y + '" width="' + (w - 3) + '" height="' + height + '" rx="3" fill="' + (active ? (fuel ? '#80e0f8' : '#ca9ec4') : '#e1cff7') + '" stroke="' + (active ? (fuel ? '#509bad' : '#b18aab') : '#bb94ed') + '" stroke-width="1.5"/><g transform="translate(' + center + ' ' + mid + ')">' + mark + '</g>';
  }).join("");
}

function lessonDiagram(index) {
  let drawing;
  if (index === 0) {
    drawing = '<g stroke="#5a4476" stroke-linejoin="round"><path d="m211 76-5 22h28l-5-22" fill="#b388eb" stroke-width="2.5"/><path d="M192 99h57l6 5h-69Z" fill="#7d5fa4" stroke-width="2.5"/><rect x="107" y="25" width="227" height="54" rx="8" fill="#b388eb" stroke-width="2.5"/><rect x="111" y="23" width="219" height="51" rx="6" fill="#f0e7fb" stroke-width="2.5"/></g>' + cellRow({x:114,y:28,count:4,lit:3,width:213,height:41}) +
      '<g stroke="#987693" stroke-width="2" fill="none" stroke-linecap="round" transform="translate(58 31)"><circle r="9" fill="#e4b1dc"/><path d="M0-17v3m0 28v3m-17-17h3m28 0h3M-12-12l2 2m20 20 2 2m-24 0 2-2m20-20 2-2"/></g><path d="m74 41 14 5m-18 2 14 5" stroke="#b18aab" stroke-width="1.5" stroke-dasharray="3 4"/>';
  } else if (index === 1) {
    drawing = '<g stroke="#5a4476" stroke-width="2.5"><rect x="198" y="19" width="43" height="12" rx="3" fill="#8d9ef2"/><rect x="204" y="11" width="31" height="9" rx="2" fill="#ccd4f9"/><path d="M110 80v11h18l4-11m172 0 4 11h18V80" fill="#b388eb"/><rect x="93" y="30" width="254" height="54" rx="13" fill="#d9dffb"/></g>' + cellRow({x:101,y:37,count:6,lit:2,width:238,height:40,fuel:true});
  } else {
    drawing = [0,1].map((n) => {
      const y = 13 + n * 48;
      return '<text x="352" y="' + (y+23) + '" font-family="Vazirmatn,Tahoma,sans-serif" fill="#333b60" direction="rtl" text-anchor="middle" font-size="15">' + (n===0 ? 'باتری الف':'باتری ب') + '</text><rect x="103" y="' + (y+9) + '" width="10" height="16" rx="3" fill="#a17ad3" stroke="#5a4476" stroke-width="2"/><rect x="112" y="' + y + '" width="193" height="35" rx="6" fill="#f0e7fb" stroke="#5a4476" stroke-width="2.5"/>' + cellRow({x:116,y:y+4,count:4,lit:n+2,width:185,height:27});
    }).join("");
  }
  return '<svg class="lesson-diagram" viewBox="0 0 440 118" role="img" aria-label="' + stages[index].diagram + '">' + drawing + '</svg>';
}
