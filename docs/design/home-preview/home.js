import { mountBobek, rigFor } from '../../../apps/web/src/lib/bobek/motion.ts';
import { BOBEK_COLLECTION } from '../../../packages/shared/src/look/collection.ts';

const paths = {
 arrow:'M4 12h16m-7-7 7 7-7 7', right:'m9 6 6 6-6 6',
 home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
 lessons:'M12 6C9 4 5 4 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 bag:'M4 8h16l1 13H3ZM8 10V6a4 4 0 0 1 8 0v4',
 map:'M2 5l7-2 6 3 7-2v15l-7 2-6-3-7 2ZM9 3v15m6-12v15',
 user:'M4 21a8 7 0 0 1 16 0M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z',
 pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
 close:'m6 6 12 12M18 6 6 18', check:'m4 12 5 5 11-11', play:'M7 4v16l13-8Z',
 lock:'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3', clock:'M12 7v5l3 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
 speaker:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
 mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0m-7 7v4'
}
const icon = k => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const img = k => '<img draggable="false" alt="" src="../../../apps/web/src/assets/'+(k==='logo'?'brand/':'icons/')+k+'.webp">';
const options=['Площадь','Мой день','Маршрут'];
const names=['Главная','Уроки','Карта','Магазин','Профиль'];
const stats='<div class="stats"><button data-open="streak">'+img('streak')+'7</button><button data-open="coins">'+img('zlotki')+'850</button></div>';
const topbar='<div class="bar">'+img('logo')+stats+'</div>';
const city='<button class="city" data-open="Карта">'+icon('pin')+'Warszawa '+icon('right')+'</button>';
const action='<button class="start" data-open="lesson">Продолжить урок '+icon('arrow')+'</button>';
const progress='<div class="progress"><i></i></div>';
const bubble='<button data-open="hello" class="phrase" lang="pl">Cześć! '+icon('speaker')+'</button>';
const bobek='<button class="actor" data-open="wave" aria-label="Поприветствовать Бобека"><span class="shadow"></span><img alt=""><canvas width="512" height="512"></canvas></button>';
const row=(k,label,descr,art)=>'<button class="row '+k+'" data-open="'+k+'">'+img(art)+'<span>'+label+'<small>'+descr+'</small></span>'+icon('right')+'</button>';
const quick=row('words','Слова','8 на повторение','dictionary')+row('talk','Диалоги','В кофейне','dialog');
const week=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((d,i)=>'<span>'+d+'<b>'+(i<3?icon('check'):i===3?img('streak'):12+i)+'</b></span>').join('');
const views=[
 '<div class="hero">'+topbar+city+bobek+bubble+'</div><section><div class="eyebrow">A1 · УРОК 4 ИЗ 12</div><div class="title">В кофейне <small>'+icon('clock')+' 5 мин</small></div>'+progress+action+'<h3>Быстрая практика</h3><div class="quick">'+quick+'</div></section>',
 '<section><div class="btop"><div><div class="eyebrow">ЧЕТВЕРГ, 15 МАЯ</div><h2 lang="pl">Dzień dobry!</h2></div>'+stats+'</div><button class="week" data-open="streak">'+week+'</button><div class="feature"><div class="art"></div><div class="eyebrow">WARSZAWA · A1</div><h2>В кофейне</h2><p>Урок 4 из 12</p>'+progress+bobek+'<button class="start" data-open="lesson">Начать '+icon('arrow')+'</button></div><h3>План на сегодня <small>1 из 3</small></h3><div class="plan">'+row('words','Повторить 8 слов','Карточки · 2 мин','dictionary')+row('talk','Заказать кофе','Диалог · 3 мин','dialog')+row('done','Фраза дня','Выполнено','listening')+'</div></section>',
 '<div class="night">'+topbar+'<div class="place"><div class="eyebrow">A1 · ГОРОД 01</div><h2>Warszawa</h2></div><div class="stars"></div><svg class="route" viewBox="0 0 390 260"><path d="M118 228 Q371 231 307 149 T303 32"/></svg><button class="node n1" data-open="done">'+icon('check')+'</button><button class="node n2" data-open="lesson">'+img('cafe')+'</button><button class="node n3" data-open="next">'+icon('lock')+'</button>'+bobek+'</div><section><div class="eyebrow">УРОК 4 ИЗ 12 · 5 МИН</div><div class="title">В кофейне</div>'+action+'<div class="tools"><button data-open="words">'+img('dictionary')+' 8 слов</button><button data-open="talk">'+img('dialog')+' Диалог</button><button data-open="streak">'+img('gift')+' Награды</button></div></section>'
];
const tab=(v,i)=>'<button data-variant="'+i+'"><b>'+'ABC'[i]+'</b> '+v+'</button>';
const nav='<nav>'+['home','lessons','map','bag','user'].map((k,i)=>'<button data-open="'+names[i]+'">'+icon(k)+names[i]+'</button>').join('')+'</nav>';
document.querySelector('#variants').innerHTML=options.map(tab).join('');
document.querySelector('main').innerHTML=views.map((v,i)=>'<article class="v'+i+'"><div class="label">'+'ABC'[i]+' &nbsp; '+options[i]+'</div><div class="screen"><div class="page">'+v+'</div>'+nav+'<div class="overlay" hidden><div class="sheet"></div></div></div></article>').join('');
const pages=[...document.querySelectorAll('article')];
function select(i){
 pages.forEach((p,n)=>p.classList.toggle('chosen',n===i));
 document.querySelectorAll('[data-variant]').forEach((b,n)=>b.setAttribute('aria-pressed',String(n===i)));
}
select(Math.max(0,'abc'.indexOf(location.hash.slice(1).toLowerCase())));
const descriptions={
 'Карта':['map','Маршрут по Польше','Warszawa → Łódź → Kraków'],
 'Магазин':['shopping','Гардероб','18 образов Бобека'],
 'Профиль':['profile','Уровень A1','Варшава · Серия 7 дней'],
 streak:['streak','7 дней подряд','Ещё одно занятие продлит серию.'],
 coins:['zlotki','850 Złotki','Ещё 50 до первого костюма.'],
 done:['star','Отличная работа!','Отметка за сегодня получена.'],
 next:['lessons','Урок 5 · В пекарне','Сначала заверши урок «В кофейне».'],
 words:['dictionary','Кофе с молоком','Kawa z mlekiem'],
 talk:['dialog','В кофейне','Poproszę kawę. — Кофе, пожалуйста.'],
 lesson:['cafe','Как попросить кофе?','Выберите ответ'], 'Уроки':['lessons','Уроки в Варшаве','4. В кофейне · 5. В пекарне']
};
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let paused=reduced.matches;
function pause(){document.body.classList.toggle('paused',paused);const m=document.querySelector('#motion');m.innerHTML=paused?'▶':'❚❚';m.setAttribute('aria-label',paused?'Включить анимацию':'Приостановить анимацию')}
pause();
const wardrobe = document.querySelector('#costume');
const costumes = [{name:'Podróżnik', asset:'beaver/wave'}, ...BOBEK_COLLECTION.map(item=>({
 name:item.name, asset:'costumes/'+item.slug.slice('costume-'.length), tier:item.tier
}))];
for(const [tier,title] of [[undefined, 'Базовый'], ['rare','Osiedle'], ['epic','Starówka'], ['legendary','Wawel']]){
 const group = document.createElement('optgroup');
 group.label = title;
 costumes.forEach(({name,tier:level,asset},index)=>{
   if(level===tier)group.append(new Option((index+1)+' · '+name,asset));
 });
 wardrobe.append(group);
}
const narrow=matchMedia('(max-width:930px)');
let speed=1;
function refresh(){
 for(const p of pages){
   const active=!document.hidden && (!narrow.matches || p.classList.contains('chosen'));
   p.player?.speed(paused || !active ? 0 : speed);
 }
}
function dress(){
 const key=wardrobe.value;
 for(const p of pages){
   p.player?.dispose();
   const img=p.querySelector('.actor img');
   img.src='../../../apps/web/src/assets/'+key+'.webp';
   p.player=mountBobek(p.querySelector('.actor canvas'),img,rigFor(key));
 }
 const url=new URL(location.href);
 url.searchParams.set('skin',key.split('/')[1]);
 history.replaceState(null,'',url);
 refresh();
}
const selected = new URL(location.href).searchParams.get('skin') || 'tourist';
wardrobe.value=costumes.find(item=>item.asset.endsWith('/'+selected))?.asset ?? costumes[0].asset;
wardrobe.onchange=dress;
function stepOutfit(step){
 wardrobe.selectedIndex=(wardrobe.selectedIndex+step+costumes.length)%costumes.length;
 dress();
}
document.querySelector('#previous').onclick=()=>stepOutfit(-1);
document.querySelector('#next').onclick=()=>stepOutfit(1);
document.querySelector('#rate').onclick=e=>{
 speed=speed===1 ? .25 : 1;
 e.currentTarget.textContent=speed===1?'1×':'¼×';
 refresh();
};
narrow.addEventListener('change',refresh);
document.addEventListener('visibilitychange',refresh);
dress();
function wave(p){p.player.wave()}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(e.target.matches('.overlay'))e.target.hidden=true;
 if(!b)return;
 if(b.id==='motion'){paused=!paused;pause();refresh();return}
 if(b.hasAttribute('data-variant')){const i=Number(b.dataset.variant);select(i);refresh();pages[i].querySelector('.overlay').hidden=true;pages[i].querySelector('.page').scrollTop=0;history.replaceState(null,'','#'+'abc'[i]);wave(pages[i]);return}
 const p=b.closest('article'),key=b.dataset.open;if(!p)return;
 const overlay=p.querySelector('.overlay'),sheet=p.querySelector('.sheet');
 if(key==='Магазин'){wardrobe.focus();if(wardrobe.showPicker)wardrobe.showPicker();else stepOutfit(1);return}
 if(key==='close'||key==='Главная'){overlay.hidden=true;p.querySelector('.page').scrollTop=0;return}
 if(key==='hello'||key==='wave'){wave(p);if(key==='hello'&&window.speechSynthesis){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance('Cześć!');u.lang='pl-PL';speechSynthesis.speak(u)}return}
 if(key==='wrong'){b.textContent='Попробуй ещё раз';b.classList.add('incorrect');return}
 if(key==='yes'){overlay.hidden=true;wave(p);p.classList.add('won');p.querySelector('.start').textContent='Отлично! +10 XP';return}
 const [art,title,note]=descriptions[key];
 sheet.innerHTML='<button data-open="close" aria-label="Закрыть">'+icon('close')+'</button>'+img(art)+'<h2>'+title+'</h2><p>'+note+'</p>'+(key==='lesson'?'<button data-open="yes">Poproszę kawę.</button><button data-open="wrong">Poproszę wodę.</button>':'<button data-open="lesson">Перейти к уроку</button>');
 overlay.hidden=false;
});
document.onkeydown=e=>{if(e.key==='Escape')document.querySelectorAll('.overlay').forEach(el=>el.hidden=true)};

function stepVariant(direction){
 if (!matchMedia('(max-width:930px)').matches || document.querySelector('.chosen .overlay:not([hidden])')) return;
 const current=pages.findIndex(p=>p.classList.contains('chosen'));
 const index=(current+direction+pages.length)%pages.length;
 document.querySelector('[data-variant="'+index+'"]').click();
}
const main=document.querySelector('main');
let origin;
main.addEventListener('touchstart',e=>{
 origin=e.touches.length===1 ? e.touches[0] : null;
},{passive:true});
main.addEventListener('touchend',e=>{
 if(!origin)return;
 const dx=e.changedTouches[0].clientX-origin.clientX;
 const dy=e.changedTouches[0].clientY-origin.clientY;
 origin=null;
 if(Math.abs(dx)>55 && Math.abs(dx)>1.5*Math.abs(dy))stepVariant(dx<0?1:-1);
},{passive:true});
document.addEventListener('keydown',e=>{
 if(e.target===wardrobe)return;
 if(e.key==='ArrowRight')stepVariant(1);
 if(e.key==='ArrowLeft')stepVariant(-1);
});
