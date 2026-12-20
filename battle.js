'use strict';
const W=720,H=1280,C=44,R=58,S=13, X=(W-C*S)/2,Y=260, B=1,P=2;
const $=id=>document.getElementById(id), cv=$('scene'),ctx=cv.getContext('2d',{alpha:false});
const colors=['','#40cfff','#ff72b9'], bright=['','#c2f7ff','#ffe2f2'];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t;
const mask=new Uint8Array(C*R), cells=new Uint8Array(C*R), flash=new Float32Array(C*R);const valid=[];
for(let r=0;r<R;r++){let q=Math.abs((r+.5)/R*2-1);let half=9.5+12.4*Math.pow(q,0.64);for(let c=0;c<C;c++)if(Math.abs(c+.5-C/2)<half){let i=r*C+c;mask[i]=1;valid.push(i);}}
const bonuses=new Uint8Array(C*R), bonusColors={2:['#60d9ff','#102e46'],3:['#75f5a1','#123b2b'],4:['#d4a0ff','#342044'],5:['#ffe18a','#4a3313']};
const BONUS_RADIUS=11.5;let bonusIndices=[],bonusQueue=[0,0,0],bonusFired=[0,0,0], multiplier=[1,1,1], shotOrder=[], shotHead=0, muzzleFlashes=[];
const adjacent=i=>{let c=i%C,r=(i/C)|0;return [c>0?i-1:-1,c<C-1?i+1:-1,r>0?i-C:-1,r<R-1?i+C:-1].filter(n=>n>=0&&mask[n]);};
const neighbors=Array.from({length:C*R},(_,i)=>mask[i]?adjacent(i):[]);
const center=i=>[X+(i%C+.5)*S,Y+(((i/C)|0)+.5)*S];
let bonusRng=(Date.now()>>>0)||1, bonusHits=[0,0,0], bonusExtra=[0,0,0], bonusLast=null, bonusPops=[], shotCooldown=0, clock=0, rng=0x70c4189, round=0, hp=[0,25,25], baseFlash=[0,0,0], elapsed=0, phase='playing',endWait=0, winner=0, counts=[0,0,0],queue=[0,0,0],accepted=[0,0,0], fired=[0,0,0], hits=[0,0,0], misses=[0,0,0], dropped=0, shots=[], sparks=[], charge=[0,0,0],lastTeam=0,lastAt=0,lastText='', wins=[0,0,0], demo=false,demoAt=0, connected=false, liveSession=false, es=null,manual=false, sound=false,audio=null,audioBus=null,countdownTick=0,victoryCupBursts=[];
function random(){rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;}
function placeBonuses(){
  bonuses.fill(0);bonusIndices=[];
  const shuffle=a=>{for(let i=a.length-1;i>0;i--){bonusRng=(Math.imul(bonusRng,1664525)+1013904223)>>>0;let j=Math.floor(bonusRng/4294967296*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  for(const [m,n,lo,hi] of [[5,1,27,27],[4,2,25,26],[3,3,22,24],[2,4,19,21]]){
    const pool=shuffle(valid.filter(i=>{let r=(i/C)|0,c=i%C;return r>=lo&&r<=hi&&Math.abs(c+.5-C/2)<10.5&&cells[i]===B&&cells[C*R-1-i]===P;}));
    let placed=0;for(const i of pool){const j=C*R-1-i;const far=k=>{let [x,y]=center(k);return bonusIndices.every(q=>{let [a,b]=center(q);return (x-a)**2+(y-b)**2>=30**2;});};if(!far(i)||!far(j))continue;for(const k of [i,j]){bonuses[k]=m;bonusIndices.push(k);counts[cells[k]]--;counts[0]++;cells[k]=0;}if(++placed===n)break;}
  }
}
function reset(){const pending=[0,0,0];round++;hp=[0,25,25];baseFlash=[0,0,0];elapsed=0;phase='playing';endWait=0;winner=0;counts=[0,0,0];queue=pending;accepted=[...pending];fired=[0,0,0];hits=[0,0,0];dropped=0;shots=[];sparks=[];charge=[0,0,0];flash.fill(0);cells.fill(0);lastText='';lastAt=0;lastTeam=0;misses=[0,0,0];for(const i of valid){let r=(i/C)|0;if(r>=19&&r<=38){cells[i]=r<R/2?B:P;counts[cells[i]]++;}else counts[0]++;}placeBonuses();bonusHits=[0,0,0];bonusExtra=[0,0,0];bonusQueue=[0,0,0];bonusFired=[0,0,0];multiplier=[1,1,1];shotOrder=[];shotHead=0;muzzleFlashes=[];bonusLast=null;bonusPops=[];shotCooldown=0;countdownTick=0;victoryCupBursts=[];updateStats();}
// One comment can repeat one team name, but awards at most one shot. Mixed teams and unrelated text are rejected.
function parse(text){let n=[0,0,0],cmd=String(text).trim().toLowerCase();if(/^boy(?:\s+boy)*$/.test(cmd))n[B]=1;else if(/^girl(?:\s+girl)*$/.test(cmd))n[P]=1;return n;}
const seen=new Set(), seenOrder=[];
function submit(text,user='',id=''){if(id){if(seen.has(id))return [0,0,0];seen.add(id);seenOrder.push(id);if(seenOrder.length>10000)seen.delete(seenOrder.shift());}if(phase!=='playing')return [0,0,0];let n=parse(text);for(let t of [B,P]){if(!n[t])continue;let m=multiplier[t],extra=m-1;queue[t]+=m;accepted[t]++;bonusExtra[t]+=extra;bonusQueue[t]+=extra;shotOrder.push({t,remaining:m,first:true});lastTeam=t;lastAt=clock;lastText=(t===B?'BOY':'GIRL')+'  +'+m;}updateStats();return n;}
function turret(t,at=clock){let x=W/2+Math.sin(at*(t===B?.78:.91)+(t===B?0:2.1))*105;let y=t===B?Y+73:Y+R*S-73;return [x,y];}
// Each accepted comment snapshots its team multiplier; queued batches retain their original size.
function fire(t,angle=0){if(shots.length>=240||queue[t]<=0)return false;let [x,y]=turret(t),dir=t===B?1:-1;let vx=Math.sin(angle)*860,vy=dir*Math.cos(angle)*860;let batch=shotOrder[shotHead];if(!batch||batch.t!==t)return false;let isBonus=!batch.first;batch.first=false;if(--batch.remaining===0){shotHead++;if(shotHead>=1024&&shotHead*2>=shotOrder.length){shotOrder=shotOrder.slice(shotHead);shotHead=0;}}if(isBonus){bonusQueue[t]--;bonusFired[t]++;}const muzzleY=y+dir*43;shots.push({t,x,y:muzzleY+dir*4.5,dir,vx,vy,isBonus,distance:0});muzzleFlashes.push({t,x,y:muzzleY,dir,at:clock});queue[t]--;fired[t]++;if(sound)shotFx(t,isBonus);return true;}
// Global FIFO: finish the oldest comment batch before starting the next.
function dispatch(dt){shotCooldown=Math.max(0,shotCooldown-dt);if(shotCooldown>0)return;const batch=shotOrder[shotHead];if(batch&&fire(batch.t,((fired[batch.t]%5)-2)*.048))shotCooldown=.065;}
function particles(x,y,t,n=9){for(let j=0;j<n;j++){let a=random()*Math.PI*2,v=25+random()*150;sparks.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,t,life:.25+random()*.32,max:.57});}if(sparks.length>700)sparks.splice(0,sparks.length-700);}
// Sweep through every crossed cell; then check the moving target, never a base line.
// A token changes the multiplier for future accepted comments, never existing shots.
function collectBonus(i,o){let m=bonuses[i];if(!m||o.isBonus)return false;bonuses[i]=0;const t=o.t;multiplier[t]=m;bonusHits[t]++;bonusLast={t,m,at:clock};let [x,y]=center(i);bonusPops.push({x,y,m,at:clock});particles(x,y,t,30);updateStats();if(sound)bonusFx(m);return true;}
function advance(o,dt){let target=o.t===B?P:B;let travel=860*dt,steps=Math.max(1,Math.ceil(travel/(S/5)));for(let k=0;k<steps;k++){o.x+=o.vx*dt/steps;o.y+=o.vy*dt/steps;o.distance+=travel/steps;
if(!o.isBonus){for(const i of bonusIndices){if(!bonuses[i])continue;let [x,y]=center(i);if((o.x-x)**2+(o.y-y)**2<=(BONUS_RADIUS+2)**2&&collectBonus(i,o))return true;}}
let col=Math.floor((o.x-X)/S),row=Math.floor((o.y-Y)/S);if(col>=0&&col<C&&row>=0&&row<R){let i=row*C+col;if(mask[i]&&cells[i]){counts[cells[i]]--;counts[0]++;cells[i]=0;flash[i]=1;hits[o.t]++;particles(o.x,o.y,o.t,9);if(sound)blockFx(o.t);return true;}}
let [tx,ty]=turret(target,clock-dt+dt*(k+1)/steps);if((o.x-tx)**2+(o.y-ty)**2<=28**2){hp[target]=Math.max(0,hp[target]-1);baseFlash[target]=1;particles(o.x,o.y,o.t,22);if(sound)targetFx(o.t);if(hp[target]===0)finish(o.t);return true;}
if(o.y<Y||o.y>Y+R*S||o.x<X||o.x>X+C*S){misses[o.t]++;return true;}}return false;}
function finish(t){if(phase!=='playing'||hp[t===B?P:B]!==0)return;phase='finished';winner=t;wins[t]++;endWait=5;shots=[];queue=[0,0,0];bonusQueue=[0,0,0];multiplier=[1,1,1];shotOrder=[];shotHead=0;muzzleFlashes=[];charge=[0,0,0];countdownTick=Math.ceil(endWait);victoryCupBursts=[];for(let i=0;i<26;i++){let a=i/26*Math.PI*2,v=45+random()*90;victoryCupBursts.push({a,v,life:1+random()*.5,max:1.4+random()*.6});}updateStats();if(sound)victoryFx(t);}
function step(dt){clock+=dt;if(demo&&!connected&&phase==='playing'){demoAt-=dt;if(demoAt<=0){let a=random()<.52?B:P;let count=1+(random()*9|0);for(let j=0;j<count;j++)submit(a===B?'boy':'girl','Demo');demoAt=.24+random()*.55;}}if(phase==='playing'){elapsed+=dt;// Advance existing projectiles before spawning a new one at the muzzle.
for(let i=0;i<shots.length&&phase==='playing';){let o=shots[i],done=advance(o,dt);if(phase!=='playing')break;if(done)shots.splice(i,1);else i++;}if(phase==='playing')dispatch(dt);}else{endWait-=dt;let tick=Math.max(0,Math.ceil(endWait));if(sound&&phase==='finished'&&tick>0&&tick!==countdownTick&&tick<=3)countdownFx(tick);countdownTick=tick;if(endWait<=0)reset();}bonusPops=bonusPops.filter(p=>clock-p.at<.85);muzzleFlashes=muzzleFlashes.filter(f=>clock-f.at<.09);for(let t of [B,P])baseFlash[t]=Math.max(0,baseFlash[t]-dt*3);for(let i of valid)flash[i]=Math.max(0,flash[i]-dt*2.7);for(let i=sparks.length-1;i>=0;i--){let s=sparks[i];s.x+=s.vx*dt;s.y+=s.vy*dt;s.life-=dt;if(s.life<=0)sparks.splice(i,1);}for(let i=victoryCupBursts.length-1;i>=0;i--){let p=victoryCupBursts[i];p.life-=dt;if(p.life<=0)victoryCupBursts.splice(i,1);}}
function ensureAudio(){if(!audio){audio=new (window.AudioContext||window.webkitAudioContext)();audioBus=audio.createMediaStreamDestination();}return audio;}
function tone(freq,dur,vol,type='sine',offset=0){if(!audio||audio.state!=='running')return;let t=audio.currentTime+offset,o=audio.createOscillator(),g=audio.createGain(),f=audio.createBiquadFilter();o.type=type;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(Math.max(40,freq*.65),t+dur);f.type='lowpass';f.frequency.value=2200;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);o.connect(f);f.connect(g);g.connect(audio.destination);if(audioBus)g.connect(audioBus);o.start(t);o.stop(t+dur+.01);}
function shotFx(t,isBonus){tone(t===B?700:620,.06,isBonus?.055:.04,isBonus?'sawtooth':'triangle');tone(t===B?280:250,.08,isBonus?.018:.014,'sine',.005);}
function blockFx(t){tone(t===B?210:180,.05,.025,'square');tone(120,.06,.015,'triangle',.01);}
function bonusFx(m){tone(520+m*80,.14,.05,'sine');tone(780+m*120,.24,.035,'triangle',.06);}
function targetFx(t){tone(t===B?160:140,.16,.06,'sawtooth');tone(t===B?320:280,.1,.025,'triangle',.03);}
function victoryFx(t){[523,659,784,1046].forEach((f,i)=>tone(f*(t===P?0.95:1),.32,.055,'sine',i*.1));tone(1568,.55,.03,'triangle',.18);}
function countdownFx(n){tone(420+n*40,.08,.035,'square');}
async function enableSound(on=true){ensureAudio();await audio.resume();sound=on;$('sound').textContent=sound?'Звук: увімк.':'Звук: вимк.';return sound;}
function captureStream(fps=30){const vs=cv.captureStream(fps);const ms=new MediaStream();for(const tr of vs.getVideoTracks())ms.addTrack(tr);if(audioBus)for(const tr of audioBus.stream.getAudioTracks())ms.addTrack(tr);return ms;}
function rr(x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
function text(s,x,y,size,color='#e9f4ff',weight=600,align='center'){ctx.fillStyle=color;ctx.font=`${weight} ${size}px -apple-system,BlinkMacSystemFont,Arial,sans-serif`;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(s,x,y);}

function drawCupIcon(x,y,color,scale=1){
  ctx.save();
  ctx.translate(x,y);
  ctx.strokeStyle=color;
  ctx.fillStyle=color+'22';
  ctx.lineWidth=1.8*scale;
  rr(-7*scale,-8*scale,14*scale,10*scale,3*scale);ctx.fill();ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3.5*scale,2*scale);ctx.lineTo(-1.5*scale,8*scale);ctx.lineTo(1.5*scale,8*scale);ctx.lineTo(3.5*scale,2*scale);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-6.5*scale,8.5*scale);ctx.lineTo(6.5*scale,8.5*scale);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-9*scale,-3*scale,4*scale,-1.2,1.2);ctx.stroke();
  ctx.beginPath();
  ctx.arc(9*scale,-3*scale,4*scale,1.94,4.34);ctx.stroke();
  ctx.restore();
}
function drawGoldenCupIcon(x,y,color='#ffd66b',scale=1){
  ctx.save();
  ctx.translate(x,y);
  let g=ctx.createLinearGradient(0,-11*scale,0,13*scale);
  g.addColorStop(0,'#fff5b7');g.addColorStop(.38,'#ffd45a');g.addColorStop(1,'#b67718');
  ctx.shadowColor='#ffd45a';ctx.shadowBlur=14*scale;
  ctx.fillStyle=g;ctx.strokeStyle='#ffeeb0';ctx.lineWidth=2*scale;
  rr(-10*scale,-10*scale,20*scale,13*scale,4*scale);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(-4*scale,3*scale);ctx.lineTo(-2*scale,11*scale);ctx.lineTo(2*scale,11*scale);ctx.lineTo(4*scale,3*scale);ctx.closePath();ctx.fill();ctx.stroke();
  rr(-10*scale,11*scale,20*scale,3.7*scale,2*scale);ctx.fill();
  ctx.beginPath();ctx.arc(-12*scale,-3*scale,5*scale,-1.15,1.15);ctx.stroke();
  ctx.beginPath();ctx.arc(12*scale,-3*scale,5*scale,2.0,4.28);ctx.stroke();
  ctx.fillStyle='rgba(255,255,255,.24)';ctx.beginPath();ctx.ellipse(-3.2*scale,-5*scale,3.8*scale,2.1*scale,-0.5,0,Math.PI*2);ctx.fill();
  ctx.restore();
}
function drawVictoryCup(x,y,scale=1){
  ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
  const rg=ctx.createRadialGradient(0,-10,3,0,5,80);rg.addColorStop(0,'rgba(255,241,170,.6)');rg.addColorStop(1,'rgba(255,180,30,0)');
  ctx.fillStyle=rg;ctx.fillRect(-85,-95,170,170);
  drawGoldenCupIcon(0,0,'#ffd66b',3.3);
  for(const p of victoryCupBursts){let a=clamp(p.life/p.max,0,1),r=(1-a)*p.v*1.8;ctx.globalAlpha=a;ctx.fillStyle='#ffd66b';ctx.shadowColor='#ffd66b';ctx.shadowBlur=10;ctx.beginPath();ctx.arc(Math.cos(p.a)*r,Math.sin(p.a)*r,3.4+2*a,0,Math.PI*2);ctx.fill();}
  ctx.restore();ctx.globalAlpha=1;
}

function glowLine(x1,y1,x2,y2,c,w=2){ctx.strokeStyle=c;ctx.lineWidth=w;ctx.shadowColor=c;ctx.shadowBlur=12;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.shadowBlur=0;}
const bg=document.createElement('canvas');bg.width=W;bg.height=H;const b=bg.getContext('2d');let gg=b.createLinearGradient(0,0,0,H);gg.addColorStop(0,'#071424');gg.addColorStop(.5,'#050810');gg.addColorStop(1,'#1b0b20');b.fillStyle=gg;b.fillRect(0,0,W,H);for(let i=0;i<150;i++){let x=random()*W,y=random()*H;b.fillStyle=`rgba(181,215,255,${.015+random()*.095})`;b.fillRect(x,y,1+random()*1.5,1+random()*1.5);}
const edges=[];for(let i of valid){let c=i%C,r=(i/C)|0,x=X+c*S,y=Y+r*S;for(const [n,x1,y1,x2,y2] of [[c===0?-1:i-1,x,y,x,y+S],[c===C-1?-1:i+1,x+S,y,x+S,y+S],[r===0?-1:i-C,x,y,x+S,y],[r===R-1?-1:i+C,x,y+S,x+S,y+S]])if(n<0||!mask[n]||i<n)edges.push({i,n,x1,y1,x2,y2});}
function drawTurret(t){let [x,y]=turret(t),sgn=t===B?1:-1;ctx.save();ctx.translate(x,y);let g=ctx.createRadialGradient(0,0,4,0,0,49);g.addColorStop(0,colors[t]+'45');g.addColorStop(1,colors[t]+'00');ctx.fillStyle=g;ctx.fillRect(-50,-50,100,100);ctx.shadowColor=colors[t];ctx.shadowBlur=17;ctx.strokeStyle=baseFlash[t]>.1?'#ffffff':colors[t];ctx.lineWidth=3+baseFlash[t]*2;ctx.fillStyle=baseFlash[t]>.1?colors[t]+'55':'#0a1525';ctx.beginPath();ctx.arc(0,0,28,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.strokeStyle=bright[t];ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(0,0,22,0,Math.PI*2);ctx.stroke();ctx.fillStyle=colors[t];rr(-8,sgn>0?23:-43,16,20,4);ctx.fill();ctx.fillStyle=bright[t];ctx.beginPath();ctx.arc(0,0,7+2*Math.sin(clock*5),0,Math.PI*2);ctx.fill();ctx.restore();}
function render(){ctx.drawImage(bg,0,0);text('N E O N  /  B A T T L E',W/2,58,22,'#b5c8dc',600);text('BOY',150,115,43,colors[B],800);text('GIRL',570,115,43,colors[P],800);text(hp[B]+' HP',150,169,44,'#e1faff',750);text(hp[P]+' HP',570,169,44,'#ffecf6',750);text('ROUND '+round,360,139,22,'#ebf3ff',650);for(let t of [B,P]){let cx=t===B?150:570,x=cx-115;let m=multiplier[t],mc=m===1?'#8193aa':bonusColors[m][0];rr(cx-37,64,74,26,13);ctx.fillStyle=mc+'20';ctx.fill();ctx.strokeStyle=mc;ctx.lineWidth=1.2;ctx.stroke();text('×'+m,cx,77,18,mc,800);rr(cx-98,194,196,30,15);ctx.fillStyle=colors[t]+'15';ctx.fill();ctx.strokeStyle=colors[t]+'b0';ctx.lineWidth=1.3;ctx.stroke();drawCupIcon(cx-58,209,colors[t],0.95);text('WINS  '+wins[t],cx+12,209,17,colors[t],750);rr(x,235,230,9,4);ctx.fillStyle='#243146';ctx.fill();ctx.save();ctx.clip();ctx.fillStyle=colors[t];ctx.fillRect(x,235,230*hp[t]/25,9);ctx.restore();}
for(let i of valid){let t=cells[i],c=i%C,r=(i/C)|0,x=X+c*S,y=Y+r*S,zone=r<R/2?B:P;ctx.fillStyle=zone===B?'#0c2036':'#291326';ctx.fillRect(x+.4,y+.4,S-.8,S-.8);if(t){let grad=ctx.createLinearGradient(x,y,x+S,y+S);grad.addColorStop(0,t===B?'#2a779b':'#9b456f');grad.addColorStop(1,t===B?'#164360':'#5c2146');ctx.fillStyle=grad;ctx.fillRect(x+.5,y+.5,S-1,S-1);ctx.strokeStyle=t===B?'#4a91b0':'#b86593';ctx.lineWidth=.65;ctx.strokeRect(x+.8,y+.8,S-1.6,S-1.6);}if(flash[i]>0){ctx.fillStyle='#ffffff'+Math.round(flash[i]*140).toString(16).padStart(2,'0');ctx.fillRect(x,y,S,S);}}
ctx.lineCap='round';for(let e of edges){let t=cells[e.i],zone=((e.i/C)|0)<R/2?B:P;if(e.n<0||!mask[e.n])glowLine(e.x1,e.y1,e.x2,e.y2,colors[zone],1.6);else if((!!t)!=(!!cells[e.n]))glowLine(e.x1,e.y1,e.x2,e.y2,colors[t||cells[e.n]],1.65);}
// Distinct circular tokens with a readable centre, a pulsing outer ring and a fixed hit radius.
for(const i of bonusIndices){let m=bonuses[i];if(!m)continue;let [x,y]=center(i),[light,dark]=bonusColors[m];let pulse=.5+.5*Math.sin(clock*4+i*.17);ctx.save();ctx.shadowColor=light;ctx.shadowBlur=8+pulse*8;ctx.strokeStyle=light;ctx.lineWidth=1.6;ctx.fillStyle=dark;ctx.beginPath();ctx.arc(x,y,BONUS_RADIUS,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.globalAlpha=.35+pulse*.35;ctx.lineWidth=.8;ctx.beginPath();ctx.arc(x,y,BONUS_RADIUS+2.7,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;text('×'+m,x,y+.5,13,light,850);ctx.restore();}
// Only the moving circular turret is damageable.
for(let t of [B,P])drawTurret(t);
// Muzzle flash and tapered rear trail make the outward direction unambiguous.
for(let f of muzzleFlashes){let a=clamp(1-(clock-f.at)/.09,0,1);ctx.save();ctx.globalAlpha=a;let g=ctx.createRadialGradient(f.x,f.y+f.dir*6,0,f.x,f.y+f.dir*6,19);g.addColorStop(0,bright[f.t]);g.addColorStop(.28,colors[f.t]+'bb');g.addColorStop(1,colors[f.t]+'00');ctx.fillStyle=g;ctx.fillRect(f.x-20,f.y+f.dir*6-20,40,40);ctx.fillStyle=bright[f.t];ctx.beginPath();ctx.ellipse(f.x,f.y+f.dir*5,4,8,0,0,Math.PI*2);ctx.fill();ctx.restore();}
for(let o of shots){let ux=o.vx/860,uy=o.vy/860,len=Math.min(o.distance,34),tx=o.x-ux*len,ty=o.y-uy*len;ctx.save();if(len>.1){let g=ctx.createLinearGradient(tx,ty,o.x,o.y);g.addColorStop(0,colors[o.t]+'00');g.addColorStop(.65,colors[o.t]+'99');g.addColorStop(1,colors[o.t]);ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(o.x-uy*3.4,o.y+ux*3.4);ctx.lineTo(o.x+uy*3.4,o.y-ux*3.4);ctx.closePath();ctx.fill();}ctx.shadowColor=colors[o.t];ctx.shadowBlur=11;ctx.fillStyle=bright[o.t];ctx.beginPath();ctx.ellipse(o.x,o.y,3.7,5.4,Math.atan2(-ux,uy),0,Math.PI*2);ctx.fill();ctx.restore();}for(let s of sparks){ctx.globalAlpha=clamp(s.life/s.max,0,1);ctx.fillStyle=bright[s.t];ctx.fillRect(s.x,s.y,2.4,2.4);}ctx.globalAlpha=1;
for(let p of bonusPops){let age=clock-p.at;ctx.globalAlpha=clamp(1-age/.85,0,1);ctx.shadowColor='#ffcf60';ctx.shadowBlur=14;ctx.strokeStyle=bonusColors[p.m][0];ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,12+age*55,0,Math.PI*2);ctx.stroke();text('×'+p.m,p.x,p.y-12-age*42,21,bonusColors[p.m][0],850);ctx.shadowBlur=0;}ctx.globalAlpha=1;
if(phase==='finished'){ctx.fillStyle='#050810c6';ctx.fillRect(0,355,W,410);drawVictoryCup(360,470,1);text(winner?(winner===B?'BOY':'GIRL')+' WINS':'DRAW',360,585,61,winner?colors[winner]:'#ffffff',800);text(hp[B]+' HP  :  '+hp[P]+' HP',360,648,38,'#ffffff',650);text('NEXT ROUND IN '+Math.max(1,Math.ceil(endWait))+' s',360,715,23,'#c7d4e5');}}
function updateStats(){$('boy').textContent='BOY × '+multiplier[B];$('girl').textContent='GIRL × '+multiplier[P];$('stats').textContent=`BOY ×${multiplier[B]}: ${accepted[B]} прийнято / ${queue[B]} у черзі · GIRL ×${multiplier[P]}: ${accepted[P]} / ${queue[P]} · Бонуси: ${bonusHits[B]} / ${bonusHits[P]} · Бонусні постріли: ${bonusExtra[B]} / ${bonusExtra[P]}`;}
const mobile=matchMedia('(pointer:coarse)').matches;let last=performance.now(), uiAt=0,lastPaint=0;function loop(t){let dt=clamp((t-last)/1000,0,.1);last=t;if(!manual){step(dt);if(!mobile||t-lastPaint>=32){render();lastPaint=t;}if(clock-uiAt>.5){updateStats();uiAt=clock;}}requestAnimationFrame(loop);}
function clean(on){document.body.classList.toggle('clean',on);}$('clean').onclick=()=>clean(true);$('exit').onclick=()=>clean(false);addEventListener('keydown',e=>{if(e.key==='Escape')clean(false);});if(new URLSearchParams(location.search).has('clean'))clean(true);
function demoSet(on){demo=on;demoAt=0;$('demo').textContent=on?'Демо: стоп':'Демо: старт';}$('demo').onclick=()=>{if(!connected)demoSet(!demo);};$('boy').onclick=()=>{if(!connected)submit('boy');};$('girl').onclick=()=>{if(!connected)submit('girl');};$('send').onclick=()=>{if(!connected){submit($('comment').value);$('comment').value='';}};$('comment').onkeydown=e=>{if(e.key==='Enter')$('send').click();};$('reset').onclick=()=>reset(false);$('sound').onclick=async()=>{await enableSound(!sound);};
async function post(path,data){let r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});let j=await r.json();if(!r.ok)throw Error(j.message||'Помилка');return j;}
if(['http:','https:'].includes(location.protocol)){es=new EventSource('/events');es.addEventListener('state',e=>{let d=JSON.parse(e.data);let was=connected;connected=d.state==='online';if(connected){demoSet(false);if(!liveSession){reset();liveSession=true;}}$('status').textContent=d.message;});es.onmessage=e=>{try{let d=JSON.parse(e.data);if(connected&&d.kind==='comment')submit(d.comment,d.user,d.id);}catch{}};es.onerror=()=>{connected=false;$('status').textContent='Хмарний сервер недоступний. Очікуємо відновлення.';};}
$('connect').onclick=async()=>{if(location.protocol==='file:'){$('status').textContent='Для LIVE відкрий HTTPS-адресу хмарного сервера.';return;}try{demoSet(false);liveSession=false;await post('/mac/start',{username:$('username').value});}catch(e){$('status').textContent=e.message;}};$('stop').onclick=async()=>{try{await post('/mac/stop',{});}catch{connected=false;}};
if(location.protocol==='https:'||location.protocol==='http:')fetch('/mac/status').then(r=>r.json()).then(d=>{if(d.username&&!$('username').value)$('username').value=d.username;}).catch(()=>{});
reset();render();requestAnimationFrame(loop);window.battle={parse,submit,reset,step,render,manual:on=>manual=on,demo:demoSet,enableSound,captureStream,stats:()=>({round,elapsed,phase,winner,hp:[...hp],counts:[...counts],queue:[...queue],accepted:[...accepted],fired:[...fired],hits:[...hits],misses:[...misses],wins:[...wins],targets:[null,turret(B),turret(P)],dropped,shots:shots.length,total:valid.length,multiplier:[...multiplier],bonusHits:[...bonusHits],bonusExtra:[...bonusExtra],bonusQueue:[...bonusQueue],bonusFired:[...bonusFired],bonusRemaining:[B,P].map(t=>[2,3,4,5].map(m=>bonusIndices.filter(i=>(((i/C)|0)<R/2)===(t===B)&&bonuses[i]===m).length))})};
