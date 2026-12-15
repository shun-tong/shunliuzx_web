import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SqliteDatabase} from "../scripts/sqlite-local.mjs";
import {sign} from "../functions/_lib.js";
import {onRequestGet} from "../functions/api/overview.js";
import {onRequestPost} from "../functions/api/review.js";
import {onRequest} from "../functions/api/timetable.js";

test("overview respects visibility, exam access and disabled timetable",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"overview-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const db=new SqliteDatabase(join(dir,"test.db"));
  const env={SITE_DB:db,SESSION_SECRET:"local-test"};
  const schema=readFileSync(new URL("../schema.sql",import.meta.url),"utf8");
  await db.batch([...schema.split(";").filter(s=>s.trim()),
    "insert into blog_posts(title,content,visible) values ('hidden','secret',0),('public','body',1)",
    "insert into review_subjects(name,total_hours,exam_date) values ('exam',2,'2099-01-01')"
  ].map(sql=>db.prepare(sql)));
  const url="https://test.invalid/";
  const visitor=await (await onRequestGet({request:new Request(url),env})).json();
  assert.equal(visitor.posts,1);
  assert.deepEqual(visitor.blogs.map(x=>x.title),["public"]);
  assert.equal(visitor.exam,undefined);
  const headers={cookie:"sl_session="+await sign("admin",env),"content-type":"application/json"};
  const admin=await (await onRequestGet({request:new Request(url,{headers}),env})).json();
  assert.equal(admin.posts,2);
  assert.equal(admin.exam.name,"exam");
  const request=new Request(url,{headers,method:"POST",body:JSON.stringify({type:"day",day:"2026-01-01",available_hours:25})});
  assert.equal((await onRequestPost({request,env})).status,400);
  assert.equal(onRequest().status,404);
});
