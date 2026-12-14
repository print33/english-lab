(()=>{
'use strict';
window.labClean?.();window.timelineClean?.();window.deepClean?.();
const key='english-lab:'+location.pathname;
let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
let rows=saved.rows||[],kr=saved.kr||[],offset=saved.offset||0,rate=saved.rate||1,chosen=new Set(saved.chosen||[]),target=-1,active=-1,anchor=null,pending=0;
const save=()=>{try{localStorage.setItem(key,JSON.stringify({rows,kr,offset,rate,chosen:[...chosen]}))}catch{say('저장 공간 부족')}};
const roots=()=>{let a=[document];for(let i=0;i<a.length;i++)for(const e of a[i].querySelectorAll('*'))if(e.shadowRoot)a.push(e.shadowRoot);return a};
const find=s=>{for(const r of roots()){let e=r.querySelector(s);if(e)return e}return null};
const bar=()=>find('.progress-bar__seekable-range');
const video=()=>[...document.querySelectorAll('video')].filter(v=>v.videoWidth>0).sort((a,b)=>Number(a.paused)-Number(b.paused))[0];
const p=document.createElement('section');p.style.cssText='position:fixed;bottom:0;left:0;right:0;height:49%;z-index:2147483647;background:white;color:#222;display:flex;flex-direction:column;font:16px sans-serif;box-shadow:0 -3px 15px #0005';document.body.append(p);
const h=document.createElement('div'),status=document.createElement('div'),list=document.createElement('div');h.style.cssText='padding:8px;display:flex;flex-wrap:wrap;gap:6px;background:#fff1bc;align-items:center';status.style.cssText='padding:6px;font-size:12px';list.style.cssText='overflow:auto;flex:1;overscroll-behavior:contain';p.append(h,status,list);
const say=s=>status.textContent=s;
const viewport=()=>window.visualViewport?.width||innerWidth;
let styledVideo=null,originalStyle=null;
function layout(){
const scale=Math.max(1,viewport()/400);
p.style.fontSize=(16*scale)+'px';
p.style.height='58%';
h.style.gap=(6*scale)+'px';
h.style.padding=(8*scale)+'px';
status.style.fontSize=(12*scale)+'px';
for(const b of h.querySelectorAll('button,select')){
b.style.fontSize=(14*scale)+'px';
b.style.minHeight=(36*scale)+'px';
b.style.padding=(6*scale)+'px'
}
for(const c of p.querySelectorAll('input[type=checkbox]')){
c.style.width=(22*scale)+'px';
c.style.height=(22*scale)+'px'
}
const v=video();
if(v){
if(styledVideo!==v){
if(styledVideo)styledVideo.style.cssText=originalStyle;
styledVideo=v;originalStyle=v.style.cssText
}
v.style.setProperty('object-fit','contain','important');
v.style.setProperty('object-position','center top','important');
v.style.setProperty('height','42vh','important');
v.style.setProperty('width','100%','important')
}}
window.addEventListener('resize',layout);
const btn=(s,f)=>{let b=document.createElement('button');b.textContent=s;b.style.cssText='font:inherit;padding:7px;border:1px solid #ddd;border-radius:7px;background:white;color:#222';b.onclick=f;h.append(b);return b};
const wake=()=>{let v=video();if(v){let r=v.getBoundingClientRect();v.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,composed:true,clientX:r.left+r.width/2,clientY:r.top+r.height/3}))}};
function seek(t){
let e=bar();
if(!e){wake();say('영상 터치 후 다시 선택');return false}
let min=Number(e.getAttribute('aria-valuemin')||0),max=Number(e.getAttribute('aria-valuemax')),r=e.getBoundingClientRect();
if(!(max>min&&r.width>0))return false;
let x=r.left+r.width*(Math.max(min,Math.min(max,t))-min)/(max-min),y=r.top+r.height/2;
for(let type of ['pointerdown','mousedown','pointerup','mouseup','click']){
let C=type.startsWith('pointer')?PointerEvent:MouseEvent;
e.dispatchEvent(new C(type,{bubbles:true,composed:true,cancelable:true,clientX:x,clientY:y,button:0,buttons:type.endsWith('down')?1:0,pointerId:1,pointerType:'mouse',isPrimary:true}))
}
anchor=null;pending=performance.now()+1000;return true
}
function go(i){
if(!rows[i]||!seek(rows[i].a+offset))return;
target=i;let v=video();
if(v){v.playbackRate=rate;v.play().catch(()=>say('기본 재생 버튼을 눌러주세요'))}
}
const parse=s=>s.replace(/^\uFEFF/,'').replace(/\r/g,'').trim().split(/\n\s*\n/).map(b=>{
let l=b.split('\n'),i=l.findIndex(x=>x.includes('-->'));
if(i<0)return null;
let ts=l[i].match(/\d+:\d+:\d+[,.]\d+/g);
if(!ts||ts.length<2)return null;
let sec=x=>{let [a,b,c]=x.replace(',','.').split(':').map(Number);return a*3600+b*60+c};
return {a:sec(ts[0]),b:sec(ts[1]),en:l.slice(i+1).join(' ').replace(/<[^>]*>/g,'')}
}).filter(r=>r&&r.b>r.a).sort((a,b)=>a.a-b.a);
function file(f){
let i=document.createElement('input');
i.type='file';i.accept='.srt,.txt';
i.onchange=async()=>{
try{
if(i.files[0]){
let r=parse(await i.files[0].text());
if(!r.length)throw Error('SRT 형식 확인');
f(r);save();render()
}
}catch(e){say(e.message)}
};i.click()
}
function check(s){
let l=document.createElement('label'),c=document.createElement('input');
c.type='checkbox';c.checked=true;c.onchange=render;l.append(c,s);h.append(l);return c
}
btn('EN SRT',()=>file(r=>{rows=r;chosen.clear();target=-1;active=-1}));
btn('KR SRT',()=>file(r=>kr=r));
let en=check('EN'),ko=check('KR');
btn('번역',async()=>{
if(!globalThis.Translator){say('내장 번역 미지원: KR SRT 필요');return}
try{
let tr=await Translator.create({sourceLanguage:'en',targetLanguage:'ko'});
for(let i=0;i<rows.length&&p.isConnected;i++){
if(!rows[i].ko)rows[i].ko=await tr.translate(rows[i].en);
if(i%20===0){say('번역 '+i+'/'+rows.length);save();render()}
}
save();render();say('번역 완료')
}catch(e){say('번역 실패: '+e.message)}
});
btn('▶/Ⅱ',()=>{let v=video();if(v)v.paused?v.play().catch(()=>{}):v.pause()});
let speed=document.createElement('select');
for(let r of [.5,.75,1,1.25,1.5,2])speed.add(new Option(r+'×',r));
speed.value=rate;
speed.onchange=()=>{rate=+speed.value;let v=video();if(v)v.playbackRate=rate;save()};
h.append(speed);
btn('전체 해제',()=>{chosen.clear();target=-1;save();render()});
btn('싱크',()=>{
let x=prompt('영상 시간 - SRT 시간 (초)',offset);
if(x!==null&&Number.isFinite(+x)){offset=+x;save()}
});
btn('×',()=>window.labClean());
function render(){
let scroll=list.scrollTop;list.replaceChildren();
rows.forEach((r,i)=>{
let d=document.createElement('div');
d.style.cssText='display:flex;gap:10px;padding:12px;border-bottom:1px solid #eee;align-items:center;background:'+(i===active?'#ffe38a':'white');
let c=document.createElement('input');
c.type='checkbox';c.checked=chosen.has(i);
c.style.cssText='width:23px;height:23px;flex:none';
c.onchange=()=>{
if(c.checked){
let first=!chosen.size;chosen.add(i);if(first)go(i)
}else{
chosen.delete(i);
if(target===i){
target=-1;let a=[...chosen].sort((a,b)=>a-b);
if(a.length)go(a.find(n=>n>i)??a[0])
}}
save()
};
let t=document.createElement('div');
t.style.cssText='flex:1;white-space:pre-line';
let k=r.ko||kr.filter(x=>x.a<r.b&&x.b>r.a).map(x=>x.en).join(' ');
t.textContent=[en.checked?r.en:'',ko.checked?k:''].filter(Boolean).join('\n')||'—';
t.onclick=()=>{
if(chosen.size&&!chosen.has(i)){chosen.add(i);c.checked=true;save()}
go(i)
};
d.append(c,t);list.append(d)
});
list.scrollTop=scroll;layout()
}
let timer=setInterval(()=>{
let v=video();if(!v)return;
if(v!==styledVideo)layout();
let e=bar(),n=e&&e.hasAttribute('aria-valuenow')?Number(e.getAttribute('aria-valuenow')):NaN;
if(Number.isFinite(n)&&(!anchor||anchor.n!==n||anchor.v!==v))anchor={n,local:v.currentTime,v};
if(!anchor||anchor.v!==v){wake();return}
if(performance.now()<pending||v.seeking)return;
let t=anchor.n+v.currentTime-anchor.local-offset;
let i=rows.findIndex(r=>t>=r.a&&t<r.b);
if(i!==active){
if(list.children[active])list.children[active].style.background='white';
active=i;
if(list.children[i]){
list.children[i].style.background='#ffe38a';
list.children[i].scrollIntoView({block:'nearest'})
}}
if(chosen.size&&!v.paused){
let a=[...chosen].sort((a,b)=>a-b);
if(!chosen.has(target))go(a.find(j=>rows[j].a>=t)??a[0]);
else if(t>=rows[target].b)go(a[(a.indexOf(target)+1)%a.length])
}
},150);
window.labClean=()=>{
clearInterval(timer);
window.removeEventListener('resize',layout);
if(styledVideo)styledVideo.style.cssText=originalStyle;
p.remove()
};
render();
say('English Lab V3 · '+rows.length+' blocks · 영상 터치 후 사용');
})();
