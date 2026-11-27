import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { webcrypto } from 'node:crypto';
import { decodeNovel, splitChapters, searchChapters } from '../reader/text.js';
import { SqliteDatabase } from '../scripts/sqlite-local.mjs';
import { sign } from '../functions/_lib.js';
import { onRequestGet, onRequestPost, onRequestPatch } from '../functions/api/books.js';
globalThis.crypto ??= webcrypto;

test('TXT decoding supports UTF-8, GBK, UTF-16 and preserves Chinese paragraphs',()=>{
  assert.equal(decodeNovel(new TextEncoder().encode('第一章 窗前\n你好')), '第一章 窗前\n你好');
  assert.equal(decodeNovel(Uint8Array.from([0xc4,0xe3,0xba,0xc3])), '你好');
  const u16=Buffer.from('你好','utf16le');assert.equal(decodeNovel(Buffer.concat([Buffer.from([255,254]),u16])),'你好');
  assert.equal(decodeNovel(Buffer.from([254,255,0x4f,0x60,0x59,0x7d])),'你好');
});
test('chapter recognition, fallback splitting and searching preserve all original text',()=>{
  const source='序章\n开始。\n第一章 风起\n海风来了。\n第二章 回家\n海风又来了。';
  const chapters=splitChapters(source);assert.equal(chapters.length,3);assert.equal(chapters[1].title,'第一章 风起');
  const found=searchChapters(chapters,'海风');assert.deepEqual(found.map(x=>x.chapter),[1,2]);
  assert.equal(searchChapters(chapters,'不存在').length,0);assert.equal(searchChapters(chapters,'').length,0);
  const long=Array.from({length:1000},(_,i)=>`第 ${i} 行普通正文。${'文字'.repeat(50)}`).join('\n');
  const parts=splitChapters(long);assert.ok(parts.length>3);assert.equal(parts.map(p=>p.content).join('\n'),long);
  assert.equal(splitChapters('Chapter 1\nhello\nChapter 2\nworld').length,2);
});
test('public library enforces admin uploads, atomic chunk storage, duplicate prevention and reversible unpublishing',async()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'reader-test-'));
  try{
    const env={SITE_DB:new SqliteDatabase(path.join(dir,'books.sqlite')),SESSION_SECRET:'test-reader-secret'};
    const cookie=`sl_session=${await sign('admin',env)}`;
    function req(method,url,body,logged=true,origin='https://test.example'){
      const headers={origin,...(logged?{cookie}:{})};if(body&&!(body instanceof FormData))headers['content-type']='application/json';
      return new Request(`https://test.example/api/books${url}`,{method,headers,...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});
    }
    function upload(bytes,name='小说.txt'){const form=new FormData();form.set('file',new Blob([bytes]),name);form.set('title','公开小说');return form;}
    const text=new TextEncoder().encode('第一章 测试\n'+'正文内容'.repeat(50000));
    let response=await onRequestPost({env,request:req('POST','',upload(text),false)});assert.equal(response.status,403);
    response=await onRequestPost({env,request:req('POST','',upload(text),true,'https://evil.example')});assert.equal(response.status,403);
    response=await onRequestPost({env,request:req('POST','',upload(text))});assert.equal(response.status,201);const {id}=await response.json();
    let result=await(await onRequestGet({env,request:req('GET','',null,false)})).json();assert.equal(result.items.length,1);assert.equal(result.admin,false);
    response=await onRequestGet({env,request:req('GET',`?id=${id}&file=1`,null,false)});assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(new Uint8Array(await response.arrayBuffer()),text);
    response=await onRequestPost({env,request:req('POST','',upload(text))});assert.equal(response.status,409);
    response=await onRequestPost({env,request:req('POST','',upload(text,'bad.epub'))});assert.equal(response.status,400);
    response=await onRequestPost({env,request:req('POST','',upload(text,'bad.html'))});assert.equal(response.status,400);
    response=await onRequestPost({env,request:req('POST','',upload(new Uint8Array(10*1024*1024+1)))});assert.equal(response.status,413);
    response=await onRequestPatch({env,request:req('PATCH','',{id,archived:true},false)});assert.equal(response.status,403);
    response=await onRequestPatch({env,request:req('PATCH','',{id,title:'修改后的书名',archived:true})});assert.equal(response.status,200);
    result=await(await onRequestGet({env,request:req('GET','',null,false)})).json();assert.equal(result.items.length,0);
    assert.equal((await onRequestGet({env,request:req('GET',`?id=${id}&file=1`,null,false)})).status,404);
    result=await(await onRequestGet({env,request:req('GET','')})).json();assert.equal(result.items[0].title,'修改后的书名');
    await onRequestPatch({env,request:req('PATCH','',{id,archived:false})});
    assert.equal((await onRequestGet({env,request:req('GET',`?id=${id}&file=1`,null,false)})).status,200);
    // Force a failed transaction: neither orphan chunks nor a visible partial book may survive.
    const database=env.SITE_DB;
    await assert.rejects(database.batch([database.prepare("INSERT INTO reader_books (id,title,format,size) VALUES ('atomic','failed','txt',3)"),database.prepare("INSERT INTO nonexistent VALUES ('failure')")]));
    assert.equal(await database.prepare("SELECT id FROM reader_books WHERE id = 'atomic'").first(),null);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
