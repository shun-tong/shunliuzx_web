import { body, db, json, missingDb, requireAdmin } from "../_lib.js";

export async function onRequestGet({ request, env }) {
  if (!(await requireAdmin(request, env))) return json({ error: "admin required" }, { status: 403 });
  const database = db(env);
  if (!database) return missingDb();
  const subjects = await database.prepare("select id, name, total_hours, spent_hours, exam_date, note, created_at from review_subjects order by exam_date asc").all();
  const days = await database.prepare("select id, day, available_hours, note, created_at from review_days order by day asc").all();
  return json({ subjects: subjects.results, days: days.results });
}

function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}

const validHours = n => ["number","string"].includes(typeof n) && String(n).trim() &&
  Number.isFinite(Number(n)) && Number(n) >= 0;
const invalid = error => json({error},{status:400});

async function changeDates(database, changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 80)
    return invalid("每次请选择 1 至 80 条记录");
  const seen = new Set();
  const statements = [];
  for (const row of changes) {
    if (!row || !["day","subject"].includes(row.type) || !Number.isSafeInteger(row.id) ||
        !validDate(row.from) || !validDate(row.to) || seen.has(row.type+row.id))
      return invalid("请检查日期和记录编号");
    seen.add(row.type+row.id);
    const sql = row.type === "day"
      ? "update review_days set day=? where id=? and day=?"
      : "update review_subjects set exam_date=? where id=? and exam_date=?";
    statements.push(database.prepare(sql).bind(row.to,row.id,row.from));
  }
  // D1 rolls back the entire batch on a unique day collision.
  const results = await database.batch(statements);
  return json({ok:true,updated:results.reduce((n,r)=>n+r.meta.changes,0)});
}

async function edit(database, input) {
  if (input.changes !== undefined) return changeDates(database,input.changes);
  if (!Number.isSafeInteger(input.id) || !validDate(input.from)) return invalid("原记录无效");
  let result;
  if (input.type === "day") {
    if (!validDate(input.day) || !validHours(input.available_hours) || +input.available_hours>24)
      return invalid("请检查日期和可用时间");
    result = await database.prepare("update review_days set day=?,available_hours=?,note=? where id=? and day=?")
      .bind(input.day,+input.available_hours,input.note || "",input.id,input.from).run();
  } else {
    if (!validDate(input.exam_date) || typeof input.name !== "string" || !input.name.trim() || !validHours(input.total_hours))
      return invalid("请检查科目、考试日期和预计时长");
    result = await database.prepare("update review_subjects set name=?,exam_date=?,total_hours=?,note=? where id=? and exam_date=?")
      .bind(input.name.trim(),input.exam_date,+input.total_hours,input.note || "",input.id,input.from).run();
  }
  return result.meta.changes ? json({ok:true}) : json({error:"记录已变更，请刷新后重试"},{status:409});
}

export async function onRequestPost({ request, env }) {
  if (!(await requireAdmin(request, env))) return json({ error: "admin required" }, { status: 403 });
  const database = db(env);
  if (!database) return missingDb();
  const input = await body(request);
  const day = input.type === "day";
  const date = day ? input.day : input.exam_date;
  if (!validDate(date))
    return json({error:"日期无效"},{status:400});
  if (day ? !validHours(input.available_hours) || Number(input.available_hours)>24 :
      !String(input.name||"").trim() || !validHours(input.total_hours) || !validHours(input.spent_hours ?? 0))
    return json({error:"请检查科目与时长，每日最多 24 小时"},{status:400});
  if (day) {
    await database.prepare("insert into review_days (day, available_hours, note) values (?, ?, ?) on conflict(day) do update set available_hours = excluded.available_hours, note = excluded.note")
      .bind(input.day || "", Number(input.available_hours || 0), input.note || "")
      .run();
    return json({ ok: true });
  }
  await database.prepare("insert into review_subjects (name, total_hours, spent_hours, exam_date, note) values (?, ?, ?, ?, ?)")
    .bind(input.name || "", Number(input.total_hours || 0), Number(input.spent_hours || 0), input.exam_date || "", input.note || "")
    .run();
  return json({ ok: true });
}

export async function onRequestPatch({ request, env }) {
  if (!(await requireAdmin(request, env))) return json({ error: "admin required" }, { status: 403 });
  const database = db(env);
  if (!database) return missingDb();
  const input = await body(request);
  if (input.changes !== undefined || ["day","subject"].includes(input.type)) {
    try { return await edit(database,input); }
    catch (error) {
      if (/unique constraint failed: review_days.day/i.test(error.message))
        return json({error:"目标日期已有安排，本次修改未保存"},{status:409});
      throw error;
    }
  }
  if (input.add_hours !== undefined) {
    const hours = Number(input.add_hours);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return json({ error: "复习时长应在 0–24 小时之间" }, { status: 400 });
    await database.prepare("update review_subjects set spent_hours = spent_hours + ? where id = ?").bind(hours, input.id).run();
    return json({ ok: true });
  }
  if (!Number.isFinite(Number(input.spent_hours)) || Number(input.spent_hours) < 0) return json({ error: "已花时间不能为负数" }, { status: 400 });
  await database.prepare("update review_subjects set spent_hours = ? where id = ?")
    .bind(Number(input.spent_hours || 0), input.id)
    .run();
  return json({ ok: true });
}

export async function onRequestDelete({ request, env }) {
  if (!(await requireAdmin(request, env))) return json({ error: "admin required" }, { status: 403 });
  const database = db(env);
  if (!database) return missingDb();
  const url = new URL(request.url);
  const type = url.searchParams.get("type");
  const id = url.searchParams.get("id");
  if (type === "day") {
    await database.prepare("delete from review_days where id = ?").bind(id).run();
  } else {
    await database.prepare("delete from review_subjects where id = ?").bind(id).run();
  }
  return json({ ok: true });
}
