export function initSerialManager({ api, toast, loadShelf, openBook }) {
  const $=id=>document.getElementById(id);
  const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let work=null, editing=null, revision=null, dirty=false, busy=false, backupTimer;
  const editor=$('chapter-form'), volumeForm=$('volume-form');
  const post=input=>api('/api/serials',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)});
  const backupKey=()=>`sl-serial-draft:${work.item.id}:${editing || 'new'}`;
  const values=()=>Object.fromEntries(new FormData(editor));
  function storeLocal() {
    if(!work || !dirty)return;
    try{localStorage.setItem(backupKey(),JSON.stringify({values:values(),revision,time:Date.now()}));}catch{toast('本机暂存失败，请及时保存云端草稿');}
  }
  function leaveEditor(){storeLocal();if(!dirty)return true;if(!confirm('当前修改已暂存在本机，但尚未保存到云端。要切换编辑内容吗？'))return false;dirty=false;return true;}
  async function run(action) {
    if(busy)return;busy=true;
    const buttons=[...$('upload-area').querySelectorAll('button')], states=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);
    try{await action();}catch(error){toast(error.message || '保存失败，请重试');}
    finally{busy=false;buttons.forEach((b,i)=>{if(b.isConnected)b.disabled=states[i];});}
  }
  function tabs(kind){$('file-import').hidden=kind!=='file';$('serial-create').hidden=kind!=='serial';$('serial-studio').hidden=true;$('serial-tab').classList.toggle('primary',kind==='serial');$('file-tab').classList.toggle('primary',kind==='file');}
  function counts(){const count=editor.elements.content.value.replace(/\s/g,'').length;$('chapter-word-count').textContent=`${count.toLocaleString()} 字`;$('chapter-save-state').textContent=dirty?'有修改 · 本机暂存中':editing?'已保存到云端':'尚未保存到云端';}
  function render() {
    $('studio-title').textContent=work.item.title;
    const published=work.chapters.filter(c=>c.published_at).length;
    $('studio-summary').textContent=`${work.volumes.length} 卷 · ${work.chapters.length} 章 · ${published} 章已发布 · ${work.chapters.length-published} 章未发布 · ${work.chapters.filter(c=>c.dirty).length} 章有修改待发布`;
    const selected=editor.elements.volume_id.value;
    $('chapter-volume').innerHTML='<option value="">未分卷</option>'+work.volumes.map(v=>`<option value="${v.id}">${esc(v.title)}</option>`).join('');
    editor.elements.volume_id.value=selected;
    const volumeId=volumeForm.elements.volume_id.value;
    $('volume-edit').innerHTML='<option value="">新增卷</option>'+work.volumes.map(v=>`<option value="${v.id}">${esc(v.title)}</option>`).join('');
    volumeForm.elements.volume_id.value=volumeId;
    const groups=[{id:null,title:'未分卷'},...work.volumes];
    $('studio-chapters').innerHTML=groups.map(v=>{
      const chapters=work.chapters.filter(c=>(c.volume_id || null)===v.id);
      if(!chapters.length && !v.id)return '';
      return `<div class="studio-volume"><h4>${esc(v.title)}</h4>${chapters.map(c=>`<button type="button" data-chapter="${c.id}" ${c.id===editing?'aria-current="true"':''}><b>${esc(c.title)}</b><small>${c.published_at ? c.dirty ? '已发布 · 有草稿修改':'已发布' : '草稿 · 仅自己可见'} · ${Number(c.chars).toLocaleString()} 字</small></button>`).join('') || '<p class="muted">这一卷还没有章节。</p>'}</div>`;
    }).join('') || '<p class="muted">先新增一个卷，或直接写第一章。</p>';
    $('studio-chapters').querySelectorAll('[data-chapter]').forEach(button=>button.onclick=()=>{if(!busy && leaveEditor())run(()=>edit(button.dataset.chapter));});
  }
  async function refresh(){work=await api(`/api/serials?id=${work.item.id}&manage=1`);render();}
  function recovery(){let backup=null;try{backup=JSON.parse(localStorage.getItem(backupKey()));}catch{}$('studio-recovery').hidden=!backup;
    $('recover-draft').onclick=()=>{if(!backup?.values)return;for(const name of ['title','content','volume_id','sort_order'])editor.elements[name].value=backup.values[name] || '';dirty=true;counts();$('studio-recovery').hidden=true;storeLocal();toast('已恢复到编辑器，请核对后保存草稿');};
  }
  async function edit(id=null) {
    clearTimeout(backupTimer);editing=id;dirty=false;revision=null;editor.reset();$('studio-preview-box').hidden=true;
    if(id){const data=await api(`/api/serials?id=${work.item.id}&chapter=${id}`);revision=data.chapter.revision;for(const name of ['title','content','volume_id','sort_order'])editor.elements[name].value=data.chapter[name] ?? '';$('chapter-heading').textContent='编辑章节';$('chapter-unpublish').hidden=!data.chapter.published_at;}
    else{$('chapter-heading').textContent='新章节';$('chapter-unpublish').hidden=true;editor.elements.volume_id.value=work.volumes.at(-1)?.id || '';}
    render();counts();recovery();
  }
  async function open(id){if(work && !leaveEditor())return;$('admin').hidden=false;work=await api(`/api/serials?id=${id}&manage=1`);tabs('serial');$('serial-create').hidden=true;$('serial-studio').hidden=false;volumeForm.reset();volumeForm.elements.sort_order.value=Math.max(0,...work.volumes.map(v=>v.sort_order))+10;await edit();$('serial-studio').scrollIntoView({behavior:'smooth',block:'start'});}
  async function convert(item){if(!confirm('将这本 TXT 转为可追加章节的连载，保留原作品链接、原文件和阅读记录。现有内容会作为已发布章节导入。是否继续？'))return;await post({action:'convert',id:item.id});await loadShelf();await open(item.id);toast('已转为连载，可继续追加章节');}
  $('serial-tab').onclick=()=>{if(leaveEditor())tabs('serial');};$('file-tab').onclick=()=>{if(leaveEditor())tabs('file');};
  $('serial-create').onsubmit=event=>{event.preventDefault();run(async()=>{const data=await post({action:'create',...Object.fromEntries(new FormData(event.target))});event.target.reset();await loadShelf();await open(data.id);toast('作品已创建；发布首章后会出现在公开书架');});};
  volumeForm.onsubmit=event=>{event.preventDefault();run(async()=>{const input=Object.fromEntries(new FormData(volumeForm));await post({action:'volume',id:work.item.id,version:work.version,...input,sort_order:Number(input.sort_order)});await refresh();volumeForm.reset();volumeForm.elements.sort_order.value=Math.max(0,...work.volumes.map(v=>v.sort_order))+10;toast('卷信息已保存');});};
  $('volume-edit').onchange=()=>{const item=work.volumes.find(v=>v.id===volumeForm.elements.volume_id.value);volumeForm.elements.title.value=item?.title || '';volumeForm.elements.sort_order.value=item?.sort_order ?? Math.max(0,...work.volumes.map(v=>v.sort_order))+10;};
  editor.oninput=()=>{dirty=true;counts();clearTimeout(backupTimer);backupTimer=setTimeout(storeLocal,350);};
  editor.onsubmit=event=>{event.preventDefault();const publish=event.submitter?.value==='publish';const input=values();const key=backupKey();run(async()=>{
    const result=await post({action:'chapter',id:work.item.id,version:work.version,chapter_id:editing,revision,publish,...input});
    dirty=false;clearTimeout(backupTimer);try{localStorage.removeItem(key);}catch{}
    await refresh();await edit(result.chapter_id);await loadShelf();toast(publish?'章节已发布，读者刷新或检查更新后可见':'草稿已保存到云端，读者看到的内容不会改变');
  });};
  $('chapter-unpublish').onclick=()=>{if(!confirm('撤回后，读者将无法阅读这一章；内容保留为草稿，可以重新发布。是否继续？'))return;storeLocal();run(async()=>{await post({action:'unpublish',id:work.item.id,version:work.version,chapter_id:editing,revision});dirty=false;await refresh();await edit(editing);await loadShelf();toast('已撤回为草稿，内容仍保留');});};
  $('chapter-new').onclick=()=>{if(leaveEditor())run(()=>edit());};
  $('chapter-preview').onclick=()=>{$('preview-chapter-title').textContent=editor.elements.title.value || '未命名章节';$('preview-chapter-body').textContent=editor.elements.content.value;$('studio-preview-box').hidden=false;$('studio-preview-box').scrollIntoView({behavior:'smooth',block:'start'});};
  $('studio-refresh').onclick=()=>run(async()=>{storeLocal();await refresh();if(editing && !dirty)await edit(editing);toast('目录已刷新，编辑器里的未保存正文保留不变');});
  $('studio-close').onclick=()=>{if(leaveEditor())tabs('serial');};
  $('studio-link').onclick=()=>run(async()=>{await navigator.clipboard.writeText(`${location.origin}/reader/?book=${work.item.id}`);toast('作品链接已复制，首章发布后访客即可阅读');});
  $('studio-read').onclick=()=>openBook(work.item);
  window.addEventListener('beforeunload',event=>{if(dirty){storeLocal();event.preventDefault();event.returnValue='';}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)storeLocal();});
  return {open:id=>run(()=>open(id)),convert:item=>run(()=>convert(item)),close:()=>{storeLocal();tabs('serial');}};
}
