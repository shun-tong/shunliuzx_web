import { db, json, missingDb, requireAdmin } from '../_lib.js';
import { BOOK_FIELDS, setupReader, publishedSerial } from '../_reader-store.js';
import { decodeNovel, splitChapters } from '../../reader/text.js';

export const MAX_CHAPTER_CHARS = 120000;
const MAX_WORK_CHARS = 5000000;
const safeText = (value, length) => Array.from(String(value ?? '').trim()).slice(0, length).join('');
const fail = (error, status=400) => json({ error }, { status });
const newId = () => crypto.randomUUID().replaceAll('-', '');
const timestamp = () => new Date().toISOString();
const chapterMeta = `id, volume_id, title, sort_order, revision, published_at, updated_at,
  length(content) AS chars, CASE WHEN published_at IS NOT NULL AND
  (title != published_title OR content != published_content OR coalesce(volume_id, '') != coalesce(published_volume_id, '') OR sort_order != published_order)
  THEN 1 ELSE 0 END AS dirty`;

async function workFor(database, id) {
  return database.prepare(`SELECT ${BOOK_FIELDS}, s.version, s.public_version, s.updated_at, s.published_updated_at
    FROM reader_books b JOIN reader_serials s ON s.book_id = b.id WHERE b.id = ? AND b.format = 'serial'`).bind(id).first();
}

export async function onRequestGet({ request, env }) {
  const database = db(env);
  if (!database) return missingDb();
  await setupReader(database);
  const url = new URL(request.url), id = url.searchParams.get('id');
  if (!id) return fail('请选择一本连载作品');
  const admin = await requireAdmin(request, env);
  const manage = url.searchParams.has('manage'), chapterId = url.searchParams.get('chapter');
  if ((manage || chapterId) && !admin) return fail('请先登录管理员账号', 403);
  const item = await workFor(database, id);
  if (!item || item.archived && !admin) return fail('找不到这部作品，或作品已下架', 404);
  if (chapterId) {
    const chapter = await database.prepare(`SELECT id, volume_id, title, content, sort_order, revision, published_at, updated_at FROM reader_chapters WHERE book_id = ? AND id = ?`).bind(id, chapterId).first();
    return chapter ? json({ chapter }) : fail('找不到这个章节', 404);
  }
  if (manage) {
    const { results:volumes } = await database.prepare('SELECT id, title, sort_order FROM reader_volumes WHERE book_id = ? ORDER BY sort_order, id').bind(id).all();
    const { results:chapters } = await database.prepare(`SELECT ${chapterMeta} FROM reader_chapters WHERE book_id = ? ORDER BY sort_order, id`).bind(id).all();
    return json({ item, version:item.version, volumes, chapters });
  }
  const reading = await publishedSerial(database, id);
  if (!reading.chapters.length) return fail('这部作品还没有已发布章节', 404);
  // Public responses include only published snapshots, never working draft titles or text.
  return json({ item:{ id:item.id, title:item.title, author:item.author, description:item.description, format:'serial' }, version:item.public_version, updated_at:item.published_updated_at, ...reading });
}

async function inputJSON(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('请求内容为空');
  const buffers=[];let length=0;
  while (true) {
    const item=await reader.read();if(item.done)break;
    length+=item.value.byteLength;
    if(length>600000){await reader.cancel();throw new Error('本次内容过长，请将长章节拆分后保存');}
    buffers.push(item.value);
  }
  return JSON.parse(await new Blob(buffers).text());
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return fail('不允许跨站修改', 403);
  if (!(await requireAdmin(request, env))) return fail('请先登录管理员账号', 403);
  const database = db(env);
  if (!database) return missingDb();
  let input;
  try { input=await inputJSON(request); } catch(error) { return fail(error instanceof SyntaxError ? '请求格式错误' : error.message); }
  if (!input || typeof input !== 'object') return fail('请求格式错误');
  await setupReader(database);
  if (input.action === 'create') {
    const title=safeText(input.title,120);if(!title)return fail('请填写作品名称');
    const id=newId()+newId(), now=timestamp();
    await database.batch([
      database.prepare("INSERT INTO reader_books (id,title,author,description,format,size) VALUES (?,?,?,?,'serial',0)").bind(id,title,safeText(input.author,100),safeText(input.description,2000)),
      database.prepare('INSERT INTO reader_serials (book_id,updated_at) VALUES (?,?)').bind(id,now)
    ]);
    return json({ ok:true, id, version:0 }, { status:201 });
  }
  if (input.action === 'convert') return convertText(database, input);
  const id=safeText(input.id,64), work=await workFor(database,id);
  if (!work) return fail('找不到这部连载作品',404);
  if (!Number.isInteger(input.version) || input.version !== work.version) return fail('其他页面已经更新了作品，请刷新目录后重试；未保存的正文仍保留在编辑器中',409);
  const now=timestamp(), statements=[];
  const guard='EXISTS (SELECT 1 FROM reader_serials WHERE book_id = ? AND version = ?)';
  let chapterId=null, published=false;
  if (input.action === 'volume') {
    const title=safeText(input.title,120);if(!title)return fail('请填写卷名');
    const order=Number(input.sort_order);
    if(!Number.isInteger(order)||order<0||order>100000)return fail('卷顺序应为 0–100000 的整数');
    const volumeId=input.volume_id || newId();
    if (input.volume_id) {
      if(!await database.prepare('SELECT id FROM reader_volumes WHERE id = ? AND book_id = ?').bind(volumeId,id).first())return fail('找不到这个卷',404);
      statements.push(database.prepare(`UPDATE reader_volumes SET title = ?, sort_order = ? WHERE id = ? AND book_id = ? AND ${guard}`).bind(title,order,volumeId,id,id,input.version));
    } else statements.push(database.prepare(`INSERT INTO reader_volumes (id,book_id,title,sort_order) SELECT ?,?,?,? WHERE ${guard}`).bind(volumeId,id,title,order,id,input.version));
    published=!!await database.prepare('SELECT id FROM reader_chapters WHERE book_id = ? AND published_volume_id = ? AND published_at IS NOT NULL LIMIT 1').bind(id,volumeId).first();
  } else if (input.action === 'chapter') {
    chapterId=input.chapter_id || newId();
    const existing=input.chapter_id ? await database.prepare('SELECT revision, published_at FROM reader_chapters WHERE id = ? AND book_id = ?').bind(chapterId,id).first() : null;
    if(input.chapter_id && !existing)return fail('找不到这个章节',404);
    if(existing && existing.revision !== input.revision)return fail('此章节已在其他页面修改，请重新打开章节后再保存；本机未保存内容仍可恢复',409);
    const title=safeText(input.title,120), content=String(input.content ?? '').replace(/\r\n?/g,'\n');
    if(!title)return fail('请填写章节标题');
    if(content.length>MAX_CHAPTER_CHARS)return fail('单章最多 12 万字，请拆成多个章节');
    if(input.publish && !content.trim())return fail('正文为空，不能发布；可以先保存草稿');
    const volume=input.volume_id || null;
    if(volume && !await database.prepare('SELECT id FROM reader_volumes WHERE id = ? AND book_id = ?').bind(volume,id).first())return fail('请选择本作品的卷');
    let order=Number(input.sort_order);
    if(input.sort_order === '' || input.sort_order == null)order=Number((await database.prepare('SELECT max(sort_order) AS n FROM reader_chapters WHERE book_id = ?').bind(id).first())?.n || 0)+10;
    if(!Number.isInteger(order)||order<0||order>100000)return fail('章节顺序应为 0–100000 的整数');
    const size=await database.prepare(`SELECT coalesce(sum(CASE WHEN id = ? THEN 0 ELSE length(content) END),0) AS n FROM reader_chapters WHERE book_id = ?`).bind(chapterId,id).first();
    if(Number(size.n)+content.length>MAX_WORK_CHARS)return fail('单部作品目前最多 500 万字');
    if(existing)statements.push(database.prepare(`UPDATE reader_chapters SET title=?, content=?, volume_id=?, sort_order=?, revision=revision+1, updated_at=? WHERE id=? AND book_id=? AND ${guard}`).bind(title,content,volume,order,now,chapterId,id,id,input.version));
    else statements.push(database.prepare(`INSERT INTO reader_chapters (id,book_id,title,content,volume_id,sort_order,updated_at) SELECT ?,?,?,?,?,?,? WHERE ${guard}`).bind(chapterId,id,title,content,volume,order,now,id,input.version));
    if(input.publish){published=true;statements.push(database.prepare(`UPDATE reader_chapters SET published_title=title, published_content=content, published_volume_id=volume_id, published_order=sort_order, published_at=? WHERE id=? AND book_id=? AND ${guard}`).bind(now,chapterId,id,id,input.version));}
  } else if(input.action === 'unpublish') {
    chapterId=safeText(input.chapter_id,32);
    const chapter=await database.prepare('SELECT id, revision FROM reader_chapters WHERE id = ? AND book_id = ?').bind(chapterId,id).first();
    if(!chapter)return fail('找不到这个章节',404);
    if(chapter.revision!==input.revision)return fail('此章节已修改，请重新打开后重试',409);
    published=true;
    statements.push(database.prepare(`UPDATE reader_chapters SET published_at=NULL, revision=revision+1, updated_at=? WHERE id=? AND book_id=? AND ${guard}`).bind(now,chapterId,id,id,input.version));
  } else return fail('不支持的操作');
  statements.push(database.prepare(`UPDATE reader_serials SET version=version+1, updated_at=?, public_version=public_version+?, published_updated_at=CASE WHEN ? = 1 THEN ? ELSE published_updated_at END WHERE book_id=? AND version=?`).bind(now,published?1:0,published?1:0,now,id,input.version));
  const results=await database.batch(statements);
  if(!results.at(-1)?.meta?.changes)return fail('作品刚刚被其他页面更新，请刷新目录后重试',409);
  return json({ ok:true, id, chapter_id:chapterId, version:input.version+1 });
}

async function convertText(database,input) {
  const id=safeText(input.id,64), item=await database.prepare(`SELECT ${BOOK_FIELDS} FROM reader_books WHERE id=?`).bind(id).first();
  if(!item || item.format!=='txt')return fail('只有 TXT 文件作品可以直接转换；EPUB 可保留原文件，另建连载作品');
  const {results}=await database.prepare('SELECT data FROM reader_chunks WHERE book_id=? ORDER BY part').bind(id).all();
  const bytes=new Uint8Array(item.size);let offset=0;
  for(const row of results){const raw=atob(row.data);if(offset+raw.length>bytes.length)return fail('原文件不完整，请先检查文件');for(let i=0;i<raw.length;i++)bytes[offset++]=raw.charCodeAt(i);}
  if(offset!==bytes.length)return fail('原文件不完整，请先检查文件');
  const source=decodeNovel(bytes);if(source.length>MAX_WORK_CHARS)return fail('单部连载作品目前最多 500 万字');
  const chapters=splitChapters(source), volumes=[], volumeMap=new Map(), now=timestamp();
  const rows=chapters.map((chapter,index)=>{
    if(chapter.volume && !volumeMap.has(chapter.volume.id)){const volume={id:newId(),title:chapter.volume.title,sort_order:volumes.length*10};volumes.push(volume);volumeMap.set(chapter.volume.id,volume.id);}
    const lines=chapter.content.split('\n');if(lines[0]?.trim()===chapter.title)lines.shift();
    return{id:newId(),title:chapter.title,content:lines.join('\n').trim(),volume_id:chapter.volume?volumeMap.get(chapter.volume.id):null,sort_order:index*10,source_index:index,source_legacy_index:chapter.legacyIndex};
  });
  if(rows.some(chapter=>chapter.content.length>MAX_CHAPTER_CHARS))return fail('原文件有超长章节，请先将单章拆分至 12 万字以内');
  const guard="EXISTS (SELECT 1 FROM reader_books WHERE id = ? AND format = 'txt')";
  const statements=[database.prepare(`INSERT INTO reader_serials (book_id,version,public_version,updated_at,published_updated_at) SELECT ?,0,1,?,? WHERE ${guard} AND NOT EXISTS (SELECT 1 FROM reader_serials WHERE book_id = ?)`).bind(id,now,now,id,id)];
  // Chunk JSON bindings, not one query per chapter: bounded request/query sizes even for long books.
  for(const chunk of jsonChunks(volumes))statements.push(database.prepare(`INSERT INTO reader_volumes (id,book_id,title,sort_order) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.title'),json_extract(value,'$.sort_order') FROM json_each(?) WHERE ${guard}`).bind(id,JSON.stringify(chunk),id));
  for(const chunk of jsonChunks(rows))statements.push(database.prepare(`INSERT INTO reader_chapters (id,book_id,title,content,volume_id,sort_order,published_title,published_content,published_volume_id,published_order,published_at,updated_at,source_index,source_legacy_index)
    SELECT json_extract(value,'$.id'),?,json_extract(value,'$.title'),json_extract(value,'$.content'),json_extract(value,'$.volume_id'),json_extract(value,'$.sort_order'),json_extract(value,'$.title'),json_extract(value,'$.content'),json_extract(value,'$.volume_id'),json_extract(value,'$.sort_order'),?,?,json_extract(value,'$.source_index'),json_extract(value,'$.source_legacy_index') FROM json_each(?) WHERE ${guard}`).bind(id,now,now,JSON.stringify(chunk),id));
  statements.push(database.prepare("UPDATE reader_books SET format='serial' WHERE id=? AND format='txt'").bind(id));
  const written=await database.batch(statements);
  if(!written.at(-1)?.meta?.changes)return fail('这部作品已经转换，请刷新书架',409);
  return json({ok:true,id,version:0});
}

function jsonChunks(rows) {
  const chunks=[];let chunk=[],size=0;
  for(const row of rows){const bytes=new TextEncoder().encode(JSON.stringify(row)).length;if(size+bytes>384*1024 && chunk.length){chunks.push(chunk);chunk=[];size=0;}chunk.push(row);size+=bytes;}
  if(chunk.length)chunks.push(chunk);return chunks;
}
