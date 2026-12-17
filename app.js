"use strict";
const pagesMarket={"url":"https://sggbvycsbzwjjpdqxnty.supabase.co","publishableKey":"sb_publishable_H1BAfaZM8iK_gI94BM55tQ_PDDyX4nA"};
const marketRoutes={
 'GET catalog':['/rest/v1/mv_products?status=eq.approved&select=id,section_id,title,kind,category,description,loader,version,author,usd_cents,old_usd_cents,rating,image_index&order=id'],
 'GET rates':['/rest/v1/mv_fx?select=currency,units_per_usd,indicative'],
 'GET user':['/auth/v1/user',true],
 'GET roles':['/rest/v1/mv_roles?select=role,section_id',true],
 'GET wallet':['/rest/v1/mv_wallets?select=ether_milli',true],
 'GET purchases':['/rest/v1/mv_order_items?select=product_id',true],
 'GET preferences':['/rest/v1/mv_preferences?select=currency,favorites,cart',true],
 'GET submissions':['/rest/v1/mv_products?status=eq.pending&select=id,seller_id,title,section_id,description,category,kind,author,loader,version,usd_cents&order=created_at',true],
 'POST login':['/auth/v1/token?grant_type=password'],
 'POST register':['/auth/v1/signup'],
 'POST refresh':['/auth/v1/token?grant_type=refresh_token'],
 'POST logout':['/auth/v1/logout',true],
 'POST preferences':['/rest/v1/mv_preferences?on_conflict=user_id',true,'resolution=merge-duplicates'],
 'POST submit':['/rest/v1/mv_products',true],
 'POST review':['/rest/v1/rpc/mv_review_product',true],
 'POST buy':['/rest/v1/rpc/mv_buy_with_ether',true],
};

async function requestPagesMarket(action,options){
 if(action==='config'&&options.method==='GET')return Response.json({enabled:true});
 const route=marketRoutes[options.method+' '+action];
 if(!route)return Response.json({}, {status:404});

 const headers=new Headers(options.headers);
 if(route[1]&&!headers.has('Authorization'))return Response.json({}, {status:401});
 if(!route[1])headers.delete('Authorization');
 headers.set('apikey',pagesMarket.publishableKey);
 if(route[2])headers.set('Prefer',route[2]);

 const endpoint=new URL(route[0],pagesMarket.url);
 if(action==='register'){
  const redirect=new URL('./',window.location.href);
  endpoint.searchParams.set('redirect_to',redirect.href);
 }
 return fetch(endpoint,{...options,headers,redirect:'error'});
}

function readPagesAuthRedirect(){
 const fragment=new URLSearchParams(window.location.hash.slice(1));
 const access_token=fragment.get('access_token');
 const refresh_token=fragment.get('refresh_token');
 if(!access_token||!refresh_token)return null;
 history.replaceState(history.state,'',window.location.pathname+window.location.search);
 return {access_token,refresh_token};
}

const market = {
 enabled: false,
 token: null,
 roles: [],
 etherMilli: 0,
 currency: 'UAH',
 rates: {USD: 1, UAH: 42, RUB: 100, EUR: 0.92, GBP: 0.79},
 approx: new Set(['UAH','RUB','EUR','GBP']),
};
const money = (usdCents, currency=market.currency) =>
 new Intl.NumberFormat('ru-RU',{style:'currency',currency}).format(usdCents * market.rates[currency] / 100);
const ethers = milli =>
 new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(milli / 1000) + ' эф.';
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const marketTransport = typeof requestPagesMarket==='function'
 ? requestPagesMarket
 : (action,options)=>fetch('/api/market/'+action,options);

async function marketApi(action,body,retry=true){
 const headers={};
 if(market.token?.access_token)headers.Authorization='Bearer '+market.token.access_token;
 if(body!==undefined)headers['Content-Type']='application/json';
 const res=await marketTransport(action,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 const data=await res.json().catch(()=>null);
 if(res.status===401&&retry&&market.token?.refresh_token&&!['login','register','refresh'].includes(action)){
  if(!market.refreshing){
   market.refreshing=marketApi('refresh',{refresh_token:market.token.refresh_token},false)
    .then(saveMarketToken).catch(()=>saveMarketToken(null)).finally(()=>{market.refreshing=null});
  }
  await market.refreshing;
  if(market.token)return marketApi(action,body,false);
 }
 if(!res.ok)throw Object.assign(Error(data?.message||data?.msg||'Запрос не выполнен'),{code:res.status});
 return data;
}
function saveMarketToken(token){
 market.token=token;
 if(typeof requestPagesMarket==='function')return;
 if(token)sessionStorage.setItem('mv-supabase',JSON.stringify(token));
 else sessionStorage.removeItem('mv-supabase');
}
async function marketCatalog(){
 const catalog=await marketApi('catalog');
 items=catalog.map(p=>({
  id:p.id,game:p.section_id,type:esc(p.kind),cat:esc(p.category),title:esc(p.title),
  desc:esc(p.description),loader:esc(p.loader),version:esc(p.version),author:esc(p.author),
  usdCents:p.usd_cents,oldUsdCents:p.old_usd_cents,price:p.usd_cents*market.rates.UAH/100,
  old:p.old_usd_cents||0,rating:Number(p.rating),img:p.image_index,
 }));
 filters.cat=[...new Set(items.map(p=>p.cat))];
 for(const tag of selected.cat)if(!filters.cat.includes(tag))selected.cat.delete(tag);
}
async function initMarket(){
 market.currency=read('currency','UAH');
 if(!Object.hasOwn(market.rates,market.currency))market.currency='UAH';
 $('#currency').value=market.currency;
 const config=await marketApi('config').catch(()=>null);
 if(!config?.enabled)return;
 market.enabled=true;
 const rates=await marketApi('rates');
 for(const rate of rates){
  market.rates[rate.currency]=Number(rate.units_per_usd);
  if(!rate.indicative)market.approx.delete(rate.currency);
 }
 await marketCatalog();
 cart=readIds('cart');
 fav=readIds('fav');
 if(typeof readPagesAuthRedirect==='function'){
  const token=readPagesAuthRedirect();
  if(token)saveMarketToken(token);
 }else{
  market.token=JSON.parse(sessionStorage.getItem('mv-supabase')||'null');
 }
}
async function marketSession(){
 market.roles=[];
 market.etherMilli=0;
 orders=new Set();
 user=null;
 if(!market.token)return;
 let account;
 try{account=await marketApi('user')}catch(error){
  if(error.code!==401&&error.code!==403)throw error;
  saveMarketToken(null);
  return;
 }
 const [roles,wallet,purchases,prefs]=await Promise.all([
  marketApi('roles'),marketApi('wallet'),marketApi('purchases'),marketApi('preferences')
 ]);
 user={key:account.id,name:account.email};
 market.roles=roles;
 market.etherMilli=wallet[0]?.ether_milli||0;
 orders=new Set(purchases.map(p=>p.product_id));
 if(prefs[0]){
  market.currency=prefs[0].currency;
  $('#currency').value=market.currency;
  fav=new Set(prefs[0].favorites.filter(id=>item(id)));
  cart=new Set(prefs[0].cart.filter(id=>item(id)&&!orders.has(id)));
 }else{
  await persistMarket();
 }
}
let preferenceWrite=Promise.resolve();
function persistMarket(){
 if(!market.enabled||!user)return Promise.resolve();
 const body={user_id:user.key,currency:market.currency,favorites:[...fav],cart:[...cart]};
 const write=()=>user?.key===body.user_id&&marketApi('preferences',body);
 preferenceWrite=preferenceWrite.catch(()=>{}).then(write);
 return preferenceWrite;
}
function marketProfile(){
 const seller=market.roles.some(r=>r.role==='seller'),moderator=market.roles.some(r=>r.role==='moderator');
 if(user){
  dialog('Профиль','<b>'+esc(user.name)+'</b><p>Баланс · '+ethers(market.etherMilli)+'</p><p>1 USD = 100 эфиров. Кешбэк 2,5% за подтверждённую денежную оплату.</p>'
   +'<button class="primary" data-act="orders">Мои покупки</button>'
   +(seller?'<button class="secondary" data-act="seller">Добавить товар</button>':'')
   +(moderator?'<button class="secondary" data-act="moderator">Модерация</button>':'')
   +'<button class="secondary" data-act="market-logout">Выйти</button>');
 }else{
  dialog('Вход в ModVault','<form id="marketAuth"><label>Почта<input name="email" type="email" required autocomplete="email"></label>'
   +'<label>Пароль<input name="password" type="password" required minlength="6" autocomplete="current-password"></label>'
   +'<p role="alert" id="marketError"></p><button class="primary" value="login">Войти</button>'
   +'<button class="secondary" value="register">Регистрация</button></form>');
 }
}
function sellerForm(){
 const sections=market.roles.filter(r=>r.role==='seller').map(r=>'<option value="'+r.section_id+'">'+games[r.section_id]+'</option>');
 dialog('Добавить товар','<form id="sellerForm">'
  +'<label>Раздел<select name="section_id" required>'+sections.join('')+'</select></label>'
  +'<label>Тип<select name="kind"><option>Мод</option><option>Плагин</option></select></label>'
  +'<label>Название<input name="title" maxlength="100" required></label>'
  +'<label>Категория<input name="category" maxlength="60" required></label>'
  +'<label>Автор<input name="author" maxlength="80"></label>'
  +'<label>Платформа или загрузчик<input name="loader" maxlength="120"></label>'
  +'<label>Версия игры<input name="version" maxlength="80"></label>'
  +'<label>Цена в USD<input name="price" type="number" min="0.01" max="10000" step="0.01" required></label>'
  +'<label>Описание<textarea name="description" maxlength="2000" required></textarea></label>'
  +'<p role="alert" id="marketError"></p><button class="primary">Отправить на модерацию</button></form>');
}
async function moderatorQueue(){
 const rows=(await marketApi('submissions')).filter(p=>p.seller_id!==user.key);
 dialog('Модерация',rows.length?rows.map(p=>'<article class="reviewItem">'
  +'<h3>'+esc(p.title)+'</h3><p>'+esc(p.description)+'</p><p>'+games[p.section_id]+' · '+esc(p.kind)+' · '+esc(p.category)+' · '+money(p.usd_cents,'USD')+'</p>'
  +'<p>'+[p.author,p.loader,p.version].filter(Boolean).map(esc).join(' · ')+'</p>'
  +'<button class="primary" data-act="review-yes" data-id="'+p.id+'">Одобрить</button>'
  +'<button class="secondary" data-act="review-no" data-id="'+p.id+'">Отклонить</button></article>').join(''):'<p>Очередь пуста.</p>');
}
let pendingPurchase;
async function marketBuy(){
 const ids=[...cart].sort((a,b)=>a-b);
 if(!ids.length)return;
 if(!pendingPurchase||pendingPurchase.ids.join()!==ids.join()){
  pendingPurchase={p_request:crypto.randomUUID(),p_ids:ids,ids};
 }
 const {p_request,p_ids}=pendingPurchase;
 let result;
 try{
  result=await marketApi('buy',{p_request,p_ids});
 }catch(error){
  const reasons={
   insufficient_ether:'Недостаточно эфиров. Проверь баланс и стоимость корзины.',
   product_unavailable:'Товар уже куплен или недоступен. Проверь раздел «Мои покупки».',
   invalid_order:'В одном заказе может быть от 1 до 50 товаров.',
  };
  const hint=reasons[error.message]||(error.code===401||error.code===403
   ?'Сессия входа закончилась. Войди снова и повтори оформление.'
   :'Не удалось подтвердить заказ. Повтори оформление или проверь «Мои покупки».');
  dialog('Заказ не подтверждён','<p>'+hint+'</p><button class="primary" data-act="cart">Вернуться в корзину</button>');
  return;
 }
 const receipt=Array.isArray(result)?result[0]:result;
 const delta=Number(receipt?.ether_delta_milli);
 pendingPurchase=null;
 for(const id of ids){orders.add(id);cart.delete(id)}
 if(Number.isFinite(delta))market.etherMilli+=delta;
 render();
 dialog('Заказ оформлен',(Number.isFinite(delta)?'<p>Списано '+ethers(-delta)+'.</p>':'')
  +'<p>Товары доступны в разделе «Мои покупки».</p>'
  +'<button class="primary" data-act="orders">Мои покупки</button>');
 const [wallet]=await Promise.allSettled([marketApi('wallet'),persistMarket()]);
 if(wallet.status==='fulfilled')market.etherMilli=Number(wallet.value[0]?.ether_milli||0);
}

"use strict";
const games=['Все игры','Minecraft','GTA V','Rust','Skyrim','American Truck Simulator','Cyberpunk 2077'];
const icons={
compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M16 8l-2.5 5.5L8 16l2.5-5.5Z',
grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
list:'M3 5h3v3H3zM10 6.5h11M3 15h3v3H3zM10 16.5h11',
heart:'M20.7 5.6a5.45 5.45 0 0 0-7.7 0l-1 1-1-1a5.45 5.45 0 0 0-7.7 7.7L12 21.5l8.7-8.2a5.45 5.45 0 0 0 0-7.7Z',
box:'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
cart:'M2 3h3l3 13h11l2.5-9H6M11 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0M19 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
down:'m6 9 6 6 6-6',filter:'M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z',
sort:'M3 5h12M3 10h9M3 15h6M18 8v13m-4-4 4 4 4-4',
search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
star:'M12 2l3 6.4 7 1-5 5 .9 7-5.9-3.3L6 21.4l1-7-5-5 7-1Z',
check:'m5 12 4 4L19 6',x:'M6 6l12 12M18 6 6 18',
game:'M7 5h10Q20 5 21 10l1 6q0 5-4 3l-3-3H9l-3 3q-4 2-4-3l1-6q1-5 4-5M6 10.5h4m-2-2v4m7-1h.1m2.4-2h.1',
plug:'M7 3v5m10-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4',
tag:'M3 3h9l10 10-9 9L3 12ZM8 8h.1',
lock:'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
trash:'M4 6h16M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7'
};
const $=s=>document.querySelector(s);
const icon=k=>'<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
function mark(i){
const logos=['',
'<path fill="#875832" d="M1 7l11 5 11-5v11l-11 6-11-6z"/><path fill="#61412e" d="M12 12l11-5v11l-11 6z"/><path fill="#55a638" d="M1 6l11 5 11-5v5l-4 2v-1l-4 2v2l-3 1-4-2v-2l-3-1v2l-4-2z"/><path fill="#8acf4e" d="M1 6l11-5 11 5-11 6z"/>',
'<path d="M1 3h8l3 10 4-10h7l-9 19h-4Z" fill="#70aa69" stroke="#dbebd7" stroke-width="1.4"/><path d="M3 14h18v3H3z" fill="#eee"/>',
'<rect width="24" height="24" rx="4" fill="#da4e32"/><path d="M11 4h2v6h-2zM5 8h2v5H5zm12 0h2v5h-2zM7 15h10v2H7zm4-4h2v9h-2z" fill="#222"/>',
'<path d="M12 1 20 11 12 23 4 11Z" fill="#bdc5cb"/><path d="M12 3 18 11 12 21 6 11Z" fill="#393f44"/><path d="m14 5-5 6 4 2-2 6 5-7-4-2z" fill="#ddd"/>',
'<path fill="#6bb2eb" d="M1 5h14v12H1zM16 8h4l3 5v4h-7z"/><circle cx="6" cy="18" r="3" fill="#ddd"/><circle cx="18" cy="18" r="3" fill="#ddd"/>',
'<path fill="#fee629" d="M1 10 23 3 12 10l10 1L4 21l7-8H3l5-4z"/>'];
return '<i class="gameIcon">'+(i?'<svg viewBox="0 0 24 24">'+logos[i]+'</svg>':icon('game'))+'</i>'
}
let items=[["Aurora Shaders",1,"Мод","Графика","Iris · OptiFine","1.20 – 1.21.4","Живое освещение, мягкие тени и реалистичные отражения в воде.",249,349,4.9,"Lumen Studio",0],["Midnight Customs",2,"Мод","Транспорт","FiveM","GTA V Legacy","Коллекция из 24 тюнингованных автомобилей с детальными салонами и уникальным звуком.",399,0,4.9,"Apex Works",1],["Raid Control",3,"Плагин","Сервер","uMod · Carbon","Rust Dedicated","Настрой расписание рейдов и защиту построек, пока владельцы базы не в сети.",299,0,4.8,"Oxide Lab",2],["Dragons Reborn",4,"Мод","Геймплей","SKSE64","SE · AE","Двенадцать видов драконов с новыми атаками и тактикой воздушного боя.",179,0,4.8,"Frostbyte",3],["Sky Islands",1,"Плагин","Генерация мира","Paper · Purpur","1.21 – 1.21.4","Создавай острова для команд с отдельными биомами, испытаниями и рейтингом.",329,449,5,"Blocksmith",6],["Long Haul",5,"Мод","Транспорт","Mod Manager","1.53 – 1.55","Тягач с настраиваемой кабиной, новой приборной панелью и звуком двигателя.",149,0,4.7,"Route 66",4],["Night Vision",6,"Мод","Графика","REDmod","2.1 – 2.21","Новая палитра ночного города, объёмный туман и яркое неоновое освещение.",199,0,4.8,"Kuro",5],["Arcane Enchants",1,"Плагин","Геймплей","Spigot · Paper","1.20.6 – 1.21.4","Редкие зачарования для оружия и брони с гибкой настройкой шансов и стоимости.",189,0,4.9,"Blocksmith",7],["City Patrol",2,"Плагин","Сервер","FiveM · QBCore","GTA V Legacy","Интерактивная диспетчерская для RP-сервера с картой патрулей и журналом вызовов.",349,0,4.7,"Apex Works",8],["Outpost Builder",3,"Плагин","Строительство","uMod","Rust Dedicated","Сохраняй постройки как шаблоны и размещай их на новой карте после вайпа.",219,0,4.9,"Ironwood",9],["Wild North",4,"Мод","Графика","Vortex · MO2","SE · AE","Густые леса, сотни новых растений и сезонные оттенки листвы в северных регионах.",159,0,4.6,"Frostbyte",10],["Neon Drift",6,"Мод","Транспорт","REDmod","2.1 – 2.21","Новые настройки подвески и сцепления для управляемого заноса на улицах Найт-Сити.",129,0,4.7,"Kuro",11],["Ronin’s Legacy",4,"Мод","Геймплей","SKSE64","SE · AE","История странствующего ронина, комплект самурайских доспехов и новые боевые стойки.",349,499,5,"Kensei",12]].map(([title,game,type,cat,loader,version,desc,price,old,rating,author,img],id)=>({id,title,game,type,cat,loader,version,desc,price,old,rating,author,img,usdCents:Math.round(price*100/42),oldUsdCents:Math.round(old*100/42)}));
const item=id=>items.find(p=>p.id===id);
const modal=$('#modal'),search=$('#search'),sort=$('#sort');
function read(key,def){try{return JSON.parse(localStorage.getItem('mv-'+key))??def}catch{return def}}
function save(key,value){try{localStorage.setItem('mv-'+key,JSON.stringify(value))}catch{}}
const readIds=key=>new Set([].concat(read(key,[])).filter(id=>Number.isInteger(id)&&item(id)));
let cart=readIds('cart'),fav=readIds('fav'),orders=new Set(),user=null,mode='home',game=0,layout=read('layout','list')==='grid'?'grid':'list',timer,local=false,loginPath='',logoutPath='';
const filters={type:['Мод','Плагин'],cat:[...new Set(items.map(p=>p.cat))],cost:[]};
const selected={type:new Set(),cat:new Set(),cost:new Set()},collapsed=new Set();
const names={type:'Тип проекта',cat:'Категории',cost:'Цена'};
const heading={home:'Моды и плагины',fav:'Избранное',orders:'Мои покупки'};
const badge={Мод:'Моды',Плагин:'Плагины'};
function price(p){return '<span class="price">'+money(p.usdCents)+(p.oldUsdCents?'<s>'+money(p.oldUsdCents)+'</s>':'')+'</span>'}
function art(p,cls='art'){
const i=p.img;
return '<div class="'+cls+(i===12?' ronin':i>5?' more':'')+'" style="--pos:'+(i%2?'99.6%':'0.4%')+' '+[.25,50,99.75][Math.floor(i%6/2)]+'%"></div>'}
function message(s){clearTimeout(timer);$('#toast').textContent=s;$('#toast').classList.add('show');timer=setTimeout(()=>$('#toast').classList.remove('show'),2400)}
function section(key,name,content){return '<section class="panel"><button class="groupToggle" data-act="group" data-key="'+key+'" aria-expanded="'+!collapsed.has(key)+'">'+name+icon('down')+'</button><div class="choices" '+(collapsed.has(key)?'hidden':'')+'>'+content+'</div></section>'}
function sidebar(){
let html=section('games','Игры',games.map((g,i)=>'<button class="game '+(game===i?'selected':'')+'" data-act="game" data-id="'+i+'" aria-pressed="'+(game===i)+'">'+mark(i)+g+'<small>'+items.filter(p=>!i||p.game===i).length+'</small></button>').join(''));
for(const [key,options] of Object.entries(filters))html+=section(key,names[key],options.map((v,i)=>'<label class="check"><input type="checkbox" data-filter="'+key+'" value="'+i+'" '+(selected[key].has(v)?'checked':'')+'>'+(badge[v]||v)+'</label>').join(''));
$('#aside').innerHTML=html;
const sheet=$('.filterSheet');if(sheet){const offset=sheet.scrollTop;sheet.innerHTML=html;sheet.scrollTop=offset;$('#showResults').textContent='Показать ('+results().length+')'}
}
function results(){
const q=search.value.trim().toLowerCase().split(/\s+/);
let a=items.filter(p=>(mode==='home'||(mode==='fav'?fav:orders).has(p.id))&&(!game||game===p.game)&&['type','cat'].every(k=>!selected[k].size||selected[k].has(p[k]))&&(!selected.cost.size||[...selected.cost].some(v=>[p.price<200,p.price>=200&&p.price<=300,p.price>300,p.old>0][filters.cost.indexOf(v)]))&&q.every(s=>[p.title,p.desc,p.cat,p.type,p.author,p.loader,p.version,games[p.game]].join(' ').toLowerCase().includes(s)));
return a.sort([(a,b)=>a.id-b.id,(a,b)=>b.id-a.id,(a,b)=>a.price-b.price,(a,b)=>b.price-a.price,(a,b)=>b.rating-a.rating][sort.selectedIndex])
}
function buy(p){
const owned=orders.has(p.id),has=cart.has(p.id);
return '<button class="add '+(owned||has?'added':'')+'" data-act="'+(owned?'orders':has?'cart':'add')+'" data-id="'+p.id+'">'+icon(owned||has?'check':'cart')+(owned?'Куплено':has?'В корзине':'В корзину')+'</button>'
}
function tags(p){return '<div class="tags"><span>'+mark(p.game)+games[p.game]+'</span><span>'+icon(p.type==='Мод'?'box':'plug')+p.type+'</span><span>'+icon('tag')+p.cat+'</span></div>'}
function card(p){return `<article class="card">
${art(p)}
<div class="info"><div class="name"><h3><button class="openItem" data-act="detail" data-id="${p.id}">${p.title}</button></h3><span class="rating">${icon('star')}${p.rating.toFixed(1)}</span></div>
<p>${p.desc}</p>${tags(p).replace("</div>",'<span class="loader">'+p.loader.split(" · ")[0]+'</span></div>')}</div>
<div class="purchase"><div class="priceline">${price(p)}<button class="heart ${fav.has(p.id)?'liked':''}" data-act="like" data-id="${p.id}" aria-label="Избранное · ${p.title}" aria-pressed="${fav.has(p.id)}">${icon('heart')}</button></div>${buy(p)}</div>
</article>`}
function render(){
const limits=[money(Math.round(20000/market.rates.UAH)),money(Math.round(30000/market.rates.UAH))];
const oldCosts=filters.cost;
filters.cost=['До '+limits[0],limits.join(' – '),'Дороже '+limits[1],'Со скидкой'];
selected.cost=new Set([...selected.cost].map(value=>filters.cost[oldCosts.indexOf(value)]).filter(Boolean));
$('#currency').title=market.approx.has(market.currency)?'Ориентировочный курс':'Курс магазина';
sidebar();$('#heading').textContent=heading[mode];
for(let el of document.querySelectorAll('nav button'))el.classList.toggle('active',el.dataset.act===mode);
for(let el of document.querySelectorAll('.view button'))el.setAttribute('aria-pressed',String(el.dataset.act===layout));
$('#profile').innerHTML=icon('user')+(user?'Профиль':'Войти');
$('#cartCount').hidden=!cart.size;$('#cartCount').textContent=cart.size;
let a=results(),chips=[];
if(game)chips.push('<button data-act="cleargame">'+games[game]+icon('x')+'</button>');
for(const k in selected)for(const v of selected[k])chips.push('<button data-act="uncheck" data-key="'+k+'" data-id="'+filters[k].indexOf(v)+'">'+v+icon('x')+'</button>');
$('#chips').innerHTML=chips.length?chips.join('')+'<button data-act="reset">Сбросить</button>':'';
$('#count').textContent=a.length;
$('#grid').className=layout;
const empty=mode==='fav'&&!fav.size?'В избранном пока пусто':mode==='orders'&&!orders.size?'У вас пока нет покупок':'Ничего не найдено';
$('#grid').innerHTML=a.length?a.map(card).join(''):'<div class="empty">'+icon(mode==='fav'?'heart':mode==='orders'?'box':'search')+'<h3>'+empty+'</h3><button class="secondary" data-act="'+(empty==='Ничего не найдено'?'reset':'home')+'">'+(empty==='Ничего не найдено'?'Сбросить фильтры':'В каталог')+'</button></div>';
}
function reset(){game=0;Object.values(selected).forEach(s=>s.clear());search.value='';sort.selectedIndex=0;render()}
function dialog(title,html,cover=''){
modal.innerHTML='<button class="close" data-act="close" aria-label="Закрыть">'+icon('x')+'</button>'+cover+'<div class="dialogBody"><h2 id="dialogTitle">'+title+'</h2>'+html+'</div>';if(!modal.open)modal.showModal();modal.scrollTop=0
}
function detail(p){dialog(p.title,tags(p)+'<p>'+p.desc+'</p><div class="spec"><span>Автор</span><b>'+p.author+'</b><span>Совместимость</span><b>'+p.loader+'</b><span>Версия игры</span><b>'+p.version+'</b><span>Рейтинг</span><b>'+p.rating.toFixed(1)+' / 5</b></div><div class="total">'+price(p)+buy(p)+'</div>',art(p,'cover'))}
function basket(){
const a=[...cart].map(item).filter(Boolean),total=a.reduce((s,p)=>s+p.usdCents,0);
const payment=market.enabled
 ?'<p>Оплата эфирами · '+ethers(total*1000)+(user?' · баланс '+ethers(market.etherMilli):'')+'</p><p>Денежная оплата пока недоступна.</p>'
 :'<p>Демо-заказ без списания денег. Кешбэк при денежной оплате составил бы '+ethers(total*25)+'</p>';
const label=user?(market.enabled?'Оплатить эфирами':'Оформить демо-заказ'):'Войти для оформления';
dialog('Корзина',a.length?a.map(p=>'<div class="orderItem">'+art(p,'thumb')+'<div><b>'+p.title+'</b><small>'+games[p.game]+' · '+money(p.usdCents)+'</small></div><button class="remove" data-act="remove" data-id="'+p.id+'" aria-label="Убрать '+p.title+'">'+icon('trash')+'</button></div>').join('')+'<div class="total">Итого <b>'+money(total)+'</b></div>'+payment+'<button class="primary" data-act="checkout" '+(market.enabled&&user&&market.etherMilli<total*1000?'disabled':'')+'>'+label+'</button>':'<p>Добавьте понравившийся мод или плагин из каталога.</p><button class="primary" data-act="home">В каталог</button>')
}

async function api(action,data){
const res=await fetch('/api/'+action,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
if(!res.ok){const e=Error('Запрос не выполнен');e.code=res.status;throw e}return res.json()
}
async function session(){
if(market.enabled){await marketSession();render();return}
const r=await api('session');user=r.user;local=r.local;loginPath=r.loginPath;logoutPath=r.logoutPath;
orders=user?readIds('orders-'+user.key):new Set();render()
}
let afterLogin='home';
function profile(next='home'){
afterLogin=next;
if(market.enabled)return marketProfile();
if(user){dialog('Профиль','<b id="username"></b><p>Покупатель · '+(local?'Локальная демосессия':'Вход через ChatGPT')+'</p><button class="primary" data-act="orders">Мои покупки</button><button class="secondary" data-act="logout">Выйти</button>');$('#username').textContent=user.name;return}
dialog('Вход в ModVault','<p>'+(local?'Для входа на этом компьютере введи одноразовый код из окна сервера ModVault.':'Войди через ChatGPT, чтобы оформлять демо-заказы и видеть покупки в этом браузере.')+'</p>'+(local?'<input id="pin" aria-label="Код входа" placeholder="000000" inputmode="numeric" autocomplete="one-time-code" maxlength="6">':'')+'<p id="error" role="alert"></p><button class="primary" data-act="login">'+icon('lock')+(local?'Войти':'Войти через ChatGPT')+'</button>');$('#pin')?.focus()
}
async function checkout(){
if(!user)return profile('cart');
if(market.enabled)return marketBuy();
try{
const receipt=await api('order',{ids:[...cart]});
const total=receipt.ids.reduce((sum,id)=>sum+item(id).usdCents,0);
receipt.ids.forEach(id=>orders.add(id));save('orders-'+user.key,[...orders]);cart.clear();save('cart',[]);render();
dialog('Демо-заказ оформлен','<p>Сумма заказа — '+money(total)+'. Деньги не списаны. Список покупок сохранён в этом браузере.</p><button class="primary" data-act="orders">Мои покупки</button>')
}catch(e){if(e.code===401||e.code===403){await session();basket()}else throw e}
}
const ready=initMarket().then(session).catch(()=>{
 if(market.enabled){
  items=[];filters.cat=[];cart.clear();fav.clear();render();
  message('Не удалось загрузить данные Supabase.');
 }else message('Сервер недоступен. Запусти START.bat, чтобы войти.');
});
document.addEventListener('submit',async event=>{
 const form=event.target;
 if(!['marketAuth','sellerForm'].includes(form.id))return;
 event.preventDefault();
 const data=Object.fromEntries(new FormData(form));
 const buttons=[...form.querySelectorAll('button')];
 const action=event.submitter?.value||'login';
 buttons.forEach(button=>button.disabled=true);
 try{
  if(form.id==='sellerForm'){
   const {price,...fields}=data;
   await marketApi('submit',{...fields,seller_id:user.key,section_id:Number(data.section_id),usd_cents:Math.round(Number(price)*100)});
   modal.close();message('Товар отправлен на модерацию');
  }else{
   const result=await marketApi(action,{email:data.email.trim(),password:data.password});
   if(!result?.access_token){
    $('#marketError').textContent='Проверь почту и подтверди регистрацию.';
    return;
   }
   saveMarketToken(result);
   await session();
   modal.close();
   if(afterLogin==='cart')basket();
   else if(afterLogin==='orders'){mode='orders';reset()}
   else message('Вход выполнен');
  }
 }catch(err){if($('#marketError'))$('#marketError').textContent=err.message}
 finally{buttons.forEach(button=>button.disabled=false)}
});
document.addEventListener('click',async e=>{
if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();return}
const b=e.target.closest('[data-act]');if(!b)return;
const {act,key}=b.dataset,id=Number(b.dataset.id);
try{
if(['home','orders','fav'].includes(act)){
await ready;if(act==='orders'&&!user)return profile(act);modal.close();mode=act;reset();window.scrollTo(0,0);return}
switch(act){
case 'profile':await ready;return profile();
case 'login':
if(!local){if(!loginPath){$('#error').textContent='Запусти сайт через START.bat.';return}sessionStorage.setItem('mv-next',afterLogin);window.open(loginPath,'_top');return}
b.disabled=true;
try{await api('login',{pin:$('#pin').value.trim()});await session();modal.close();if(afterLogin==='cart')basket();else if(afterLogin==='orders'){mode='orders';reset()}else message('Вход выполнен')}catch(err){if($('#error'))$('#error').textContent=err.code===429?'Слишком много попыток. Подожди минуту.':'Проверь код в окне сервера.'}finally{b.disabled=false}return;
case 'logout':await api('logout',{});if(!local){window.open(logoutPath,'_top');return}modal.close();mode='home';await session();return;
case 'cart':return basket();
case 'detail':return item(id)&&detail(item(id));
case 'seller':return sellerForm();
case 'moderator':return await moderatorQueue();
case 'review-yes':case 'review-no':
b.disabled=true;
try{await marketApi('review',{p_id:id,p_approve:act==='review-yes'});await marketCatalog();render();return await moderatorQueue()}
finally{b.disabled=false}
case 'market-logout':
await preferenceWrite.catch(()=>{});
await marketApi('logout',{});
saveMarketToken(null);pendingPurchase=null;cart=new Set();fav=new Set();
modal.close();mode='home';return await session();
case 'close':return modal.close();
case 'checkout':await ready;b.disabled=true;try{await checkout()}finally{b.disabled=false}return;
case 'like':fav.has(id)?fav.delete(id):fav.add(id);if(market.enabled&&user)await persistMarket();else save('fav',[...fav]);break;
case 'add':if(!item(id))return;cart.add(id);if(market.enabled&&user)await persistMarket();else save('cart',[...cart]);if(modal.open)modal.close();message('Товар в корзине');break;
case 'remove':cart.delete(id);if(market.enabled&&user)await persistMarket();else save('cart',[...cart]);basket();break;
case 'list':case 'grid':layout=act;save('layout',act);break;
case 'game':game=id;break;
case 'group':collapsed.has(key)?collapsed.delete(key):collapsed.add(key);break;
case 'cleargame':game=0;break;
case 'uncheck':selected[key].delete(filters[key][id]);break;
case 'reset':return reset();
case 'filters':dialog('Фильтры','<div class="filterSheet"></div><button class="secondary" data-act="reset">Сбросить</button><button id="showResults" class="primary" data-act="close">Показать</button>');sidebar();return;
case 'help':return dialog('Как работает каталог','<p>Выбери игру и тип проекта. Нажми на карточку, чтобы проверить версию игры и загрузчик.</p>' +(market.enabled?'<p>Выбери валюту в шапке. При оплате эфирами 1 USD равен 100 эфирам. За подтверждённую денежную покупку начисляется 2,5%.</p>':'<p>Каталог работает в деморежиме. Цены примерные. Демо-заказы сохраняются в этом браузере.</p>'))
}
render()
}catch{if(modal.open)dialog('Ошибка соединения','<p>Не удалось выполнить запрос. Попробуй ещё раз.</p>');else message('Ошибка соединения')}
});
document.addEventListener('change',e=>{const k=e.target.dataset.filter;if(k){let s=selected[k],v=filters[k][e.target.value];if(e.target.checked)s.add(v);else s.delete(v);render()}});
$('#currency').addEventListener('change',async event=>{
 market.currency=event.target.value;
 save('currency',market.currency);
 render();
 try{await persistMarket()}catch{message('Не удалось сохранить валюту в профиле.')}
});
document.addEventListener('keydown',e=>{if(e.key==='/'&&!modal.open&&document.activeElement!==search){e.preventDefault();search.focus()}if(e.key==='Enter'&&e.target.id==='pin')$('[data-act="login"]').click()});
search.oninput=render;sort.onchange=render;render();
ready.then(()=>{try{const n=sessionStorage.getItem('mv-next');sessionStorage.removeItem('mv-next');if(user&&n==='cart')basket();if(user&&n==='orders'){mode='orders';render()}}catch{}});

