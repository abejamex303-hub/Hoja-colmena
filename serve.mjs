import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const root = join(process.cwd(), 'www');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
createServer(async (req,res)=>{ try { let p=decodeURIComponent((req.url||'/').split('?')[0]); if(p==='/') p='/index.html'; const file=join(root,normalize(p).replace(/^[/\\]+/,'')); const s=await stat(file); if(!s.isFile()) throw Error(); res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}); res.end(await readFile(file)); } catch {res.writeHead(404);res.end('Not found');} }).listen(4173,()=>console.log('http://localhost:4173'));
