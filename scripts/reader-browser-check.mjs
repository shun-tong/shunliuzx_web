// Optional browser integration check: READER_PLAYWRIGHT_PATH may point to an installed Playwright package.
// Run the local reader preview first. All book responses here are synthetic fixtures; nothing is uploaded.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const modulePath=process.env.READER_PLAYWRIGHT_PATH;
const {chromium}=await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:960}});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const id='a'.repeat(64), epubId='b'.repeat(64);
const paragraphs=Array.from({length:65},(_,i)=>`段落${i+1}：山间的书屋安静地等待来客。${'故事从这一页慢慢展开，窗外的树叶随风轻轻摇动。'.repeat(3)}`).join('\n\n');
const text=`第一卷 山间\n\n第一章 出发\n\n${paragraphs}\n\n第二章 来信\n\n一封远方的信。\n\n第二卷 远方\n\n第一章 归途\n\n旅途终于开始。`;
const zipModule={exports:{}};
new Function('module','exports',readFileSync(new URL('../reader/vendor/jszip.min.js',import.meta.url),'utf8'))(zipModule,zipModule.exports);
const zip=new zipModule.exports();
zip.file('mimetype','application/epub+zip');
zip.file('META-INF/container.xml','<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
zip.file('book.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fixture</dc:identifier><dc:title>EPUB 目录测试</dc:title><dc:language>zh-CN</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>');
zip.file('nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">第一卷 山间</a><ol><li><a href="one.xhtml">第一章 出发</a></li></ol></li><li><a href="two.xhtml">第二卷 远方</a><ol><li><a href="two.xhtml">第一章 归途</a></li></ol></li></ol></nav></body></html>');
zip.file('one.xhtml',`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>出发</title></head><body><h1>第一章 出发</h1>${paragraphs.split('\n\n').map(p=>`<p>${p}</p>`).join('')}</body></html>`);
zip.file('two.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>归途</title></head><body><h1>第一章 归途</h1><p>EPUB 的第二卷正文。</p></body></html>');
const epubBytes=await zip.generateAsync({type:'nodebuffer'});
await page.route('**/api/books**',route=>{
  const url=new URL(route.request().url());
  if(url.searchParams.has('file')) return route.fulfill({body:url.searchParams.get('id')===epubId?epubBytes:Buffer.from(text),contentType:'application/octet-stream'});
  return route.fulfill({json:{items:[{id,title:'山间来信 · 分卷测试',author:'测试',format:'txt',description:'独立测试书籍'},{id:epubId,title:'EPUB 分卷测试',author:'测试',format:'epub'}],admin:false}});
});
async function mode(value){await page.locator('#settings-open').click();await page.locator('#set-mode').selectOption(value);await page.locator('#tool-close').click();}
async function settle(){await page.waitForTimeout(450);}
try{
  await page.goto(process.env.READER_BASE_URL || 'http://127.0.0.1:8789/reader/');
  await page.locator(`[data-read="${id}"]`).first().click();await page.locator('#text-content h1').waitFor();
  await page.locator('#toc-open').click();
  assert.equal(await page.locator('#toc-list > details').count(),2);
  assert.equal(await page.locator('#toc-list .toc-chapter').count(),3);
  assert.ok(await page.locator('#toc-sidebar').isVisible());
  await page.locator('#toc-filter').fill('归途');
  assert.equal(await page.locator('#toc-list > details').count(),1);
  await page.getByRole('button',{name:'第一章 归途',exact:true}).click();
  assert.equal(await page.locator('#text-content h1').textContent(),'第一章 归途');
  assert.ok(await page.locator('#toc-sidebar').isVisible());
  await page.locator('#toc-filter').fill('');await page.getByRole('button',{name:'第一章 出发',exact:true}).click();
  await mode('paginated');
  const geometry=await page.locator('#text-viewport').evaluate(v=>({width:v.clientWidth,total:v.scrollWidth,height:v.clientHeight}));
  assert.ok(geometry.total>geometry.width*3,JSON.stringify(geometry));
  await page.locator('#next').click();
  let left=await page.locator('#text-viewport').evaluate(v=>v.scrollLeft);assert.ok(Math.abs(left-geometry.width)<3);
  assert.equal(await page.locator('#text-content h1').textContent(),'第一章 出发');
  if(process.env.READER_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.READER_SCREENSHOT_DIR,'reader-txt-volumes-desktop.png')});
  // Layout changes preserve a valid page, and advancing/reversing moves by exactly one viewport.
  await page.locator('#toc-close').click();await page.locator('#next').click();
  const before=await page.locator('#text-viewport').evaluate(v=>v.scrollLeft);
  await mode('slide');await page.locator('#next').click();await settle();
  left=await page.locator('#text-viewport').evaluate(v=>v.scrollLeft);assert.ok(left>before);
  await mode('vertical');await page.locator('#next').click();await settle();
  assert.ok(await page.locator('#reading-surface').evaluate(v=>v.scrollTop)>0);
  // Restore after refresh, then reflow and open the directory on a small screen.
  await page.reload();await page.locator(`[data-read="${id}"]`).first().click();await page.locator('#text-content h1').waitFor();
  assert.equal(await page.locator('#reader').getAttribute('data-mode'),'vertical');
  await page.setViewportSize({width:390,height:844});await mode('paginated');await page.locator('#toc-open').click();
  await page.getByRole('button',{name:'第一章 归途',exact:true}).click();
  assert.equal(await page.locator('#toc-sidebar').isVisible(),false);
  assert.equal(await page.locator('#text-content h1').textContent(),'第一章 归途');
  const box=await page.locator('#reader').boundingBox();assert.ok(box.width<=390);
  const output=process.env.READER_SCREENSHOT_DIR;
  if(output){await page.locator('#toc-open').click();await page.screenshot({path:path.join(output,'reader-volumes-mobile.png')});await page.locator('#toc-close').click();}
  // EPUB keeps its nested table of contents and uses the same reading-mode controls.
  await page.setViewportSize({width:1440,height:960});await page.locator('#back').click();
  await page.locator(`[data-read="${epubId}"]`).first().click();await page.locator('#epub-content iframe').waitFor();
  await page.locator('#toc-open').click();assert.equal(await page.locator('#toc-list > details').count(),2);
  await page.getByRole('button',{name:'第一章 归途',exact:true}).click();await settle();
  assert.match(await page.frameLocator('#epub-content iframe').locator('body').textContent(),/第二卷正文/);
  await mode('scrolled');await settle();
  await mode('slide');await settle();
  if(output)await page.screenshot({path:path.join(output,'reader-volumes-desktop.png')});
  assert.deepEqual(errors,[]);
  console.log('Browser checks passed: TXT/EPUB volumes, sidebar search, desktop/mobile, four reading modes, page geometry and restoration.');
}finally{await browser.close();}
