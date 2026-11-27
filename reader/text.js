// TXT decoding and chapter recognition shared by browser and tests.
export function decodeNovel(buffer, preferred = 'auto') {
  const bytes = new Uint8Array(buffer);
  if (preferred !== 'auto') return new TextDecoder(preferred).decode(bytes).replace(/^\uFEFF/, '');
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes).replace(/^\uFEFF/, '');
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes).replace(/^\uFEFF/, '');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('gb18030').decode(bytes); }
}

export function splitChapters(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const heading = /^(?:第[零〇一二三四五六七八九十百千万两\d]+[章回节卷部集篇](?:\s|[：:、.．]|$|[^\x00-\x7f])|(?:序章|序言|楔子|引子|前言|后记|尾声|终章|番外)(?:\s|[：:、\d一二三四五六七八九十]|$)|(?:chapter|part|book)\s+(?:\d+|[ivxlcdm]+)\b)/i;
  const chapters = []; let title = '正文', body = [], size = 0, offset = 0;
  function flush() {
    if (!body.some(line => line.trim())) { body = []; size = 0; return; }
    const content = body.join('\n').trim();
    chapters.push({ title, content, offset }); offset += content.length;
    body = []; size = 0;
  }
  for (const line of lines) {
    const clean = line.trim();
    if (clean.length <= 70 && heading.test(clean)) { flush(); title = clean; }
    // Split unstructured novels too, so a million-word file never becomes one giant DOM.
    else if (size > 24000) { flush(); title = `正文 · ${chapters.length + 1}`; }
    body.push(line); size += line.length + 1;
  }
  flush();
  return chapters.length ? chapters : [{ title: '正文', content: '', offset: 0 }];
}

export function searchChapters(chapters, query, limit = 100) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const results = [];
  for (let chapter = 0; chapter < chapters.length; chapter++) {
    const body = chapters[chapter].content, lower = body.toLocaleLowerCase();
    let at = -1;
    while ((at = lower.indexOf(needle, at + 1)) !== -1) {
      results.push({ chapter, at, excerpt: body.slice(Math.max(0, at - 24), at + needle.length + 45) });
      if (results.length === limit) return results;
    }
  }
  return results;
}
