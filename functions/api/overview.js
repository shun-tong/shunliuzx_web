import { db, json, missingDb, requireAdmin } from "../_lib.js";

export async function onRequestGet({request,env}) {
  const database = db(env);
  if (!database) return missingDb();
  const admin = await requireAdmin(request,env);
  const filter = admin ? "" : " where visible = 1";
  const queries = [
    "select title,time from tasks where done=0 order by time='',time,id limit 4",
    "select text,source,tag from quotes order by id desc limit 30",
    "select id,title,visible,tag,created_at from blog_posts"+filter+" order by id desc limit 4",
    "select (select count(*) from tasks where done=0) pending, (select count(*) from quotes) count, (select count(*) from blog_posts"+filter+") posts"
  ];
  if (admin) queries.push("select name,exam_date from review_subjects where exam_date >= date('now','+8 hours') order by exam_date limit 1");
  const [tasks,quotes,blogs,counts,exam] = await database.batch(queries.map(sql=>database.prepare(sql)));
  return json({...counts.results[0],tasks:tasks.results,quotes:quotes.results,blogs:blogs.results,exam:exam?.results[0]});
}
