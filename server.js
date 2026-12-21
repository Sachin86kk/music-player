const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.resolve(process.env.DATA_DIR||'data');fs.mkdirSync(dir,{recursive:true});
const catalog=path.join(dir,'catalog.json');
let uploads=[];try{uploads=JSON.parse(fs.readFileSync(catalog,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
const tracks=[];
const artCache=new Map();
let spotifyToken=null,spotifyTokenExpiry=0;
async function getSpotifyToken(){
 if(!process.env.SPOTIFY_CLIENT_ID||!process.env.SPOTIFY_CLIENT_SECRET)return null;
 if(spotifyToken&&Date.now()<spotifyTokenExpiry)return spotifyToken;
 const auth=Buffer.from(process.env.SPOTIFY_CLIENT_ID+':'+process.env.SPOTIFY_CLIENT_SECRET).toString('base64');
 const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{Authorization:'Basic '+auth,'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Spotify authorization failed');
 const data=await r.json();if(!data.access_token)throw Error('Spotify token unavailable');
 spotifyToken=data.access_token;spotifyTokenExpiry=Date.now()+Math.max(0,Number(data.expires_in)-60)*1000;return spotifyToken;
}
function spotifyImage(s){return typeof s==='string'&&s.startsWith('https://')?s:null}

const types={'audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/aac':'aac','audio/flac':'flac','audio/webm':'webm'};
function json(res,status,obj){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
function authorized(req){const a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+(process.env.ADMIN_PASSWORD||''));return !!process.env.ADMIN_PASSWORD&&a.length===b.length&&crypto.timingSafeEqual(a,b)}
function persist(){const tmp=catalog+'.tmp';fs.writeFileSync(tmp,JSON.stringify(uploads));fs.renameSync(tmp,catalog)}
function stream(req,res,t){const f=path.join(dir,t.id+'.'+t.ext);if(!fs.existsSync(f))return json(res,404,{error:'Missing audio'});const size=fs.statSync(f).size;let start=0,end=size-1,status=200;const range=req.headers.range;if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}if(!m[1])start=Math.max(0,size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}if(start>end||start>=size){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}status=206}const headers={'Content-Type':t.mime,'Content-Length':end-start+1,'Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'};if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;res.writeHead(status,headers);if(req.method==='HEAD')return res.end();fs.createReadStream(f,{start,end}).pipe(res)}
http.createServer(async(req,res)=>{try{
const u=new URL(req.url,'http://localhost');
if(['GET','HEAD'].includes(req.method)&&['/favicon.svg','/favicon.ico'].includes(u.pathname)){res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});return res.end(req.method==='HEAD'?undefined:"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\"><rect width=\"64\" height=\"64\" rx=\"15\" fill=\"#101b21\"/><circle cx=\"32\" cy=\"32\" r=\"24\" fill=\"#65f1ba\"/><path d=\"M15 32h7l4-11 7 23 6-19 4 7h6\" fill=\"none\" stroke=\"#09251f\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>")}
if(req.method==='GET'&&u.pathname==='/api/spotify/track'){
 const id=u.searchParams.get('id')||'';if(!/^[A-Za-z0-9]{22}$/.test(id))return json(res,400,{error:'Invalid Spotify track ID'});
 const key='track/'+id,hit=artCache.get(key);if(hit?.track&&Date.now()-hit.time<3600000)return json(res,200,hit.track);
 try{const o=new URL('https://open.spotify.com/oembed');o.searchParams.set('url','https://open.spotify.com/'+key);const rr=await fetch(o,{signal:AbortSignal.timeout(8000)});if(!rr.ok)return json(res,rr.status===404?404:502,{error:'Track metadata unavailable'});const m=await rr.json();const track={id,title:String(m.title||'Spotify track'),artist:String(m.author_name||''),album:'',artwork:spotifyImage(m.thumbnail_url),duration:null,playable:true};if(artCache.size>=200)artCache.clear();artCache.set(key,{track,time:Date.now()});return json(res,200,track)}catch{return json(res,502,{error:'Track metadata unavailable'})}
}
if(req.method==='GET'&&u.pathname==='/api/spotify/playlist'){
 const id=u.searchParams.get('id')||'',offset=Math.max(0,Math.min(100000,parseInt(u.searchParams.get('offset')||'0',10)||0));
 if(!/^[A-Za-z0-9]{22}$/.test(id))return json(res,400,{error:'Invalid Spotify playlist ID'});
 const link='https://open.spotify.com/playlist/'+id;
 let name='Spotify playlist',artwork=null;
 if(offset===0){try{const o=new URL('https://open.spotify.com/oembed');o.searchParams.set('url',link);const rr=await fetch(o,{signal:AbortSignal.timeout(6000)});if(rr.ok){const m=await rr.json();name=String(m.title||name);artwork=spotifyImage(m.thumbnail_url)}else if(rr.status===404)return json(res,404,{error:'Playlist unavailable on Spotify'})}catch{}}
 const fallback=reason=>json(res,200,{id,name,artwork,link,tracks:[],mode:'embed',reason});
 try{
 const token=await getSpotifyToken();if(!token)return fallback('Track-by-track listing requires Spotify API credentials. The saved playlist opens in the official player.');
 const url=new URL('https://api.spotify.com/v1/playlists/'+id+'/items');url.searchParams.set('limit','100');url.searchParams.set('offset',String(offset));url.searchParams.set('market','IN');
 const result=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});
 if(!result.ok){if(result.status===401)spotifyTokenExpiry=0;return fallback(result.status===429?'Spotify rate limit reached. Use the playlist player and try again later.':'Spotify does not allow individual track access to this playlist ('+result.status+'). Use the official playlist player.')}
 const data=await result.json(),items=Array.isArray(data.items)?data.items:[];
 const tracks=items.flatMap((entry,i)=>{const t=entry.item||entry.track;if(!t||t.type!=='track'||entry.is_local||t.is_local||!/^[A-Za-z0-9]{22}$/.test(t.id||''))return [];return [{id:t.id,title:String(t.name||'Untitled'),artist:(t.artists||[]).map(a=>a.name).join(', '),album:String(t.album?.name||''),artwork:spotifyImage(t.album?.images?.[0]?.url),duration:Number(t.duration_ms)/1000||null,position:offset+i+1,playable:t.is_playable!==false}]});
 return json(res,200,{id,name,artwork,link,tracks,mode:'tracks',total:Number(data.total)||0,nextOffset:data.next&&items.length?offset+items.length:null,skipped:items.length-tracks.length});
 }catch{return fallback('Spotify metadata is temporarily unavailable. Open the saved playlist in the official player.')}
}
if(req.method==='GET'&&u.pathname==='/api/collection-art'){
const type=u.searchParams.get('type'),id=u.searchParams.get('id');if(!['album','playlist'].includes(type)||!/^[A-Za-z0-9]{22}$/.test(id||''))return json(res,400,{error:'Invalid collection'});
const key=type+'/'+id,hit=artCache.get(key);if(hit&&Date.now()-hit.time<3600000)return json(res,200,{artwork:hit.artwork});
try{const url=new URL('https://open.spotify.com/oembed');url.searchParams.set('url','https://open.spotify.com/'+key);const response=await fetch(url,{signal:AbortSignal.timeout(6000)});if(!response.ok)return json(res,404,{artwork:null});const data=await response.json();const artwork=typeof data.thumbnail_url==='string'&&data.thumbnail_url.startsWith('https://')?data.thumbnail_url:null;if(artCache.size>=200)artCache.clear();artCache.set(key,{artwork,time:Date.now()});return json(res,200,{artwork})}catch{return json(res,200,{artwork:null})}
}
if(req.method==='GET'&&u.pathname==='/api/discover'){
const input=(u.searchParams.get('q')||'Bollywood').trim().slice(0,120),q=/bollywood|hindi/i.test(input)?input:'Bollywood '+input,offset=Math.min(100000,Math.max(0,Number.parseInt(u.searchParams.get('offset')||'0',10)||0)),limit=30;
const endpoint=new URL('https://api.audius.co/v1/tracks/'+(q?'search':'trending'));endpoint.searchParams.set('app_name','SoundWave');endpoint.searchParams.set('limit',String(limit));endpoint.searchParams.set('offset',String(offset));if(q){endpoint.searchParams.set('query',q);endpoint.searchParams.set('sort_method','relevant')}
const headers={Accept:'application/json'};if(process.env.AUDIUS_API_KEY)headers['x-api-key']=process.env.AUDIUS_API_KEY;
try{const reply=await fetch(endpoint,{headers,signal:AbortSignal.timeout(12000)});if(!reply.ok)return json(res,502,{error:'Music provider returned '+reply.status+'. Try again later.'});const raw=await reply.json();const items=Array.isArray(raw.data)?raw.data:[];const clean=items.filter(t=>t&&(/bollywood|hindi|filmi|[\u0900-\u097f]/i.test([t.title,t.genre,t.mood,t.tags,t.description,t.user?.name].join(' ')))&&/^[A-Za-z0-9]+$/.test(t.id)&&t.is_streamable!==false&&t.is_available!==false&&!t.is_unlisted&&!t.is_delete&&!t.is_gated&&!t.stream_conditions&&!(Array.isArray(t.allowed_api_keys)&&t.allowed_api_keys.length)).map(t=>({id:'au:'+t.id,title:String(t.title||'Untitled'),artist:String(t.user?.name||t.user?.handle||'Audius artist'),genre:String(t.genre||'Other'),duration:Number(t.duration)||null,artwork:t.artwork?.['480x480']||t.artwork?.['150x150']||null,url:'https://api.audius.co/v1/tracks/'+t.id+'/stream?app_name=SoundWave',source:'Audius',permalink:typeof t.permalink==='string'&&t.permalink.startsWith('/')?'https://audius.co'+t.permalink:'https://audius.co'}));return json(res,200,{tracks:clean,nextOffset:offset+items.length,hasMore:items.length>=limit})}catch(e){return json(res,502,{error:'Music provider unavailable. Try again shortly.'})}
}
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
