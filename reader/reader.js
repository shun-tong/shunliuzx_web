import { decodeNovel, splitChapters, searchChapters, chapterTree, restoredChapter } from './text.js?v=20261128-serials';
import { serialReading } from './serial-data.js?v=20261128-serials';
import { initSerialManager } from './serial-manager.js?v=20261128-serials';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let serialManager, autoOpened=false;
const textBook=()=>current?.format==='txt' || current?.format==='serial';
const STORE = 'sl-reader-v1';
let saved;
try { saved = JSON.parse(localStorage.getItem(STORE)); } catch {}
if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
saved.books ||= {}; saved.settings ||= {};
let books = [], admin = false, current = null, chapters = [], chapterIndex = 0, buffer = null;
let epub = null, rendition = null, locationCfi = null, operation = 0, searchJob = 0, restoring = false, scrollTimer;
const defaults = { size:21, line:1.95, width:760, font:'serif', tone:'warm', mode:'scrolled', encoding:'auto' };
let settings = { ...defaults, ...saved.settings };
if (!['scrolled','paginated','slide','vertical'].includes(settings.mode)) settings.mode='scrolled';
let tocItems=[], pointerStart=null, wheelLock=0, resizeTimer;
const horizontal = () => settings.mode==='paginated' || settings.mode==='slide';
const motion = () => settings.mode==='slide' && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant';
const fonts = { serif:'Georgia,"Noto Serif CJK SC","Songti SC",SimSun,serif', sans:'system-ui,"Microsoft YaHei",sans-serif' };
function persist() { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { toast('浏览器未能保存阅读记录，请导出备份后清理存储空间'); } }
function toast(message) { $('notice').textContent = message; $('notice').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => $('notice').hidden = true, 6500); }
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, cache:'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `操作失败（${response.status}），请重试`);
  return data;
}
async function task(button, action) {
  if (button.disabled) return;
  button.disabled = true;
  try { await action(); } catch (error) { toast(error.message || '操作失败，请重试'); }
  finally { button.disabled = false; }
}
function record() { return saved.books[current.id] ||= { marks:[], notes:[] }; }
function applySettings() {
  $('reader').dataset.mode=settings.mode;
  const root = document.documentElement.style;
  root.setProperty('--reading-size', `${settings.size}px`); root.setProperty('--reading-line', settings.line);
  root.setProperty('--reading-width', `${settings.width}px`); root.setProperty('--reading-font', fonts[settings.font] || fonts.serif);
  document.body.dataset.tone = current ? settings.tone : 'warm';
  saved.settings = settings; persist();
  if (rendition) {
    const night = settings.tone === 'night';
    rendition.themes.default({ html:{'overflow-x':'hidden'},body:{'box-sizing':'border-box','max-width':'100% !important','font-family':`${fonts[settings.font] || fonts.serif} !important`,'font-size':`${settings.size}px !important`,'line-height':`${settings.line} !important`,color:`${night ? '#d5dbd0' : '#30352f'} !important`,background:`${night ? '#1d2421' : settings.tone === 'day' ? '#ffffff' : '#f5f2eb'} !important`}, p:{'line-height':`${settings.line} !important`} });
  }
}
function renderShelf() {
  const query = $('shelf-search').value.trim().toLowerCase();
  const items = books.filter(b => `${b.title} ${b.author}`.toLowerCase().includes(query));
  if ($('sort').value === 'title') items.sort((a,b)=>a.title.localeCompare(b.title,'zh'));
  if ($('sort').value === 'recent') items.sort((a,b)=>(saved.books[b.id]?.updated || 0)-(saved.books[a.id]?.updated || 0));
  $('book-count').textContent = `${books.filter(b=>!b.archived).length} 本`;
  $('shelf-status').hidden = true;
  const colors = ['#52654d','#7b6654','#4f6772','#765f66','#716e4a'];
  $('books').innerHTML = items.length ? items.map((b,i)=>`<article class="book"><button class="book-cover" style="--cover:${colors[i%colors.length]}" data-read="${b.id}" aria-label="阅读 ${esc(b.title)}"><b>${esc(b.title)}</b><span>${b.format==='serial'?'连载':b.format.toUpperCase()} / ${b.archived ? '已下架' : 'SHUNLIUZX'}</span></button><div class="book-info"><h3>${esc(b.title)}</h3><div class="author">${esc(b.author || '作者未填写')}${b.format==='serial'?` · ${b.published_count || 0} 章已发布`:''}</div><p class="description">${esc(b.description || '翻开这一页，让故事开始。')}</p><button class="read-link" data-read="${b.id}">${saved.books[b.id]?.position ? '继续阅读' : '开始阅读'} →</button><button class="read-link copy-work" data-link="${b.id}">复制链接</button>${admin ? `<div class="book-admin">${b.format==='serial'?`<button data-serial="${b.id}">管理章节</button>`:b.format==='txt'?`<button data-convert="${b.id}">转为连载</button>`:''}<button data-edit="${b.id}">作品信息</button><button data-archive="${b.id}">${b.archived ? '重新上架' : '下架'}</button></div>` : ''}</div></article>`).join('') : `<div class="empty"><h3>${query ? '还没找到这本书' : '书架，等一本故事。'}</h3><p>${query ? '换个书名或作者试试。' : '管理员发布章节或导入小说后会出现在这里。<br>也可以先点击上方「试读一段示例」体验阅读器。'}</p></div>`;
  const last = books.find(b=>b.id===saved.lastBook);
  $('continue').hidden = !last;
  if (last) $('continue').textContent = `继续阅读 · ${last.title}`;
}
async function loadShelf() {
  try {
    const data = await api('/api/books'); books = data.items; admin = data.admin;
    $('login-form').hidden = admin; $('upload-area').hidden = !admin;
    renderShelf();
    if(!autoOpened){autoOpened=true;const id=new URL(location.href).searchParams.get('book');if(id){const item=books.find(b=>b.id===id);if(item)openBook(item);else toast('这部作品尚未发布或已下架');}}
  } catch (error) { $('shelf-status').hidden = false; $('shelf-status').textContent = `${error.message}。`; $('books').replaceChildren(); }
}
function totalText() { const last = chapters.at(-1); return last ? last.offset + last.content.length : 1; }
function textRatio() { const el = horizontal() ? $('text-viewport') : $('reading-surface'); return horizontal() ? el.scrollLeft / Math.max(1,el.scrollWidth-el.clientWidth) : el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight); }
function snapshot() {
  if (!current || !buffer || restoring || (textBook() && !chapters.length)) return;
  const r = record();
  if (textBook()) {
    r.position = { chapter:chapterIndex, ratio:textRatio(), layoutVersion:2, ...(chapters[chapterIndex].id ? {chapterId:chapters[chapterIndex].id} : {}) };
    r.percent = (chapters[chapterIndex].offset + chapters[chapterIndex].content.length*r.position.ratio)/Math.max(1,totalText());
  } else if (locationCfi) r.position = { cfi:locationCfi };
  r.updated = Date.now(); r.title = current.title; saved.lastBook = current.id; persist();
}
function positionLabel() {
  if (textBook()) return `${chapters[chapterIndex]?.volume?.title ? chapters[chapterIndex].volume.title+' / ' : ''}${chapters[chapterIndex]?.title || '正文'} · ${chapterIndex+1}/${chapters.length}`;
  return record().chapterTitle || current?.title || '';
}
function updatePosition() {
  if (!current) return;
  if (textBook()) { const c = chapters[chapterIndex]; record().percent = (c.offset + c.content.length*textRatio())/Math.max(1,totalText()); }
  const percent = Math.max(0,Math.min(1,record().percent || 0));
  $('position').textContent = `${positionLabel()} · ${Math.round(percent*100)}%`;
  $('progress').value = Math.round(percent*1000);
  const chapterButtons=textBook() && settings.mode==='scrolled';
  $('prev').textContent = chapterButtons ? '← 上一章' : '← 上一页';
  $('next').textContent = chapterButtons ? '下一章 →' : '下一页 →';
  if(textBook() && horizontal()) {const v=$('text-viewport');const page=Math.round(v.scrollLeft/Math.max(1,v.clientWidth))+1;const count=Math.max(1,Math.ceil((v.scrollWidth-1)/Math.max(1,v.clientWidth)));$('position').textContent+=` · 本章 ${page}/${count} 页`;}
  markTocPosition();
}
function showChapter(index, ratio = 0, at = null) {
  chapterIndex = Math.min(Math.max(0,index), chapters.length-1);
  const c = chapters[chapterIndex]; let offset = 0;
  const body = c.content.split('\n').filter(line=>line.trim()).filter((line,i)=>i!==0 || line.trim()!==c.title).map(line=>{
    const start = c.content.indexOf(line,offset); offset = start + line.length;
    return `<p data-at="${start}">${esc(line)}</p>`;
  }).join('');
  $('text-content').innerHTML = `${c.volume && !c.isVolumeIntro ? `<div class="chapter-volume">${esc(c.volume.title)}</div>` : ''}<h1>${esc(c.title)}</h1>${body}`;
  placeText(ratio);
  if (at !== null) {
    const nodes = [...$('text-content').querySelectorAll('p')];
    const target = nodes.filter(p=>Number(p.dataset.at)<=at).at(-1) || nodes[0];
    if (target) { if(horizontal()){const v=$('text-viewport');const left=v.scrollLeft+target.getBoundingClientRect().left-v.getBoundingClientRect().left;v.scrollLeft=Math.floor(Math.max(0,left)/v.clientWidth)*v.clientWidth;}else{const surface=$('reading-surface');surface.scrollTop+=target.getBoundingClientRect().top-surface.getBoundingClientRect().top-20;} }
  }
  updatePosition(); snapshot();
}
function cleanEpubDocument(doc) {
  doc.querySelectorAll('script,iframe,object,embed,form,meta[http-equiv],base').forEach(e=>e.remove());
  if (doc.body) doc.body.innerHTML = window.DOMPurify.sanitize(doc.body.innerHTML, { FORBID_TAGS:['script','iframe','object','embed','form','input','button','meta','base','link'], FORBID_ATTR:['srcdoc'] });
  doc.querySelectorAll('*').forEach(e=>{ for (const a of [...e.attributes]) if (/^on/i.test(a.name)) e.removeAttribute(a.name); });
  const policy = doc.createElement('meta'); policy.setAttribute('http-equiv','Content-Security-Policy');
  policy.setAttribute('content', "default-src 'none'; script-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; connect-src 'none'; form-action 'none'; base-uri 'none'");
  doc.head?.prepend(policy);
}
async function inspectEpub(data) {
  const zip = await window.JSZip.loadAsync(data);
  const files = Object.values(zip.files); let expanded = 0;
  if (files.length > 5000) throw new Error('EPUB 内的文件过多，暂时无法打开');
  for (const f of files) { expanded += f._data?.uncompressedSize || 0; if (expanded > 80*1024*1024) throw new Error('EPUB 解压后过大，暂时无法打开'); }
  if (!zip.file('META-INF/container.xml')) throw new Error('EPUB 缺少书籍目录信息，请检查文件');
}
async function startEpub(position) {
  const openingOperation=operation;
  if (!window.ePub || !window.JSZip || !window.DOMPurify) throw new Error('阅读组件未加载，请刷新页面');
  await inspectEpub(buffer);
  if(openingOperation!==operation)return;
  epub = window.ePub(buffer.slice(0));
  epub.spine.hooks.content.register(cleanEpubDocument);
  await Promise.race([epub.ready,epub.opened.then(()=>epub.ready)]);
  if(openingOperation!==operation)return;
  rendition = epub.renderTo('epub-content',{width:'100%',height:'100%',spread:'none',flow:horizontal()?'paginated':'scrolled-doc',allowScriptedContent:false,allowPopups:false});
  rendition.on('relocated', location=>{
    if (!current) return;
    locationCfi = location.start.cfi;
    const calculated=epub.locations.length() ? epub.locations.percentageFromCfi(locationCfi) : null;
    record().percent = Number.isFinite(calculated) ? calculated : typeof location.start.percentage === 'number' ? location.start.percentage : (location.start.index || 0)/Math.max(1,epub.spine.spineItems.length);
    record().chapterTitle = epub.navigation.get(location.start.href)?.label || `第 ${(location.start.index || 0)+1} 节`;
    updatePosition(); snapshot();
  });
  rendition.on('selected',cfi=>{ locationCfi = cfi; });
  applySettings();
  try { await rendition.display(position?.cfi); } catch { await rendition.display(); toast('原阅读位置已失效，已回到开头'); }
  const openingBook = epub;
  epub.locations.generate(1800).then(()=>{ if (epub===openingBook && current?.format==='epub') { const percent=epub.locations.percentageFromCfi(locationCfi);if(Number.isFinite(percent))record().percent=percent;updatePosition(); } }).catch(()=>{});
}
async function openBook(item, data = null) {
  const job = ++operation;
  closeBook(false); current = item; buffer = null; chapters = []; chapterIndex = 0; locationCfi = null;
  $('library').hidden = true; $('reader').hidden = false; document.body.style.overflow = 'hidden';
  $('reading-title').textContent = item.title; $('position').textContent = '正在打开小说…';
  $('text-viewport').hidden = !textBook(); $('text-content').hidden = !textBook(); $('epub-content').hidden = item.format !== 'epub'; $('refresh-serial').hidden=item.format!=='serial';
  $('text-content').textContent = ''; $('epub-content').replaceChildren();
  applySettings();
  try {
    if(item.format==='serial'){
      const reading=await api(`/api/serials?id=${encodeURIComponent(item.id)}`);if(job!==operation)return;
      buffer=new ArrayBuffer(0);chapters=serialReading(reading);current.serialVersion=reading.version;
      if(!chapters.length)throw new Error('还没有已发布章节');
      const position=record().position;showChapter(restoredChapter(chapters,position),Number(position?.ratio)||0);
    }else{
    if (!data) {
      const response = await fetch(`/api/books?id=${encodeURIComponent(item.id)}&file=1`,{cache:'no-store'});
      if (!response.ok) throw new Error((await response.json()).error || '书籍下载失败');
      data = await response.arrayBuffer();
    }
    if (job !== operation) return;
    buffer = data; const position = record().position;
    if (item.format === 'txt') {
      chapters = splitChapters(decodeNovel(buffer,settings.encoding)); showChapter(restoredChapter(chapters,position),Number(position?.ratio)||0);
    } else await startEpub(position);
    }
    if(job===operation && item.id!=='sample'){const url=new URL(location.href);url.searchParams.set('book',item.id);history.replaceState(null,'',url);}
    if(job===operation && !$('toc-sidebar').hidden)renderToc();
  } catch (error) { if (job === operation) { closeBook(); toast(error.message || '打开失败，请检查文件是否完整'); } }
}
function closeBook(showLibrary = true) {
  snapshot(); searchJob++; clearTimeout(scrollTimer); clearTimeout(resizeTimer);
  rendition?.destroy(); epub?.destroy(); rendition = null; epub = null; locationCfi = null; current = null; buffer = null;
  if ($('tools').open) $('tools').close();
  closeToc();
  if (showLibrary) { const url=new URL(location.href);url.searchParams.delete('book');history.replaceState(null,'',url);operation++; $('reader').hidden = true; $('library').hidden = false; document.body.style.overflow = ''; applySettings(); renderShelf(); }
}
function panel(title, html) { $('tool-title').textContent = title; $('tool-content').innerHTML = html; if (!$('tools').open) $('tools').showModal(); }
function jump(position) {
  $('tools').close();
  if(matchMedia('(max-width: 900px)').matches)closeToc();
  if (textBook()) showChapter(restoredChapter(chapters,position),position.ratio || 0,position.at ?? null);
  else if (position.cfi || position.href) rendition.display(position.cfi || position.href).catch(e=>toast(e.message));
}
function markTocPosition() {
  if($('toc-sidebar').hidden || !current)return;
  const buttons=[...$('toc-list').querySelectorAll('[data-toc]')];
  const candidates=buttons.filter(button=>{
    const item=tocItems[Number(button.dataset.toc)];
    return textBook() ? item.chapter===chapterIndex : item.href?.split('#')[0]===rendition?.location?.start.href?.split('#')[0];
  });
  const selected=candidates.filter(button=>!tocItems[Number(button.dataset.toc)].subitems?.length).at(-1) || candidates.at(-1);
  buttons.forEach(button=>{if(button===selected)button.setAttribute('aria-current','location');else button.removeAttribute('aria-current');});
}
function renderToc() {
  const tree=textBook() ? chapterTree(chapters) : epub?.navigation.toc || [];
  const query=$('toc-filter').value.trim().toLowerCase(); tocItems=[];
  function nodes(items, parentMatch=false) {
    return items.map(item=>{
      const matched=parentMatch || String(item.label).toLowerCase().includes(query);
      const children=nodes(item.subitems || [],matched);
      if(!matched && !children)return '';
      const index=tocItems.push(item)-1;
      if(children) return `<details class="toc-volume" open><summary>${esc(item.label)}</summary>${item.href ? `<button data-toc="${index}" class="toc-intro">卷首</button>` : ''}<div class="toc-children">${children}</div></details>`;
      return `<button data-toc="${index}" class="toc-chapter">${esc(item.label)}</button>`;
    }).join('');
  }
  $('toc-list').innerHTML=nodes(tree) || '<p class="muted toc-empty">没有匹配的卷或章节。</p>';
  $('toc-list').querySelectorAll('[data-toc]').forEach(button=>button.onclick=()=>{const item=tocItems[Number(button.dataset.toc)];jump(textBook()?{chapter:item.chapter,layoutVersion:2}:{href:item.href});markTocPosition();});
  markTocPosition();
}
function closeToc() { $('toc-sidebar').hidden=true; $('toc-shade').hidden=true; $('toc-open').setAttribute('aria-expanded','false'); }
function showToc() {
  if(!$('toc-sidebar').hidden){const ratio=textBook()?textRatio():0;closeToc();relayout(ratio);return;}
  const ratio=textBook()?textRatio():0;
  $('toc-sidebar').hidden=false; $('toc-shade').hidden=false; $('toc-filter').value='';
  $('toc-open').setAttribute('aria-expanded','true');renderToc();relayout(ratio);
  const selected=$('toc-list').querySelector('[aria-current]');selected?.scrollIntoView({block:'nearest'});
}
function placeText(ratio=0) {
  const v=$('text-viewport'), surface=$('reading-surface');
  if(horizontal()){
    surface.scrollTop=0;
    $('text-content').style.columnWidth=`${Math.max(1,v.clientWidth-48)}px`;
    const pages=Math.max(1,Math.ceil((v.scrollWidth-1)/Math.max(1,v.clientWidth)));
    v.scrollLeft=Math.round(Math.max(0,Math.min(1,ratio))*(pages-1))*v.clientWidth;
  }else {v.scrollLeft=0;$('text-content').style.columnWidth='';surface.scrollTop=Math.max(0,Math.min(1,ratio))*Math.max(0,surface.scrollHeight-surface.clientHeight);}
}
function relayout(ratio) {
  if(!current || !buffer)return;
  if(textBook()){placeText(ratio ?? textRatio());updatePosition();snapshot();}
  else if(rendition?.manager)rendition.resize();
}
function turnPage(direction) {
  if(!current || !buffer)return;
  if(current.format==='epub'){
    const container=$('epub-content').querySelector('.epub-container');
    if(settings.mode==='vertical' && container){
      const next=container.scrollTop+direction*Math.max(1,container.clientHeight-40);
      if(direction>0 && container.scrollTop<container.scrollHeight-container.clientHeight-2 || direction<0 && container.scrollTop>2){container.scrollTo({top:Math.max(0,next),behavior:'smooth'});return;}
    }
    const action=direction>0?rendition?.next():rendition?.prev();
    action?.catch(e=>toast(e.message));return;
  }
  if(horizontal()){
    const v=$('text-viewport');const page=Math.round(v.scrollLeft/Math.max(1,v.clientWidth));
    const pages=Math.max(1,Math.ceil((v.scrollWidth-1)/Math.max(1,v.clientWidth)));
    if(page+direction>=0 && page+direction<pages){v.scrollTo({left:(page+direction)*v.clientWidth,behavior:motion()});return;}
  }else if(settings.mode==='vertical'){
    const v=$('reading-surface');
    if(direction>0 && v.scrollTop<v.scrollHeight-v.clientHeight-2 || direction<0 && v.scrollTop>2){v.scrollTo({top:v.scrollTop+direction*Math.max(1,v.clientHeight-40),behavior:'smooth'});return;}
  }
  const next=chapterIndex+direction;
  if(next<0 || next>=chapters.length){toast(direction>0?'已经读到最后一页':'已经是第一页');return;}
  showChapter(next,direction<0 && settings.mode!=='scrolled'?1:0);
}
function showSearch() {
  panel('书内搜索','<form id="search-form"><label>查找内容<input id="book-query" type="search" required maxlength="100" placeholder="输入人物、句子或关键词"></label><button class="primary">搜索全文</button></form><p id="search-status" class="muted">最多显示前 100 处匹配。</p><div id="search-results" class="tool-list"></div>');
  $('search-form').onsubmit=event=>{ event.preventDefault(); task(event.submitter,async()=>{
    const job=++searchJob, query=$('book-query').value.trim(); if(!query)return;
    $('search-status').textContent='正在查找…'; let results=[];
    if(textBook()) results=searchChapters(chapters,query);
    else {
      for (const section of epub.spine.spineItems) {
        if(job!==searchJob || !$('tools').open)return;
        await section.load(epub.load.bind(epub)); results.push(...section.find(query));
        if(section.index!==rendition.location?.start.index)section.unload();
        if(results.length>=100)break;
      }
      results=results.slice(0,100);
    }
    if(job!==searchJob || !$('search-results'))return;
    $('search-status').textContent=results.length ? `找到 ${results.length}${results.length===100?'（已达显示上限）':''} 处匹配` : '没有找到匹配的文字';
    $('search-results').innerHTML=results.map((r,i)=>`<button data-result="${i}">${esc(r.excerpt)}${r.chapter!==undefined?`<small>${esc(chapters[r.chapter].title)}</small>`:''}</button>`).join('');
    $('search-results').querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>jump({...results[Number(b.dataset.result)],layoutVersion:2}));
  }); };
  $('book-query').focus();
}
function currentPosition() { snapshot(); return structuredClone(record().position || (textBook()?{chapter:0,ratio:0}:{cfi:locationCfi})); }
function showMarks() {
  const r=record(); r.marks ||= []; r.notes ||= [];
  panel('书签与笔记',`<div class="tool-row"><button id="add-mark" class="primary">在这里加书签</button></div><form id="note-form"><label>记一笔<textarea id="note-text" required rows="3" maxlength="5000" placeholder="记录想法；会记住当前阅读位置"></textarea></label><button>保存笔记</button></form><p class="muted">仅保存在当前浏览器。可在设置中导出备份。</p><div id="marks-list">${[...r.marks.map((m,i)=>({...m,kind:'marks',index:i})),...r.notes.map((m,i)=>({...m,kind:'notes',index:i}))].sort((a,b)=>b.time-a.time).map(m=>`<div class="note-item"><small>${esc(m.label)}</small><p>${esc(m.text || '书签')}</p><button data-jump-kind="${m.kind}" data-index="${m.index}">回到这里</button><button data-remove-kind="${m.kind}" data-index="${m.index}">移除</button></div>`).join('') || '<p class="muted">还没有书签和笔记。</p>'}</div>`);
  $('add-mark').onclick=()=>{ r.marks.push({position:currentPosition(),label:positionLabel(),time:Date.now()}); persist(); showMarks(); toast('书签已保存'); };
  $('note-form').onsubmit=e=>{e.preventDefault();r.notes.push({position:currentPosition(),label:positionLabel(),text:$('note-text').value.trim(),time:Date.now()});persist();showMarks();toast('笔记已保存');};
  $('marks-list').querySelectorAll('[data-jump-kind]').forEach(b=>b.onclick=()=>jump(r[b.dataset.jumpKind][Number(b.dataset.index)].position));
  $('marks-list').querySelectorAll('[data-remove-kind]').forEach(b=>b.onclick=()=>{ const list=r[b.dataset.removeKind], index=Number(b.dataset.index);list.splice(index,1);persist();showMarks();toast('已移除这条记录'); });
}
function downloadJSON(value,name) { const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
function showSettings() {
  panel('阅读设置',`<label class="setting"><span>字号 <output id="size-value">${settings.size}px</output></span><input id="set-size" type="range" min="16" max="32" value="${settings.size}"></label><label class="setting"><span>行距 <output id="line-value">${settings.line}</output></span><input id="set-line" type="range" min="1.4" max="2.6" step="0.05" value="${settings.line}"></label><label class="setting">字体<select id="set-font"><option value="serif">宋体 / 衬线</option><option value="sans">黑体 / 无衬线</option></select></label><label class="setting">正文宽度<select id="set-width"><option value="620">窄 · 620px</option><option value="760">标准 · 760px</option><option value="960">宽 · 960px</option></select></label><div class="setting">背景<div class="theme-options"><button data-tone="day">日间</button><button data-tone="warm">暖纸</button><button data-tone="night">夜间</button></div></div><label class="setting">翻页方式<select id="set-mode"><option value="scrolled">连续滚动</option><option value="paginated">横向翻页 · 无动画</option><option value="slide">横向滑动</option><option value="vertical">上下翻页</option></select><small class="muted">可用底部按钮、键盘方向键翻页；TXT 横向模式支持左右滑动。</small></label>${current.format==='txt'?'<label class="setting">TXT 编码（乱码时切换）<select id="set-encoding"><option value="auto">自动识别</option><option value="utf-8">UTF-8</option><option value="gb18030">GB18030 / GBK</option><option value="utf-16le">UTF-16 LE</option><option value="utf-16be">UTF-16 BE</option></select></label>':''}<div class="tool-row"><button id="backup">导出阅读记录</button><button id="restore">导入阅读记录</button><button id="download-book">下载原文件</button></div><input id="backup-file" type="file" accept=".json" hidden><p class="muted">进度、书签、笔记保存在本浏览器。导出包含所有书籍的阅读记录，不包含小说文件。导入会合并记录，同一本书使用备份中的记录。</p>`);
  $('download-book').textContent=current.format==='serial'?'导出已发布 TXT':'下载原文件';
  for(const key of ['font','width','mode','encoding'])if($(`set-${key}`))$(`set-${key}`).value=settings[key];
  for(const key of ['size','line','font','width'])$(`set-${key}`).oninput=()=>{
    const ratio=textBook()?textRatio():0; settings[key]=['size','line','width'].includes(key)?Number($(`set-${key}`).value):$(`set-${key}`).value;applySettings();
    if(textBook())relayout(ratio);else if(key==='width' && rendition?.manager)rendition.resize();
    if($(`${key}-value`))$(`${key}-value`).textContent=settings[key]+(key==='size'?'px':'');
  };
  $('tool-content').querySelectorAll('[data-tone]').forEach(b=>b.onclick=()=>{settings.tone=b.dataset.tone;applySettings();});
  $('set-mode').onchange=()=>{const ratio=textBook()?textRatio():0;settings.mode=$('set-mode').value;applySettings();if(textBook())relayout(ratio);else rendition.flow(horizontal()?'paginated':'scrolled-doc');};
  if($('set-encoding'))$('set-encoding').onchange=()=>{settings.encoding=$('set-encoding').value;applySettings();chapters=splitChapters(decodeNovel(buffer,settings.encoding));showChapter(0);};
  $('backup').onclick=()=>{snapshot();downloadJSON({version:1,books:saved.books},`阅读记录-${new Date().toISOString().slice(0,10)}.json`);};
  $('restore').onclick=()=>$('backup-file').click();
  $('backup-file').onchange=async()=>{try{
    const file=$('backup-file').files[0];if(!file)return;if(file.size>5*1024*1024)throw new Error('备份文件过大');
    const input=JSON.parse(await file.text());if(input.version!==1 || !input.books || typeof input.books!=='object' || Array.isArray(input.books))throw new Error('不是有效的阅读记录备份');
    for(const [id,r] of Object.entries(input.books)){
      if(!/^(?:[a-f0-9]{64}|sample)$/.test(id)||!r||typeof r!=='object')continue;
      if(!Array.isArray(r.marks)||!Array.isArray(r.notes)||r.marks.length>5000||r.notes.length>5000)throw new Error('备份记录格式不正确');
      if(r.position && (!Number.isFinite(r.position.chapter ?? 0)||!Number.isFinite(r.position.ratio ?? 0)))throw new Error('备份进度不正确');
      saved.books[id]=r;
    }
    persist();toast('阅读记录已导入；重新打开小说可恢复进度');
  }catch(e){toast(e.message);}};
  $('download-book').onclick=()=>{if(current.id==='sample'){toast('示例仅供体验');return;}const a=document.createElement('a');a.href=`/api/books?id=${current.id}&file=1`;a.download=`${current.title}.${current.format==='serial'?'txt':current.format}`;a.click();};
}

$('admin-toggle').onclick=()=>{ $('admin').hidden=!$('admin').hidden; if(!$('admin').hidden)$('admin').scrollIntoView({behavior:'smooth',block:'start'}); };
$('login-form').onsubmit=e=>{e.preventDefault();task(e.submitter,async()=>{await api('/api/auth',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:new FormData(e.target).get('password')})});e.target.reset();await loadShelf();toast('已登录，可以创作连载或导入小说');});};
$('logout').onclick=e=>task(e.currentTarget,async()=>{await api('/api/auth',{method:'POST',headers:{'content-type':'application/json'},body:'{"action":"logout"}'});serialManager.close();await loadShelf();toast('已退出管理员');});
$('book-file').onchange=()=>{const file=$('book-file').files[0];if(file&&!$('upload-form').elements.title.value)$('upload-form').elements.title.value=file.name.replace(/\.(txt|epub)$/i,'');};
$('upload-form').onsubmit=e=>{e.preventDefault();task(e.submitter,async()=>{
  const form=new FormData(e.target), file=form.get('file');
  if(!/\.(txt|epub)$/i.test(file.name))throw new Error('请选择 TXT 或 EPUB 文件');
  if(file.size>10*1024*1024)throw new Error('每本书最多 10 MB');
  if(/\.epub$/i.test(file.name))await inspectEpub(await file.arrayBuffer());
  toast('正在上传，请稍候…'); await api('/api/books',{method:'POST',body:form});e.target.reset();await loadShelf();toast('已公开上架');
});};
$('books').onclick=e=>{
  const button=e.target.closest('button');if(!button)return;const id=button.dataset.read||button.dataset.edit||button.dataset.archive||button.dataset.serial||button.dataset.convert||button.dataset.link,item=books.find(b=>b.id===id);if(!item)return;
  if(button.dataset.read)openBook(item);
  if(button.dataset.serial)task(button,()=>serialManager.open(item.id));
  if(button.dataset.convert)task(button,()=>serialManager.convert(item));
  if(button.dataset.link)task(button,async()=>{await navigator.clipboard.writeText(`${location.origin}/reader/?book=${item.id}`);toast('作品链接已复制');});
  if(button.dataset.edit){for(const key of ['id','title','author','description'])$('edit-form').elements[key].value=item[key];$('edit-dialog').showModal();}
  if(button.dataset.archive)task(button,async()=>{await api('/api/books',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id,archived:!item.archived})});await loadShelf();toast(item.archived?'已重新上架':'已下架，管理员可随时恢复');});
};
$('edit-form').onsubmit=e=>{e.preventDefault();task(e.submitter,async()=>{await api('/api/books',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});$('edit-dialog').close();await loadShelf();toast('已保存书籍信息');});};
$('edit-close').onclick=()=>$('edit-dialog').close();
$('shelf-search').oninput=renderShelf;$('sort').onchange=renderShelf;
$('continue').onclick=()=>{const item=books.find(b=>b.id===saved.lastBook);if(item)openBook(item);};
$('sample').onclick=()=>openBook({id:'sample',title:'山间来信 · 阅读示例',author:'行间',format:'txt'},new TextEncoder().encode(sampleText).buffer);
$('back').onclick=()=>closeBook();$('tool-close').onclick=()=>{searchJob++;$('tools').close();};
$('toc-open').onclick=()=>{if(buffer && (textBook()||rendition))showToc();};
$('search-open').onclick=()=>{if(buffer && (textBook()||rendition))showSearch();};
$('mark-open').onclick=()=>{if(buffer)showMarks();};$('settings-open').onclick=()=>{if(buffer)showSettings();};
$('prev').onclick=()=>turnPage(-1);
$('next').onclick=()=>turnPage(1);
$('progress').onchange=()=>{if(!buffer)return;const ratio=Number($('progress').value)/1000;
  if(textBook()){const target=totalText()*ratio;const i=chapters.findIndex(c=>c.offset+c.content.length>=target);const index=i<0?chapters.length-1:i;showChapter(index,(target-chapters[index].offset)/Math.max(1,chapters[index].content.length));}
  else{const cfi=epub.locations.cfiFromPercentage(ratio);if(cfi)rendition.display(cfi).catch(e=>toast(e.message));else toast('正在计算全书位置，稍后再试');}
};
function saveScroll(){if(!textBook())return;updatePosition();clearTimeout(scrollTimer);scrollTimer=setTimeout(snapshot,250);}
$('reading-surface').onscroll=saveScroll;$('text-viewport').onscroll=saveScroll;
$('toc-close').onclick=()=>{const ratio=textBook()?textRatio():0;closeToc();relayout(ratio);};$('toc-shade').onclick=$('toc-close').onclick;$('toc-filter').oninput=renderToc;
$('reading-surface').addEventListener('pointerdown',e=>{if(e.pointerType==='touch')pointerStart={x:e.clientX,y:e.clientY};});
$('reading-surface').addEventListener('pointercancel',()=>pointerStart=null);
$('reading-surface').addEventListener('pointerup',e=>{if(!pointerStart)return;const dx=e.clientX-pointerStart.x,dy=e.clientY-pointerStart.y;pointerStart=null;if(textBook() && horizontal() && Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.4)turnPage(dx<0?1:-1);});
$('text-viewport').addEventListener('wheel',e=>{if(!current || !horizontal() || e.ctrlKey)return;e.preventDefault();if(Date.now()<wheelLock)return;const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;if(Math.abs(delta)<8)return;wheelLock=Date.now()+300;turnPage(delta>0?1:-1);},{passive:false});
window.addEventListener('resize',()=>{const ratio=textBook()?textRatio():0;clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>relayout(ratio),100);});
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast('当前浏览器不支持全屏');}};
document.addEventListener('keydown',e=>{if(!current || $('tools').open || /INPUT|TEXTAREA|SELECT|SUMMARY/.test(e.target.tagName) || e.target.closest('#toc-sidebar') || e.key===' ' && e.target.tagName==='BUTTON')return;if(e.key==='Escape' && !$('toc-sidebar').hidden){$('toc-close').click();return;}if(['ArrowRight','PageDown',' '].includes(e.key)){e.preventDefault();turnPage(1);}if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();turnPage(-1);}});
window.addEventListener('pagehide',snapshot);document.addEventListener('visibilitychange',()=>{if(document.hidden)snapshot();});
const sampleText = `第一卷 山间\n\n第一章 山路的尽头\n\n清晨六点，邮车停在山脚。雨刚停，柏油路上还留着一层薄薄的水光。\n\n林舟背着旧帆布包下了车。包里有一本没有写完的笔记，还有一封三年前寄出的信。信封已经泛黄，收信人的名字却很清楚——山间书屋。\n\n“还要走多久？”他问司机。\n\n“沿着石阶往上，到第二棵银杏树的时候，往左。”司机说，“看到那扇绿色的门，就是了。”\n\n他谢过司机，开始上山。石阶旁的草叶上缀着水珠，偶尔有鸟从树冠之间掠过。城市里的声音一点点退远，最后只剩脚步声，和鞋底擦过石面的细响。\n\n走到第二棵银杏树，他停了下来。树下果然有一条小路，路的尽头是一间低矮的房子。绿色的木门开着，门口放着一把湿漉漉的伞。\n\n屋里有人正在煮茶。水壶发出很轻的声音，一缕蒸汽从壶口升起来。那人听到脚步，抬起头，像是已经等了很久。\n\n“你来了。”她说。\n\n林舟把那封信放在桌上。一时间，他不知道应该先解释为什么迟了三年，还是先问一问，这里的书是否还和从前一样。\n\n她没有追问，只把一杯热茶推到他面前。\n\n“先坐一会儿吧。故事总得从坐下来开始。”\n\n第二卷 来信\n\n第二章 留白的那一页\n\n书屋比想象中安静。窗边的书架上，有旅行日记，也有无名的诗集。每本书都夹着一张细长的纸条，上面写着不同的日期。\n\n“这些日期是什么意思？”林舟问。\n\n“有人把书放下的那一天。”她说，“也可能是有人重新翻开它的那一天。”\n\n他取下一本蓝色封面的书。书页间夹着一片干燥的叶子，叶脉在晨光里显得格外清晰。翻到最后，是整整一页空白。\n\n林舟想起包里那本没有写完的笔记。他曾经以为，只有把所有空白填满，一个故事才算完整。可是在这里，留白似乎也有自己的位置。\n\n窗外的雾慢慢散了，远处的山露出轮廓。茶已经温了，屋里却没有人催促他离开。\n\n他拿出笔，在自己的笔记上写下一行字：\n\n“今天，我终于读到了下一页。”\n\n——示例结束。你可以试试目录、搜索、书签、笔记和阅读设置；上传自己的小说后，也会使用同一个阅读器。`;
serialManager=initSerialManager({api,toast,loadShelf,openBook});
$('refresh-serial').onclick=event=>task(event.currentTarget,async()=>{if(current?.format!=='serial')return;const id=current.id,position=currentPosition(),reading=await api(`/api/serials?id=${id}`);if(current?.id!==id)return;const changed=reading.version!==current.serialVersion;chapters=serialReading(reading);current.serialVersion=reading.version;current.title=reading.item.title;$('reading-title').textContent=current.title;showChapter(restoredChapter(chapters,position),Number(position.ratio)||0);if(!$('toc-sidebar').hidden)renderToc();toast(changed?'已加载最新发布内容，继续从原位置阅读':'已经是最新发布版本');});
applySettings(); loadShelf();
