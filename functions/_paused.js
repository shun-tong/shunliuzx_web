import { json } from "./_lib.js";
export function onRequest() {
  return json({error:"课表暂时停用"}, {status:404});
}
