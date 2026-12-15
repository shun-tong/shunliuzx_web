import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SqliteDatabase} from "../scripts/sqlite-local.mjs";
import {sign} from "../functions/_lib.js";
import {onRequestPatch} from "../functions/api/review.js";

test("move review dates without losing hours or replacing another day",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"review-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const db=new SqliteDatabase(join(dir,"test.db"));
  const env={SITE_DB:db,SESSION_SECRET:"local-test"};
  const schema=readFileSync(new URL("../schema.sql",import.meta.url),"utf8");
  await db.batch([...schema.split(";").filter(s=>s.trim()),
    "insert into review_subjects(name,total_hours,spent_hours,exam_date,note) values ('math',20,4,'2026-01-15','keep')",
    "insert into review_days(day,available_hours) values ('2026-01-10',3),('2027-01-11',2)"
  ].map(sql=>db.prepare(sql)));
  const cookie="sl_session="+await sign("admin",env);
  const patch=(data,admin=true)=>onRequestPatch({env,request:new Request("https://test.invalid/",{
    method:"PATCH",headers:{cookie:admin?cookie:"","content-type":"application/json"},body:JSON.stringify(data)
  })});
  const subject={type:"subject",id:1,from:"2026-01-15",to:"2027-01-15"};
  const day={type:"day",id:1,from:"2026-01-10",to:"2027-01-10"};
  const read=()=>db.prepare("select exam_date,spent_hours,note from review_subjects").first();
  assert.equal((await patch({changes:[subject]},false)).status,403);
  assert.equal((await patch({changes:[subject,{...day,to:"2027-01-11"}]})).status,409);
  assert.equal((await read()).exam_date,subject.from);
  assert.equal((await (await patch({changes:[subject,day]})).json()).updated,2);
  assert.deepEqual(await read(),{exam_date:subject.to,spent_hours:4,note:"keep"});
  assert.equal((await patch({...day,from:day.to,day:"2027-01-12",available_hours:5})).status,200);
  assert.equal((await patch({...subject,from:subject.to,exam_date:"2027-01-16",name:"math",total_hours:21})).status,200);
  assert.equal((await read()).spent_hours,4);
  assert.equal((await patch({changes:[{...day,to:"2027-02-29"}]})).status,400);
});
