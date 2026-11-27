import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';
import * as books from '../functions/api/books.js';
import * as serials from '../functions/api/serials.js';
import * as auth from '../functions/api/auth.js';
import * as session from '../functions/api/session.js';
import { SqliteDatabase } from './sqlite-local.mjs';
globalThis.crypto ??= webcrypto;
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.READER_PORT || 8789);
const env={ SITE_DB:new SqliteDatabase(path.join(os.tmpdir(),'shunliuzx-reader-dev.sqlite')), ADMIN_PASSWORD:'reader-local-only', SESSION_SECRET:'reader-local-development-secret' };
const handlers={'/api/books':books,'/api/serials':serials,'/api/auth':auth,'/api/session':session};
http.createServer(async(incoming,outgoing)=>{
  try {
    const url=new URL(incoming.url,`http://127.0.0.1:${port}`);
    if(handlers[url.pathname]){
      const parts=[];let size=0;for await(const part of incoming){size+=part.length;if(size>11*1024*1024){outgoing.writeHead(413);outgoing.end();return;}parts.push(part);}
      // Match production's HTTPS cookie flow on the localhost preview.
      const request=new Request(url,{method:incoming.method,headers:incoming.headers,...(incoming.method!=='GET'?{body:Buffer.concat(parts)}:{})});
      const handler=handlers[url.pathname][`onRequest${incoming.method[0]}${incoming.method.slice(1).toLowerCase()}`];
      if(!handler){outgoing.writeHead(405);outgoing.end();return;}
      const result=await handler({request,env});outgoing.writeHead(result.status,Object.fromEntries(result.headers));outgoing.end(Buffer.from(await result.arrayBuffer()));return;
    }
    let filename=decodeURIComponent(url.pathname);if(filename.endsWith('/'))filename+='index.html';
    const target=path.resolve(root,`.${filename}`);
    if(!target.startsWith(root+path.sep)||(!filename.startsWith('/reader/') && filename!=='/index.html')){outgoing.writeHead(404);outgoing.end();return;}
    const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8'};
    const data=await fs.readFile(target);outgoing.writeHead(200,{'content-type':types[path.extname(target)]||'text/plain; charset=utf-8','cache-control':'no-store'});outgoing.end(data);
  }catch(error){console.error(error);outgoing.writeHead(500,{'content-type':'application/json'});outgoing.end(JSON.stringify({error:error.message}));}
}).listen(port,'127.0.0.1',()=>console.log(`Reader preview: http://127.0.0.1:${port}/reader/ (local admin: reader-local-only)`));
