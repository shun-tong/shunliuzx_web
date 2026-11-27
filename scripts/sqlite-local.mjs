// SQLite-backed D1 adapter for development and integration tests only.
import { spawnSync } from 'node:child_process';
export class SqliteDatabase {
  constructor(filename) { this.filename = filename; }
  execute(statements) {
    const code = `import json,sqlite3,sys
sys.stdin.reconfigure(encoding='utf-8')
data=json.load(sys.stdin)
con=sqlite3.connect(data['file'])
con.row_factory=sqlite3.Row
out=[]
try:
 for s in data['statements']:
  cur=con.execute(s['sql'],s['args'])
  out.append({'results':[dict(r) for r in cur.fetchall()] if cur.description else [],'meta':{'changes':max(0,cur.rowcount)}})
 con.commit()
 print(json.dumps(out))
except Exception as e:
 con.rollback()
 print(str(e),file=sys.stderr)
 sys.exit(1)
finally:
 con.close()`;
    const result = spawnSync('python', ['-c', code], { input:JSON.stringify({file:this.filename,statements}), encoding:'utf8', maxBuffer:40*1024*1024, windowsHide:true });
    if (result.status !== 0) throw new Error(result.stderr || result.error?.message || 'SQLite failed');
    return JSON.parse(result.stdout);
  }
  prepare(sql) {
    const database = this;
    return { sql, args:[], bind(...args) { this.args=args;return this; }, async run() { return database.execute([this])[0]; }, async all() { return database.execute([this])[0]; }, async first() { return database.execute([this])[0].results[0] || null; } };
  }
  async batch(statements) { return this.execute(statements); }
}
