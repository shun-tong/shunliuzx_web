export const BOOK_FIELDS = 'id, title, author, description, format, size, created_at, archived';

const initialized=new WeakSet();
export async function setupReader(database) {
  if(initialized.has(database))return;
  await initialize(database);
  initialized.add(database);
}
async function initialize(database) {
  await database.prepare(`CREATE TABLE IF NOT EXISTS reader_books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '', format TEXT NOT NULL, size INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, archived INTEGER NOT NULL DEFAULT 0
  )`).run();
  await database.prepare(`CREATE TABLE IF NOT EXISTS reader_chunks (
    book_id TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (book_id, part)
  )`).run();
  await database.prepare(`CREATE TABLE IF NOT EXISTS reader_serials (
    book_id TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0, public_version INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL, published_updated_at TEXT
  )`).run();
  await database.prepare(`CREATE TABLE IF NOT EXISTS reader_volumes (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL, title TEXT NOT NULL, sort_order INTEGER NOT NULL
  )`).run();
  await database.prepare(`CREATE TABLE IF NOT EXISTS reader_chapters (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL, volume_id TEXT, title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    published_title TEXT, published_content TEXT, published_volume_id TEXT, published_order INTEGER,
    published_at TEXT, updated_at TEXT NOT NULL, source_index INTEGER, source_legacy_index INTEGER
  )`).run();
  await database.prepare('CREATE INDEX IF NOT EXISTS reader_volumes_book ON reader_volumes (book_id, sort_order)').run();
  await database.prepare('CREATE INDEX IF NOT EXISTS reader_chapters_book ON reader_chapters (book_id, sort_order)').run();
}

export async function publishedSerial(database, bookId) {
  const { results:chapters } = await database.prepare(`SELECT c.id, c.published_title AS title,
    c.published_content AS content, c.published_volume_id AS volume_id, c.published_order AS sort_order,
    c.published_at, c.source_index, c.source_legacy_index
    FROM reader_chapters c LEFT JOIN reader_volumes v ON v.id = c.published_volume_id AND v.book_id = c.book_id
    WHERE c.book_id = ? AND c.published_at IS NOT NULL
    ORDER BY coalesce(v.sort_order, -1), c.published_order, c.id`).bind(bookId).all();
  const { results:volumes } = await database.prepare(`SELECT id, title, sort_order FROM reader_volumes
    WHERE book_id = ? AND id IN (SELECT published_volume_id FROM reader_chapters WHERE book_id = ? AND published_at IS NOT NULL)
    ORDER BY sort_order, id`).bind(bookId, bookId).all();
  return { chapters, volumes };
}

export function exportSerialText({ chapters, volumes }) {
  const names = new Map(volumes.map(volume => [volume.id, volume.title]));
  let last = null;
  return chapters.map(chapter => {
    const volume = chapter.volume_id && chapter.volume_id !== last ? `${names.get(chapter.volume_id) || ''}\n\n` : '';
    last = chapter.volume_id;
    return `${volume}${chapter.title}\n\n${chapter.content}`;
  }).join('\n\n');
}
