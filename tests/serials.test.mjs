import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {webcrypto} from 'node:crypto';
import {SqliteDatabase} from '../scripts/sqlite-local.mjs';
import {sign} from '../functions/_lib.js';
import * as serials from '../functions/api/serials.js';
import * as books from '../functions/api/books.js';
import {serialReading} from '../reader/serial-data.js';
import {restoredChapter} from '../reader/text.js';
globalThis.crypto ??= webcrypto;

async function fixture() {
  const directory=mkdtempSync(path.join(os.tmpdir(),'serial-tests-'));
  const env={SITE_DB:new SqliteDatabase(path.join(directory,'library.sqlite')),SESSION_SECRET:'serial-tests-secret'};
  const cookie=`sl_session=${await sign('admin',env)}`;
  function request(route,method='GET',data=null,admin=false,origin='https://reader.example'){
    return new Request(`https://reader.example/api/${route}`,{method,headers:{origin,...(admin?{cookie}:{}),...(data && !(data instanceof FormData)?{'content-type':'application/json'}:{})},...(data?{body:data instanceof FormData?data:JSON.stringify(data)}:{})});
  }
  return {env,request,clean:()=>rmSync(directory,{recursive:true,force:true}),
    post:async(data,admin=true,origin)=>serials.onRequestPost({env,request:request('serials','POST',data,admin,origin)}),
    get:async(query='',admin=false)=>serials.onRequestGet({env,request:request(`serials${query}`,'GET',null,admin)})};
}

test('serial drafts never leak; publishing, revision conflicts, ordering and withdrawal preserve chapter IDs',async()=>{
  const f=await fixture();try{
    assert.equal((await f.post({action:'create',title:'秘密作品'},false)).status,403);
    assert.equal((await f.post({action:'create',title:'秘密作品'},true,'https://elsewhere.example')).status,403);
    const created=await(await f.post({action:'create',title:'连载作品',author:'作者'})).json();const id=created.id;
    assert.match(id,/^[a-f0-9]{64}$/);
    const list=async()=> (await(await books.onRequestGet({env:f.env,request:f.request('books')})).json()).items;
    assert.equal((await list()).length,0);
    assert.equal((await books.onRequestGet({env:f.env,request:f.request(`books?id=${id}`)})).status,404);
    assert.equal((await f.get(`?id=${id}&manage=1`)).status,403);
    let version=0;
    const save=async input=>{const response=await f.post({id,version,...input});assert.equal(response.status,200,JSON.stringify(await response.clone().json()));const result=await response.json();version=result.version;return result;};
    await save({action:'volume',title:'第一卷',sort_order:10});
    let admin=await(await f.get(`?id=${id}&manage=1`,true)).json();const volume=admin.volumes[0].id;
    const first=await save({action:'chapter',title:'第一章 草稿标题',content:'正文草稿不能泄漏',volume_id:volume,sort_order:10});
    assert.equal((await list()).length,0);assert.equal((await f.get(`?id=${id}`)).status,404);
    assert.equal((await f.get(`?id=${id}&chapter=${first.chapter_id}`)).status,403);
    let chapter=(await(await f.get(`?id=${id}&chapter=${first.chapter_id}`,true)).json()).chapter;
    await save({action:'chapter',chapter_id:chapter.id,revision:chapter.revision,title:'第一章 已发布',content:'读者可见的正文',volume_id:volume,sort_order:10,publish:true});
    let reading=await(await f.get(`?id=${id}`)).json();assert.equal(reading.chapters[0].content,'读者可见的正文');assert.equal((await list())[0].published_count,1);
    const publicVersion=reading.version;
    chapter=(await(await f.get(`?id=${id}&chapter=${first.chapter_id}`,true)).json()).chapter;
    await save({action:'chapter',chapter_id:chapter.id,revision:chapter.revision,title:'未公开的新标题',content:'未公开的修订内容',volume_id:volume,sort_order:10});
    reading=await(await f.get(`?id=${id}`)).json();assert.equal(reading.version,publicVersion);assert.equal(reading.chapters[0].title,'第一章 已发布');assert.equal(reading.chapters[0].content,'读者可见的正文');
    const downloaded=await books.onRequestGet({env:f.env,request:f.request(`books?id=${id}&file=1`)});assert.doesNotMatch(await downloaded.text(),/未公开/);
    admin=await(await f.get(`?id=${id}&manage=1`,true)).json();assert.equal(admin.chapters[0].dirty,1);
    assert.equal((await f.post({action:'chapter',id,version,chapter_id:chapter.id,revision:chapter.revision,title:'过期覆盖',content:'不该被保存',sort_order:10})).status,409);
    const second=await save({action:'chapter',title:'第二章 新章',content:'新的公开章节',volume_id:volume,sort_order:20,publish:true});
    let parsed=serialReading(await(await f.get(`?id=${id}`)).json());const position={chapter:1,chapterId:second.chapter_id,ratio:.4,layoutVersion:2};
    const c2=(await(await f.get(`?id=${id}&chapter=${second.chapter_id}`,true)).json()).chapter;
    await save({action:'chapter',chapter_id:c2.id,revision:c2.revision,title:c2.title,content:c2.content,volume_id:volume,sort_order:5,publish:true});
    parsed=serialReading(await(await f.get(`?id=${id}`)).json());assert.equal(restoredChapter(parsed,position),0);assert.equal(parsed[0].id,second.chapter_id);
    const c1=(await(await f.get(`?id=${id}&chapter=${first.chapter_id}`,true)).json()).chapter;
    await save({action:'unpublish',chapter_id:c1.id,revision:c1.revision});
    reading=await(await f.get(`?id=${id}`)).json();assert.equal(reading.chapters.length,1);assert.equal(reading.chapters[0].id,second.chapter_id);
    // The same version may be used only once, even by concurrent valid requests.
    const results=await Promise.all([1,2].map(n=>f.post({action:'chapter',id,version,title:`并发草稿${n}`,content:'正文',sort_order:50+n})));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    admin=await(await f.get(`?id=${id}&manage=1`,true)).json();assert.equal(admin.chapters.length,3);
    assert.equal((await f.post({action:'volume',id,version:admin.version,title:'非法排序',sort_order:-1})).status,400);
    assert.equal((await f.post({action:'chapter',id,version:admin.version,title:'空正文',content:'',publish:true})).status,400);
    assert.equal((await f.post({action:'chapter',id,version:admin.version,title:'外来卷',content:'正文',volume_id:'not-this-work'})).status,400);
  }finally{f.clean();}
});

test('converting a TXT keeps its book ID, original file, volumes and existing reading positions',async()=>{
  const f=await fixture();try{
    const original='第一卷 山间\n第一章 出发\n这里是第一章正文。\n第二卷 远方\n第一章 归途\n这里是第二卷正文。';
    const form=new FormData();form.set('file',new Blob([original]),'原作品.txt');form.set('title','原作品');
    const response=await books.onRequestPost({env:f.env,request:f.request('books','POST',form,true)});assert.equal(response.status,201);const {id}=await response.json();
    const converted=await f.post({action:'convert',id});assert.equal(converted.status,200);assert.equal((await converted.json()).id,id);
    let reading=await(await f.get(`?id=${id}`)).json();assert.equal(reading.volumes.length,2);assert.equal(reading.chapters.length,2);
    assert.equal(reading.chapters[0].title,'第一章 出发');assert.equal(reading.chapters[0].content,'这里是第一章正文。');
    const parsed=serialReading(reading);assert.equal(restoredChapter(parsed,{chapter:1,layoutVersion:2}),1);assert.equal(restoredChapter(parsed,{chapter:3}),1);
    const saved={chapter:1,chapterId:parsed[1].id,ratio:.6,layoutVersion:2};
    const result=await f.post({action:'chapter',id,version:0,title:'第二章 续写',content:'第三章正文。',volume_id:reading.volumes[1].id,sort_order:40,publish:true});assert.equal(result.status,200);
    reading=await(await f.get(`?id=${id}`)).json();assert.equal(restoredChapter(serialReading(reading),saved),1);assert.equal(reading.chapters.length,3);
    const item=await(await books.onRequestGet({env:f.env,request:f.request(`books?id=${id}`)})).json();assert.equal(item.item.format,'serial');assert.equal(item.item.id,id);
    const chunks=await f.env.SITE_DB.prepare('SELECT data FROM reader_chunks WHERE book_id = ? ORDER BY part').bind(id).all();assert.equal(Buffer.from(chunks.results.map(r=>r.data).join(''),'base64').toString(),original);
    assert.equal((await f.post({action:'convert',id})).status,400);
  }finally{f.clean();}
});
