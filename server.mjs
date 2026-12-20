import http from 'node:http';
import {createReadStream, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createHmac, timingSafeEqual, randomBytes} from 'node:crypto';
const root=fileURLToPath(new URL('.',import.meta.url));
const host='0.0.0.0',port=Number(process.env.PORT||18768);
const password=String(process.env.ADMIN_PASSWORD||'');
if(password.length<12){console.error('Set ADMIN_PASSWORD (at least 12 characters).');process.exit(1);}
const origin=process.env.RENDER_EXTERNAL_URL||process.env.PUBLIC_ORIGIN||`http://localhost:${port}`;
const secure=origin.startsWith('https:');
const token=createHmac('sha256',randomBytes(32)).update(password).digest('hex');
const usernameDefault=String(process.env.TIKTOK_USERNAME||'').trim().replace(/^@/,'');
const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
function authorized(req){return (req.headers.cookie||'').split(';').some(c=>{const [k,v]=c.trim().split('=');return k==='nb_session'&&equal(v||'',token);});}
const loginPage=`<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><title>Neon Battle Mobile</title><style>body{background:#080b13;color:#eee;font:18px system-ui;max-width:380px;margin:12vh auto;padding:24px}input,button{box-sizing:border-box;width:100%;padding:14px;font:inherit;border-radius:12px;margin:8px 0}button{background:#b4d7fa;color:#101827}</style><h1>NEON BATTLE</h1><p>Приватний доступ до гри. Увійди до початку ефіру.</p><form method="post" action="/login"><input name="password" type="password" autocomplete="current-password" placeholder="Пароль гри" required><button>Увійти</button></form></html>`;
let failed=0, lockedUntil=0;
async function login(req,res){if(req.method==='GET'){if(authorized(req)){res.writeHead(303,{Location:'/'});return res.end();}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(loginPage);}if(req.method!=='POST'||req.headers.origin!==origin){res.writeHead(403);return res.end();}if(Date.now()<lockedUntil){res.writeHead(429);return res.end('Try again in 60 seconds.');}let body='';for await(const chunk of req){body+=chunk;if(body.length>4096){res.writeHead(413);return res.end();}}if(!equal(new URLSearchParams(body).get('password')||'',password)){if(++failed>=8){failed=0;lockedUntil=Date.now()+60000;}res.writeHead(401,{'Content-Type':'text/html; charset=utf-8'});return res.end(loginPage);}failed=0;res.writeHead(303,{'Location':'/','Set-Cookie':`nb_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure?'; Secure':''}`});res.end();}
const clients=new Set();let status={state:'demo',message:'Сервер готовий. Нік TikTok не налаштовано.'};let metrics={received:0,forwarded:0,invalid:0,reconnects:0};
function broadcast(event,data){const payload=(event?'event: '+event+'\n':'')+'data: '+JSON.stringify(data)+'\n\n';for(const c of clients){if(c.writableLength>262144){c.destroy();clients.delete(c)}else c.write(payload)}}
function state(s,message){status={state:s,message};broadcast('state',status);console.log(s,message)}
const mime={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.mp4':'video/mp4','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8'};
const publicAssets=new Set(['/manifest.webmanifest','/icon.png','/icon-512.png','/apple-touch-icon.png']);
const files=new Set(['/index.html','/battle.js',...publicAssets]);
const server=http.createServer((req,res)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');if(req.url==='/healthz'){res.writeHead(200);return res.end('ok');}if(req.url==='/login'){login(req,res).catch(()=>{if(!res.headersSent)res.writeHead(400);res.end();});return;}if(!authorized(req)&&!(['GET','HEAD'].includes(req.method)&&publicAssets.has(req.url.split('?')[0]))){if(req.url==='/'||req.url.startsWith('/?')){res.writeHead(303,{Location:'/login'});return res.end();}res.writeHead(401);return res.end();}if(req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403);res.end();return;}if(req.url.startsWith('/mac/')){control(req,res);return}if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return}let path;try{path=new URL(req.url,'http://localhost').pathname}catch{res.writeHead(400);res.end();return}if(path==='/events'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive','X-Accel-Buffering':'no'});res.write('retry: 4000\nevent: state\ndata: '+JSON.stringify({...status,metrics})+'\n\n');clients.add(res);req.on('close',()=>clients.delete(res));return}if(path==='/')path='/index.html';if(!files.has(path)){res.writeHead(404);res.end();return}const file=join(root,path.slice(1));let size;try{size=statSync(file).size}catch{res.writeHead(404);res.end();return}let start=0,end=size-1,code=200;const range=req.headers.range;if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return}if(m[1]){start=+m[1];end=m[2]?Math.min(+m[2],size-1):size-1}else{start=Math.max(0,size-Number(m[2]));}if(start>end||start>=size){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return}code=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`)}res.writeHead(code,{'Content-Type':mime[path.slice(path.lastIndexOf('.'))]||'application/octet-stream','Accept-Ranges':'bytes','Content-Length':end-start+1});if(req.method==='HEAD'){res.end();return}const stream=createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res)});
server.listen(port,host,()=>console.log('NEON BATTLE MOBILE listening on '+port));setInterval(()=>{for(const c of clients)c.write(': ping\n\n')},15000).unref();

let connector=null,generation=0,retryTimer=null,retryCount=0,desired=false;
function json(res,code,value){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
async function disconnect(){desired=false;clearTimeout(retryTimer);retryTimer=null;generation++;const previous=connector;connector=null;if(previous){try{await previous.disconnect()}catch{}}}
function scheduleReconnect(username,apiKey,id){if(!desired||id!==generation||retryTimer)return;if(retryCount>=5){state('offline','Автопідключення зупинено після 5 спроб. Перевір ефір і натисни START.');return;}const delay=Math.min(60,15*2**retryCount);retryCount++;state('connecting',`Зв’язок втрачено. Повтор через ${delay} с (спроба ${retryCount}/5).`);retryTimer=setTimeout(async()=>{retryTimer=null;if(!desired||id!==generation)return;const reconnectGeneration=++generation;const previous=connector;connector=null;try{await previous?.disconnect()}catch{}if(!desired||reconnectGeneration!==generation)return;metrics.reconnects++;startTikTok(username,apiKey,true);},delay*1000);}
async function startTikTok(username,apiKey,retrying=false){const id=++generation;state('connecting','Підключаємося до активного TikTok LIVE…');try{
 const lib=await import('tiktok-live-connector');if(id!==generation)return;
 const C=lib.TikTokLiveConnection||lib.WebcastPushConnection;
 // v2.5.0 requires signApiKey, not apiKey. Reset the singleton before a new connection.
 if(lib.SignConfig){lib.SignConfig.apiKey=apiKey||undefined;lib.SignConfig.cachedInstance=undefined;}
 const options={processInitialData:false,enableExtendedGiftInfo:false,...(apiKey?{signApiKey:apiKey}:{})};
 console.log('Connector v2.5.0: API key '+(apiKey?'configured':'not configured')+'; extended gift lookup OFF');
 const conn=new C(username,options);connector=conn;
 conn.on(lib.WebcastEvent?.CHAT||'chat',d=>{if(id===generation){let comment=String(d.comment??d.content??'').slice(0,500);const u=d.user||{};metrics.received++;broadcast('',{kind:'comment',comment,id:String(d.msgId??d.messageId??d.common?.msgId??''),user:String(u.uniqueId??d.uniqueId??u.nickname??'Viewer')});metrics.forwarded++;broadcast('metrics',metrics);}});
 conn.on('disconnected',()=>{if(id===generation&&desired)scheduleReconnect(username,apiKey,id);});
 conn.on(lib.WebcastEvent?.STREAM_END||'streamEnd',()=>{if(id!==generation)return;desired=false;clearTimeout(retryTimer);retryTimer=null;state('offline','TikTok LIVE завершено. Запусти новий ефір і натисни START.');});
 conn.on('error',e=>{if(id===generation)logConnectorError(e,apiKey);});
 await conn.connect();if(id!==generation){try{await conn.disconnect()}catch{};return;}if(!desired)return;clearTimeout(retryTimer);retryTimer=null;retryCount=0;state('online','Справжній TikTok LIVE підключено. Очікуємо коментарі.');
 }catch(e){if(id!==generation)return;const missing=e?.code==='ERR_MODULE_NOT_FOUND';state('offline',missing?'Модуль коментарів не встановився. Перевір журнал збірки Render. Демо доступне.':'TikTok LIVE недоступний. Перевір, чи ефір активний, нікнейм правильний та чи потрібен ключ Euler Stream. Натисни START після перевірки.');logConnectorError(e,apiKey);if(!missing && /not live|offline|not currently live|live stream is not/i.test(String(e?.message||'')))scheduleReconnect(username,apiKey,id);}}
function logConnectorError(e,key){
 // Do not log request/response objects, URLs, credentials or arbitrary upstream bodies.
 const name=String(e?.name||'Error').replace(/[^A-Za-z0-9_]/g,'').slice(0,80);
 const code=String(e?.code||'').replace(/[^A-Za-z0-9_]/g,'').slice(0,50);
 const msg=String(e?.message||'');
 const reason=/business plan|pro plan|premium|permission|forbidden/i.test(msg)?'Provider permission/plan':/rate.limit|too many|429/i.test(msg)?'Rate limit':/invalid.*key|unauthorized|401/i.test(msg)?'API authorization':/missing tokens/i.test(msg)?'Missing tokens in provider response':/offline|not live/i.test(msg)?'LIVE offline':/timeout|timed out/i.test(msg)?'Timeout':'Unclassified provider/connector error';
 console.error('Connector error:',name,code,reason);
}
async function control(req,res){
 const url=req.url;if(url==='/mac/status'&&req.method==='GET')return json(res,200,{mobile:true,...status,metrics,username:usernameDefault});
 if(req.method!=='POST'||req.headers.origin!==origin||!String(req.headers['content-type']).startsWith('application/json'))return json(res,403,{message:'Запит відхилено.'});
 if(!['/mac/start','/mac/stop'].includes(url))return json(res,404,{message:'Не знайдено.'});
 let raw='';try{for await(const chunk of req){raw+=chunk;if(raw.length>4096)return json(res,413,{message:'Запит завеликий.'});}const data=JSON.parse(raw||'{}');
 if(url==='/mac/stop'){await disconnect();state('demo','Демо: немає підключення до TikTok.');return json(res,200,status);}
 const username=String(data.username||usernameDefault).trim().replace(/^@/,'');const key=String(process.env.EULER_API_KEY||'').trim();if(!/^[A-Za-z0-9._]{2,24}$/.test(username)||key.length>1024)return json(res,400,{message:'Перевір TikTok-нікнейм або ключ API.'});
 await disconnect();metrics={received:0,forwarded:0,invalid:0,reconnects:0};retryCount=0;desired=true;startTikTok(username,key);return json(res,202,status);
 }catch{return json(res,400,{message:'Некоректний запит.'});}}
server.on('error',e=>{console.error('Не вдалося запустити хмарний сервер:',e.code||e.message);process.exitCode=1;});
