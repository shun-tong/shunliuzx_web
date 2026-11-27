import { db, json, missingDb, requireAdmin } from '../_lib.js';

export const MAX_BOOK_BYTES = 10 * 1024 * 1024;
const CHUNK_BYTES = 128 * 1024;
import { BOOK_FIELDS as fields, setupReader as setup, publishedSerial, exportSerialText } from '../_reader-store.js';

function text(value, max) { return String(value ?? '').trim().slice(0, max); }
function fail(message, status = 400) { return json({ error: message }, { status }); }
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}
function toBase64(bytes) {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}

export async function onRequestGet({ request, env }) {
  const database = db(env);
  if (!database) return missingDb();
  await setup(database);
  const url = new URL(request.url), id = url.searchParams.get('id');
  const admin = await requireAdmin(request, env);
  if (!id) {
    const { results } = await database.prepare(`SELECT ${fields}, (SELECT count(*) FROM reader_chapters WHERE book_id=reader_books.id AND published_at IS NOT NULL) AS published_count, (SELECT published_updated_at FROM reader_serials WHERE book_id=reader_books.id) AS serial_updated_at FROM reader_books ${admin ? '' : "WHERE archived = 0 AND (format != 'serial' OR EXISTS (SELECT 1 FROM reader_chapters WHERE book_id=reader_books.id AND published_at IS NOT NULL))"} ORDER BY coalesce((SELECT published_updated_at FROM reader_serials WHERE book_id=reader_books.id),created_at) DESC, id DESC`).all();
    return json({ items: results, admin });
  }
  const item = await database.prepare(`SELECT ${fields} FROM reader_books WHERE id = ?`).bind(id).first();
  if (item?.format === 'serial' && !admin && !(await database.prepare('SELECT id FROM reader_chapters WHERE book_id=? AND published_at IS NOT NULL LIMIT 1').bind(id).first())) return fail('这部作品还没有已发布章节',404);
  if (!item || (item.archived && !admin)) return fail('这本书不存在或已经下架', 404);
  if (!url.searchParams.has('file')) return json({ item });
  if(item.format==='serial'){const reading=await publishedSerial(database,id);if(!reading.chapters.length)return fail('还没有已发布章节可导出',404);return new Response(new TextEncoder().encode(exportSerialText(reading)),{headers:{'content-type':'application/octet-stream','content-disposition':`attachment; filename="novel.txt"; filename*=UTF-8''${encodeURIComponent(item.title)}.txt`,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});}
  const { results } = await database.prepare('SELECT data FROM reader_chunks WHERE book_id = ? ORDER BY part').bind(id).all();
  const bytes = new Uint8Array(item.size);
  let offset = 0;
  for (const row of results) {
    const raw = atob(row.data);
    if (offset + raw.length > bytes.length) return fail('书籍文件不完整，请重新上传', 500);
    for (let i = 0; i < raw.length; i++) bytes[offset++] = raw.charCodeAt(i);
  }
  if (offset !== bytes.length) return fail('书籍文件不完整，请重新上传', 500);
  return new Response(bytes, { headers: {
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="book.${item.format}"; filename*=UTF-8''${encodeURIComponent(item.title)}.${item.format}`,
    'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store'
  } });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return fail('不允许跨站上传', 403);
  if (!(await requireAdmin(request, env))) return fail('请先登录管理员账号', 403);
  const database = db(env);
  if (!database) return missingDb();
  if (Number(request.headers.get('content-length')) > MAX_BOOK_BYTES + 65536) return fail('每本书最多 10 MB', 413);
  // Bound the stream before parsing multipart data; do not trust Content-Length alone.
  const reader = request.body?.getReader();
  if (!reader) return fail('没有收到文件');
  const parts = []; let size = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > MAX_BOOK_BYTES + 65536) { await reader.cancel(); return fail('每本书最多 10 MB', 413); }
    parts.push(next.value);
  }
  let form;
  try { form = await new Response(new Blob(parts), { headers: { 'content-type': request.headers.get('content-type') || '' } }).formData(); }
  catch { return fail('上传格式错误，请重新选择文件'); }
  const file = form.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') return fail('请选择 TXT 或 EPUB 文件');
  if (!file.size || file.size > MAX_BOOK_BYTES) return fail('文件不能为空，每本书最多 10 MB', 413);
  const format = file.name.split('.').pop().toLowerCase();
  if (!['txt', 'epub'].includes(format)) return fail('暂时支持 TXT 和 EPUB 文件');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (format === 'epub' && !(bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4)) return fail('这个文件不是有效的 EPUB 压缩包');
  if (format === 'txt' && bytes.includes(0) && !(bytes[0] === 255 && bytes[1] === 254) && !(bytes[0] === 254 && bytes[1] === 255)) return fail('这个文件不像文本小说，请使用 TXT 或 EPUB');
  const title = text(form.get('title'), 120) || file.name.replace(/\.(txt|epub)$/i, '').slice(0, 120);
  if (!title) return fail('请填写书名');
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  await setup(database);
  if (await database.prepare('SELECT id FROM reader_books WHERE id = ?').bind(id).first()) return fail('这本书已经上传过了；若已下架，可在管理书架中恢复', 409);
  const statements = [database.prepare('INSERT INTO reader_books (id, title, author, description, format, size) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, title, text(form.get('author'), 100), text(form.get('description'), 2000), format, bytes.length)];
  for (let i = 0; i < bytes.length; i += CHUNK_BYTES) statements.push(database.prepare('INSERT INTO reader_chunks (book_id, part, data) VALUES (?, ?, ?)')
    .bind(id, i / CHUNK_BYTES, toBase64(bytes.subarray(i, i + CHUNK_BYTES))));
  try { await database.batch(statements); }
  catch (error) {
    if (/unique|constraint/i.test(String(error))) return fail('这本书已经上传过了', 409);
    throw error;
  }
  return json({ ok: true, id }, { status: 201 });
}

export async function onRequestPatch({ request, env }) {
  if (!sameOrigin(request)) return fail('不允许跨站修改', 403);
  if (!(await requireAdmin(request, env))) return fail('请先登录管理员账号', 403);
  const database = db(env);
  if (!database) return missingDb();
  let input;
  try { input = await request.json(); } catch { return fail('修改内容格式错误'); }
  await setup(database);
  const item = await database.prepare(`SELECT ${fields} FROM reader_books WHERE id = ?`).bind(text(input.id, 64)).first();
  if (!item) return fail('找不到这本书', 404);
  const title = input.title === undefined ? item.title : text(input.title, 120);
  if (!title) return fail('书名不能为空');
  await database.prepare('UPDATE reader_books SET title = ?, author = ?, description = ?, archived = ? WHERE id = ?')
    .bind(title, input.author === undefined ? item.author : text(input.author, 100), input.description === undefined ? item.description : text(input.description, 2000), input.archived === undefined ? item.archived : input.archived ? 1 : 0, item.id).run();
  return json({ ok: true });
}
