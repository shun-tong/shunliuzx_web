import { icons } from "./icons.js";
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
const date = (offset=0) => {
  const d=new Date();
  d.setDate(d.getDate()+offset);
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,"0")).join("-");
};
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[key].map(([tag,attrs])=>
  '<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(" ")+'/>').join("")+'</svg>';
const tool = (id,key,label) => `<button type="button" id="${id}" title="${label}" aria-label="${label}">${icon(key)}</button>`;
const view=$("view"), modal=$("modal");
let timer;
function toast(message){
  clearTimeout(timer);
  $("feedback").textContent=message;
  $("feedback").hidden=false;
  timer=setTimeout(()=>$("feedback").hidden=true,4500);
}
async function api(path,opts={}){
  const res=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(30000),headers:{"Content-Type":"application/json"},...opts});
  const data=await res.json().catch(()=>null);
  if(!res.ok || !data) throw Error(data?.error || "服务暂时不可用 · HTTP "+res.status);
  return data;
}
const save=(path,data,method="POST")=>api("/api/"+path,{method,body:JSON.stringify(data)});
function bind(el,fn){
  const form=el.tagName==="FORM";
  el[form?"onsubmit":"onclick"]=async event=>{
    event.preventDefault();
    const btn=form?event.submitter||el.querySelector("button"):el;
    if(btn.disabled)return;
    btn.disabled=true;
    try{await fn(form?Object.fromEntries(new FormData(el)):event)}
    catch(e){
      if(modal.open)modal.querySelector("output").textContent=e.message;
      else toast(e.message);
    }finally{btn.disabled=false}
  };
}
function popup(title,html,submit,label="保存"){
  modal.innerHTML=`<header><h2>${esc(title)}</h2>${tool("close","X","关闭")}</header>
    ${submit?`<form>${html}<output></output><button class="primary">${label}</button></form>`:html}`;
  $("close").onclick=()=>modal.close();
  if(submit)bind(modal.querySelector("form"),async data=>{
    await submit(data);modal.close();await render();
  });
  modal.showModal();
}
modal.onclose=()=>{modal.innerHTML=""};
const routes=[
  ["","控制台","Overview","LayoutDashboard"],["quotes","名句档案","Quotes","Quote"],
  ["schedule","日程备忘","Schedule","CalendarDays"],["blog","记录库","Journal","NotebookText"],
  ["review","复习计划","Review","GraduationCap"],["chat","对话终端","Chat","MessagesSquare"],
  ["reader","小说书架","Library","Library"],["rings","环中推理","Rings","Orbit"],["brick-breaker","三维弹球","Arcade","Box"]
];
const page=location.pathname.split("/")[1].replace("index.html","");
const [,title,en]=routes.find(r=>r[0]===page)||routes[0];
let admin=false;
const login=()=>popup("管理员登录",'<label>管理员口令<input type="password" name="password" autocomplete="current-password" required></label>',async d=>{
  await save("auth",d);location.reload();
},"登录");
function shell(){
  document.title=title+" · shunliuzx.com";
  const nav=rows=>rows.map(([path,name,,key])=>`<a href="/${path?path+"/":""}" ${page===path?'aria-current="page"':""}>${icon(key)}${name}${page===path?icon("ChevronRight"):""}</a>`).join("");
  $("rail").innerHTML=`<a class="brand" href="/"><b>SL</b><strong>shunliuzx.com<small>PRIVATE TERMINAL</small></strong></a>
    <nav><small>01　/　主菜单</small>${nav(routes.slice(0,admin?6:4))}
    <small>02　/　扩展站点</small>${nav(routes.slice(6))}</nav>
    <div class="base"><small>THEME　/　配色</small><div class="themes"><button id="wolf">冷白</button><button id="amber">琥珀</button></div>
    ${admin?'<a href="/api/backup" download="backup-'+date()+'.json">'+icon("Download")+'导出备份</a>':""}
    <button id="auth">${icon(admin?"LogOut":"LogIn")}${admin?"退出管理员":"管理员登录"}</button></div>`;
  $("bar").innerHTML=`${tool("menu","Menu","导航")}<h1>${title}</h1><small>/　${en.toUpperCase()}</small><time>${date().replaceAll("-",".")}　星期${"日一二三四五六"[new Date().getDay()]}</time><span class="role">${admin?"管理员":"访客"}</span>`;
  $("menu").onclick=()=>document.body.classList.toggle("open");
  document.onkeydown=e=>{if(e.key==="Escape")document.body.classList.remove("open")};
  bind($("auth"),admin?async()=>{await save("auth",{action:"logout"});location.reload()}:login);
  for(const key of ["wolf","amber"])$(key).onclick=()=>{
    document.body.dataset.theme=key;localStorage.setItem("sl-theme",key);
  };
}
document.body.dataset.theme=localStorage.getItem("sl-theme")==="amber"?"amber":"wolf";
window.onpageshow=e=>{if(e.persisted)location.reload()};
async function home(){
  view.innerHTML=`<section class="hero"><small>■　OPERATOR　 /　 SR-06</small><strong>LAPPLAND</strong>
    <h2>拉普兰德</h2><div id="signal">SIRACUSA　 //　 L U P O</div></section>
    <div class="columns"><section><header><h2>日程备忘</h2><a href="/schedule/">全部 ${icon("ArrowRight")}</a></header><div id="today"></div></section>
    <section><header><h2>名句档案</h2>${tool("cycle","RefreshCw","换一句")}</header><a href="/quotes/" id="saying"></a></section></div>
    <section><header><h2>近期记录</h2><a href="/blog/">记录库 ${icon("ArrowRight")}</a></header><div id="recent"></div></section>`;
  const data=await api("/api/overview");
  $("signal").textContent=data.pending+" 待办　 /　 "+data.count+" 名句　 /　 "+data.posts+" 记录";
  $("today").innerHTML=data.tasks.map(x=>`<a class="line" href="/schedule/"><time>${esc(x.time?.replace("T"," ").slice(5,16)||"未定")}</time><b>${esc(x.title)}</b>${icon("ChevronRight")}</a>`).join("")||empty("暂无待办");
  if(data.exam)$("today").insertAdjacentHTML("beforeend",`<a class="line" href="/review/">考试　${esc(data.exam.exam_date)}　${esc(data.exam.name)}</a>`);
  let i=0;
  $("cycle").hidden=data.quotes.length<2;
  $("cycle").onclick=()=>{
    const x=data.quotes[i++%data.quotes.length];
    $("saying").innerHTML=x?`<blockquote>${esc(x.text)}</blockquote><small>—— ${esc(x.source||x.tag)}</small>`:empty("暂无名句");
  };
  $("cycle").onclick();
  $("recent").innerHTML=data.blogs.map(x=>`<a class="line" href="/blog/#${x.id}"><time>${esc(x.created_at.slice(0,10))}</time><b>${esc(x.title)}</b><small>${esc(x.visible?x.tag:"私密")}</small>${icon("ArrowUpRight")}</a>`).join("")||empty("暂无记录");
}
const empty=t=>`<p class="empty">${t}</p>`;
const field=(name,label,value="",type="text",extra="")=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area=(name,label,value="",required="")=>`<label>${label}<textarea name="${name}" ${required}>${esc(value)}</textarea></label>`;
const add=label=>`<button class="primary" id="new">${icon("Plus")}${label}</button>`;
const remove=(id,path,after)=>bind($("del"+id),async()=>{
  if(!confirm("确定删除这条记录？"))return;
  await save(path+(path.includes("?")?"&":"?")+"id="+id,{},"DELETE");
  await after();
});
let query="",done=false;
async function collection(){
  const blog=page==="blog", tasks=page==="schedule";
  const path=blog?"blogs":tasks?"tasks":"quotes";
  const {items}=await api("/api/"+path);
  const visible=items.filter(x=>admin||!blog||x.visible);
  view.innerHTML=`<header><input id="search" type="search" value="${esc(query)}" placeholder="搜索${title}" aria-label="搜索${title}">
    ${tasks?'<label class="check"><input type="checkbox" id="done" '+(done?"checked":"")+'>显示已完成</label>':""}
    ${admin?add(blog?"写记录":tasks?"新建日程":"收录名句"):""}</header><div id="list"></div>`;
  function edit(x={}){
    const fields=blog?field("title","标题",x.title,"text","required")+area("content","正文",x.content,"required")+area("summary","摘要",x.summary)+field("tag","分类",x.tag)+
      `<label class="check"><input type="checkbox" name="visible" ${x.visible?"checked":""}>对游客公开</label>`:
      tasks?field("title","名称",x.title,"text","required")+field("time","时间",x.time,"datetime-local")+
      `<label>优先级<select name="level">${["普通","重要","紧急"].map(l=>`<option ${l===x.level?"selected":""}>${l}</option>`).join("")}</select></label>`+area("note","备注",x.note):
      area("text","名句","","required")+field("source","出处")+field("tag","标签");
    popup((x.id?"编辑":"新增")+" · "+title,fields,async d=>{
      if(!(d.title||d.text||"").trim() || (blog&&!d.content.trim()))throw Error("内容不能为空");
      if(blog)d.visible=!!d.visible;
      await save(path,{...d,id:x.id},x.id?"PATCH":"POST");
      query="";
    });
  }
  if(admin)$("new").onclick=()=>edit();
  function read(x){
    popup(x.title,`<small>${esc(x.tag)}　 /　 ${esc(x.created_at)}</small><p class="prose">${esc(x.content)}</p>`);
  }
  function draw(){
    const rows=visible.filter(x=>(!tasks||done||!x.done)&&Object.values(x).some(v=>String(v).toLowerCase().includes(query.toLowerCase())));
    if(tasks)rows.sort((a,b)=>Number(a.done)-Number(b.done)||(a.time||"9999").localeCompare(b.time||"9999"));
    $("list").innerHTML=rows.map(x=>`<article>
      <div class="grow">${blog?`<small>${esc(x.created_at)}　/　${esc(x.visible?x.tag:"私密")}</small>
      <button class="headline" id="read${x.id}">${esc(x.title)} ${icon("ArrowUpRight")}</button><p>${esc(x.summary||x.content.slice(0,110))}</p>`:
      tasks?`<small>${x.done?"已完成":!x.time?"未定":x.time.slice(0,10)<date()?"逾期":x.time.startsWith(date())?"今天":"待办"}　${esc(x.time?.replace("T"," "))}　/　${esc(x.level)}</small>
      <h3>${esc(x.title)}</h3><p>${esc(x.note)}</p>`:
      `<blockquote>${esc(x.text)}</blockquote><small>${esc(x.source)}　/　${esc(x.tag)}</small>`}</div>
      ${admin?`<div class="tools">${tasks?tool("toggle"+x.id,x.done?"RefreshCw":"Check",x.done?"恢复":"完成"):""}${tasks||blog?tool("edit"+x.id,"Pencil","编辑"):""}${tool("del"+x.id,"Trash2","删除")}</div>`:""}</article>`).join("")||empty("暂无匹配记录");
    for(const x of rows){
      if(blog)$("read"+x.id).onclick=()=>read(x);
      if(!admin)continue;
      if(tasks||blog)$("edit"+x.id).onclick=()=>edit(x);
      if(tasks)bind($("toggle"+x.id),async()=>{await save(path,{id:x.id,toggle:true},"PATCH");await render()});
      remove(x.id,path,render);
    }
  }
  $("search").oninput=e=>{query=e.target.value;draw()};
  if(tasks)$("done").onchange=e=>{done=e.target.checked;draw()};
  draw();
  if(blog&&location.hash){
    const x=visible.find(x=>"#"+x.id===location.hash);
    history.replaceState(null,"",location.pathname);
    if(x)read(x);
  }
}
const hours=(key,label,val="",max=99999)=>field(key,label,val,"number",`min="0" max="${max}" step="0.1" required`);
function changeYear(subjects,days){
  const rows=[
    ...subjects.map(x=>({type:"subject",id:x.id,from:x.exam_date,label:x.name})),
    ...days.map(x=>({type:"day",id:x.id,from:x.day,label:"每日时间 · "+x.available_hours+" h"}))
  ];
  const months=[...new Set(rows.map(x=>x.from.slice(0,7)))].sort().reverse();
  const current=date().slice(0,4)+"-01";
  const initial=months.includes(current)?current:months[0];
  popup("批量改年份",'<label>原月份<select id="month">'+months.map(m=>
    '<option '+(m===initial?"selected":"")+'>'+esc(m)+'</option>').join("")+
    '</select></label>'+field("year","改为年份",Number(initial.slice(0,4))+1,"number",'id="year" min="1000" max="9999" required')+
    '<div id="preview"></div>',async()=>{
      const changes=selected();
      if(!changes.length)throw Error("请选择需要修改的记录");
      const result=await save("review",{changes},"PATCH");
      toast("已更新 "+result.updated+" 条"+(result.updated<changes.length?"，其余记录已变更，请核对":""));
    },"确认修改");
  const target=r=>$("year").value+r.from.slice(4);
  const selected=()=>[...$("preview").querySelectorAll("input:checked")].map(el=>{
    const r=rows[el.value];
    return {type:r.type,id:r.id,from:r.from,to:target(r)};
  });
  function preview(){
    $("preview").innerHTML=rows.map((r,i)=>{
      if(!r.from.startsWith($("month").value+"-"))return "";
      const conflict=r.type==="day"&&days.some(d=>d.id!==r.id&&d.day===target(r));
      return `<label class="check"><input type="checkbox" value="${i}" ${conflict?"disabled":"checked"}>
        <span>${esc(r.label)}<br><small>${esc(r.from)} → ${esc(target(r))}${conflict?" · 已有安排":""}</small></span></label>`;
    }).join("");
  }
  $("month").onchange=preview;
  $("year").oninput=preview;
  preview();
}

async function review(){
  const {subjects,days}=await api("/api/review");
  const active=subjects.filter(x=>x.exam_date>=date());
  const available=end=>days.reduce((n,x)=>n+(x.day>=date()&&x.day<=end?+x.available_hours:0),0);
  const remaining=x=>Math.max(0,x.total_hours-x.spent_hours);
  let need=0,gap=0;
  // The tightest cumulative deadline determines the extra hours needed.
  for(const x of active){
    need+=remaining(x);
    gap=Math.max(gap,need-available(x.exam_date));
  }
  const budget=available(active.at(-1)?.exam_date||"");
  view.innerHTML=`<header><h2>备考总览</h2>${subjects.length||days.length?'<button id="changeYear">批量改年份</button>':""}<strong>总${gap>0?"缺口":"富余"}　${(gap||budget-need).toFixed(1)} h</strong></header>
    <p>待复习 ${need.toFixed(1)} h　 /　 考期内可用 ${budget.toFixed(1)} h</p>
    <div class="columns"><section><header><h2>科目</h2>${add("添加科目")}</header>
    ${subjects.map(x=>`<article><div class="grow"><small>${esc(x.exam_date)}　/　${x.exam_date<date()?"已结束":"剩余 "+Math.round((Date.parse(x.exam_date)-Date.parse(date()))/86400000)+" 天"}</small>
    <h3>${esc(x.name)}</h3><p>${esc(x.note)}</p><progress value="${+x.spent_hours}" max="${+x.total_hours||1}"></progress>
    <p>已用 ${+x.spent_hours} / ${+x.total_hours} h　·　考前可用 ${available(x.exam_date)} h</p>
    <button id="log${x.id}">记录进度</button></div>${tool("edit"+x.id,"Pencil","编辑科目与考试日期")}${tool("del"+x.id,"Trash2","删除科目")}</article>`).join("")||empty("暂无科目")}</section>
    <section><header><h2>每日时间</h2><button id="day">${icon("Plus")}安排</button></header>
    ${days.map(x=>`<article><div class="grow">${esc(x.day)}　${+x.available_hours} h<p>${esc(x.note)}</p></div>${tool("day"+x.id,"Pencil","编辑")}${tool("delday"+x.id,"Trash2","删除时间")}</article>`).join("")||empty("暂无安排")}</section></div>`;
  if($("changeYear"))$("changeYear").onclick=()=>changeYear(subjects,days);
  const subject=(x={})=>popup(x.id?"编辑科目":"添加科目",
    field("name","科目",x.name,"text","required")+field("exam_date","考试日期",x.exam_date||date(7),"date","required")+
    hours("total_hours","预计总时长",x.total_hours)+(x.id?"":hours("spent_hours","已用小时",0))+area("note","备注",x.note),
    d=>save("review",{type:"subject",id:x.id,from:x.exam_date,...d},x.id?"PATCH":"POST"));
  $("new").onclick=()=>subject();
  const plan=(x={})=>popup("每日时间",field("day","日期",x.day||date(),"date","required")+
    hours("available_hours","可用小时",x.available_hours,24)+area("note","备注",x.note),
    d=>save("review",{type:"day",id:x.id,from:x.day,...d},x.id?"PATCH":"POST"));
  $("day").onclick=()=>plan();
  for(const x of subjects){
    $("edit"+x.id).onclick=()=>subject(x);
    $("log"+x.id).onclick=()=>popup(x.name,'<select name="mode" aria-label="记录方式"><option value="add_hours">新增时长</option><option value="spent_hours">更正累计时长</option></select>'+hours("amount","小时",0.5),d=>save("review",{id:x.id,[d.mode]:d.amount},"PATCH"));
    remove(x.id,"review?type=subject",render);
  }
  for(const x of days){
    $("day"+x.id).onclick=()=>plan(x);
    bind($("delday"+x.id),async()=>{if(confirm("删除这天的安排？")){await save("review?type=day&id="+x.id,{},"DELETE");await render()}});
  }
}
async function render(){
  try{
    if(!admin&&["review","chat"].includes(page)){
      view.innerHTML='<button class="primary" id="access">管理员登录</button>';
      $("access").onclick=login;return;
    }
    if(page==="")await home();
    else if(page==="review")await review();
    else if(page==="chat"){
      view.innerHTML=`<div class="columns chat"><section><header><h2 id="modelChip">DeepSeek</h2><small id="countText"></small></header>
        <p id="readyText"></p><div id="chatLog"></div><form id="chatForm"><textarea id="messageText" required aria-label="消息"></textarea><button class="primary">发送</button></form><output id="settingsNotice"></output></section>
        <section><header><h2>人设卡</h2></header><form id="personaForm"><label>角色名<input id="characterName" required></label><label>人设<textarea id="personaText" required></textarea></label><label>开场白<textarea id="openingText"></textarea></label><button>保存人设</button></form><button id="clearChatBtn">清空对话</button></section></div>`;
      await (await import("./chat.js")).chat({api,esc,toast});
    }else await collection();
  }catch(e){
    view.innerHTML=empty(esc(e.message))+'<button id="retry">重试</button>';
    $("retry").onclick=()=>location.reload();
  }
}
shell();
try{
  admin=(await api("/api/session")).role==="admin";
  shell();
  await render();
}catch(e){
  view.innerHTML=empty("无法确认登录状态 · "+esc(e.message))+'<button id="retry">重新连接</button>';
  $("retry").onclick=()=>location.reload();
}
