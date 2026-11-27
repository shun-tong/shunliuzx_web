// Local-only author/reader integration test. Never run against the production website.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {webcrypto} from 'node:crypto';
import {sign} from '../functions/_lib.js';
globalThis.crypto ??= webcrypto;
const {chromium}=await import(process.env.READER_PLAYWRIGHT_PATH?pathToFileURL(process.env.READER_PLAYWRIGHT_PATH).href:'playwright');
const base=process.env.READER_BASE_URL || 'http://127.0.0.1:8790/reader/';
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw new Error('Author smoke checks are restricted to localhost');
const browser=await chromium.launch({channel:'msedge',headless:true});
const authorContext=await browser.newContext({viewport:{width:1440,height:1080}});
await authorContext.addCookies([{name:'sl_session',value:await sign('admin',{SESSION_SECRET:'reader-local-development-secret'}),domain:new URL(base).hostname,path:'/',httpOnly:true,sameSite:'Lax'}]);
const author=await authorContext.newPage(),readerContext=await browser.newContext(),reader=await readerContext.newPage();
const errors=[];for(const page of [author,reader])page.on('pageerror',e=>errors.push(e.message));
author.on('dialog',dialog=>dialog.accept());
const title=`连载联调示例 ${Date.now()}`;
async function saved(message){await author.locator('#notice').filter({hasText:message}).waitFor();await author.locator('#chapter-form button[value="draft"]').waitFor({state:'visible'});}
async function publish(){await author.locator('#chapter-form button[value="publish"]').click();await saved('章节已发布');}
try{
  await author.goto(base);await author.locator('#admin-toggle').click();await author.locator('#serial-create').waitFor();
  await author.locator('#serial-create input[name="title"]').fill(title);await author.locator('#serial-create input[name="author"]').fill('本地测试作者');await author.locator('#serial-create button').click();
  await author.locator('#studio-title').filter({hasText:title}).waitFor();
  const list=await(await author.request.get(new URL('/api/books',base).href)).json();const id=list.items.find(item=>item.title===title).id;
  const studioUrl=new URL(`/api/serials?id=${id}&manage=1`,base).href;
  assert.equal((await reader.request.get(studioUrl)).status(),403);
  await author.locator('.studio-sidebar details > summary').click();await author.locator('#volume-form input[name="title"]').fill('第一卷 山间');await author.locator('#volume-form button').click();await author.locator('#notice').filter({hasText:'卷信息已保存'}).waitFor();
  const volume=await author.locator('#chapter-volume option').nth(1).getAttribute('value');await author.locator('#chapter-volume').selectOption(volume);
  await author.locator('#chapter-form input[name="title"]').fill('第一章 初来');await author.locator('#chapter-body').fill('这里是已发布的第一章正文。\n\n故事从这里开始。');
  await author.locator('#chapter-form button[value="draft"]').click();await saved('草稿已保存');
  assert.equal((await reader.request.get(new URL(`/api/serials?id=${id}`,base).href)).status(),404);
  await publish();
  await reader.goto(new URL(`?book=${id}`,base).href);await reader.locator('#text-content h1').filter({hasText:'第一章 初来'}).waitFor();
  assert.match(await reader.locator('#text-content').textContent(),/已发布的第一章正文/);
  const position=await reader.evaluate(()=>JSON.parse(localStorage.getItem('sl-reader-v1')).books);
  const chapterId=position[id].position.chapterId;assert.ok(chapterId);
  // Saving revisions to an already public chapter must not change the reader's snapshot.
  await author.locator('#chapter-body').fill('这段秘密修订尚未发布。');await author.locator('#chapter-form button[value="draft"]').click();await saved('草稿已保存');
  let published=await(await reader.request.get(new URL(`/api/serials?id=${id}`,base).href)).json();assert.doesNotMatch(published.chapters[0].content,/秘密修订/);
  // The author can append and publish a second chapter without creating another book.
  await author.locator('#chapter-new').click();await author.locator('#chapter-form input[name="title"]').fill('第二章 新的来信');await author.locator('#chapter-body').fill('这里是刚刚发布的新章节。');await publish();
  await reader.locator('#refresh-serial').click();await reader.locator('#notice').filter({hasText:'已加载最新发布内容'}).waitFor();
  assert.equal(await reader.locator('#text-content h1').textContent(),'第一章 初来');
  assert.equal(await reader.evaluate(id=>JSON.parse(localStorage.getItem('sl-reader-v1')).books[id].position.chapterId,id),chapterId);
  await reader.locator('#next').click();assert.equal(await reader.locator('#text-content h1').textContent(),'第二章 新的来信');
  const shelf=await(await reader.request.get(new URL('/api/books',base).href)).json();assert.equal(shelf.items.filter(item=>item.id===id).length,1);assert.equal(shelf.items.find(item=>item.id===id).published_count,2);
  // Local crash recovery is explicitly separate from saving a cloud draft.
  await author.locator('#chapter-body').fill('这是还没点保存的本机修改。');await author.waitForTimeout(500);await author.reload();
  await author.locator('#admin-toggle').click();await author.locator(`[data-serial="${id}"]`).click();await author.getByRole('button',{name:/第二章 新的来信 已发布/}).click();
  await author.locator('#studio-recovery').waitFor();await author.locator('#recover-draft').click();assert.equal(await author.locator('#chapter-body').inputValue(),'这是还没点保存的本机修改。');
  await author.locator('#chapter-form button[value="draft"]').click();await saved('草稿已保存');
  const output=process.env.READER_SCREENSHOT_DIR;if(output){await author.locator('#serial-studio').screenshot({path:path.join(output,'reader-serial-studio.png')});await reader.locator('#toc-open').click();await reader.screenshot({path:path.join(output,'reader-serial-reading.png')});}
  // Studio must fit a narrow viewport too.
  await author.setViewportSize({width:390,height:844});assert.ok(await author.locator('#serial-studio').isVisible());assert.ok(await author.locator('body').evaluate(body=>body.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);console.log('Serial browser checks passed: create work/volume, cloud draft, publish, private revisions, append, stable URL/progress, local recovery and mobile studio.');
}finally{await browser.close();}
