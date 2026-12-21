const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.resolve(process.env.DATA_DIR||'data');fs.mkdirSync(dir,{recursive:true});
const catalog=path.join(dir,'catalog.json');
let uploads=[];try{uploads=JSON.parse(fs.readFileSync(catalog,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
const genres=['Lo-fi','Chill','Ambient','Electronic','Piano','Jazz-inspired','Focus','Retro','Acoustic','Sleep'];
const words=['Midnight','Golden','Velvet','Ocean','Neon','Cloud','Silver','Dream','Quiet','Crystal','Rain','Starlight','Blue','Dawn','Echo','Sunset','Lunar','Forest','City','Solstice'];
const nouns=['Horizons','Waves','Letters','Skies','Trails','Lights','Gardens','Memories','Rivers','Journeys','Mirrors','Breeze','Reflections','Stations','Islands','Drift','Shadows','Bloom','Pulse','Dunes','Whispers','Orbits','Rainfall','Shore','Days'];
const tracks=Array.from({length:500},(_,i)=>({id:'s'+(i+1),title:words[i%20]+' '+nouns[Math.floor(i/20)],artist:'SoundWave Originals',genre:genres[i%10],duration:48,seed:i+1}));
const types={'audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/aac':'aac','audio/flac':'flac','audio/webm':'webm'};
function json(res,status,obj){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
function authorized(req){const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+(process.env.ADMIN_PASSWORD||''));return !!process.env.ADMIN_PASSWORD&&a.length===b.length&&crypto.timingSafeEqual(a,b)}
function persist(){const tmp=catalog+'.tmp';fs.writeFileSync(tmp,JSON.stringify(uploads));fs.renameSync(tmp,catalog)}
function stream(req,res,t){const f=path.join(dir,t.id+'.'+t.ext);if(!fs.existsSync(f))return json(res,404,{error:'Missing audio'});const size=fs.statSync(f).size;let start=0,end=size-1,status=200;const range=req.headers.range;if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}if(!m[1])start=Math.max(0,size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}if(start>end||start>=size){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}status=206}const headers={'Content-Type':t.mime,'Content-Length':end-start+1,'Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'};if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;res.writeHead(status,headers);if(req.method==='HEAD')return res.end();fs.createReadStream(f,{start,end}).pipe(res)}
http.createServer(async(req,res)=>{try{
const u=new URL(req.url,'http://localhost');
if(req.method==='GET'&&u.pathname==='/api/tracks')return json(res,200,[...uploads.map(({ext,mime,...t})=>({...t,url:'/audio/'+t.id})),...tracks]);
if(req.method==='GET'&&u.pathname==='/health')return json(res,200,{ok:true,tracks:tracks.length+uploads.length});
if(['GET','HEAD'].includes(req.method)&&u.pathname.startsWith('/audio/')){const t=uploads.find(t=>t.id===u.pathname.slice(7));return t?stream(req,res,t):json(res,404,{error:'Not found'})}
if(req.method==='POST'&&u.pathname==='/api/upload'){
if(!authorized(req))return json(res,401,{error:'Admin password missing or incorrect'});
const mime=(req.headers['content-type']||'').split(';')[0],ext=types[mime];if(!ext)return json(res,415,{error:'Unsupported audio format'});
const title=(u.searchParams.get('title')||'').trim().slice(0,120),artist=(u.searchParams.get('artist')||'Independent artist').trim().slice(0,120),genre=(u.searchParams.get('genre')||'Other').slice(0,50);if(!title)return json(res,400,{error:'Title is required'});
if(Number(req.headers['content-length'])>30*1024*1024)return json(res,413,{error:'Maximum 30 MB per song'});
let chunks=[],size=0;for await(const chunk of req){size+=chunk.length;if(size>30*1024*1024){return json(res,413,{error:'Maximum 30 MB per song'})}chunks.push(chunk)}if(!size)return json(res,400,{error:'Empty file'});
const id=crypto.randomUUID();fs.writeFileSync(path.join(dir,id+'.'+ext),Buffer.concat(chunks));uploads.unshift({id,title,artist,genre,ext,mime,duration:null});persist();return json(res,201,{id});
}
if(req.method==='DELETE'&&u.pathname.startsWith('/api/upload/')){if(!authorized(req))return json(res,401,{error:'Unauthorized'});const t=uploads.find(x=>x.id===u.pathname.slice(12));if(!t)return json(res,404,{error:'Not found'});uploads=uploads.filter(x=>x.id!==t.id);persist();fs.rmSync(path.join(dir,t.id+'.'+t.ext),{force:true});return json(res,200,{ok:true})}
if(req.method==='GET'&&u.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'});return fs.createReadStream(path.join(__dirname,'index.html')).pipe(res)}
return json(res,404,{error:'Not found'})
}catch(e){console.error(e);if(!res.headersSent)json(res,500,{error:'Server error'});else res.end()}}).listen(Number(process.env.PORT)||3000,'0.0.0.0');
