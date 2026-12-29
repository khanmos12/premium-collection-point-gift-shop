'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),https=require('https');
const PORT=process.env.PORT||3000;
const DATA_FILE=process.env.DATA_FILE||path.join(__dirname,'data.json');
const UPLOAD_DIR=process.env.UPLOAD_DIR||path.join(__dirname,'public','uploads');
const ADMIN_PASSWORD=process.env.ADMIN_PASSWORD||'';
const STRIPE_SECRET_KEY=process.env.STRIPE_SECRET_KEY||'';
const STRIPE_WEBHOOK_SECRET=process.env.STRIPE_WEBHOOK_SECRET||'';
fs.mkdirSync(UPLOAD_DIR,{recursive:true});

const seed=()=>({
 settings:{shopName:'Premium Collection Point UK — Gift Shop',whatsapp:'07876 357106',address:'100 Bolton Road, Blackburn BB2 3PZ',deliveryFee:4.99,freeDeliveryOver:75,currency:'GBP'},
 products:[
  ['led-love-candle','LED Love Candle with Teddy Bears','Gifts',24.99,'Light-up love candle with rose detail and two teddy bears. A romantic gift for anniversaries and Valentine’s Day.',true],
  ['gold-glassware-set','Gold & Black Ornate Glassware Set','Crockery',89.99,'Ornate gold-patterned decanters with matching glasses — a statement set for entertaining.',true],
  ['silver-dinner-set','Silver Scalloped Dinner Set','Crockery',119.99,'White and silver scalloped dinner service with bowls and plates in a pearl finish.',true],
  ['white-tea-set','White & Silver Tea Set with Stand','Kitchenware',64.99,'Elegant white teapot and cups with silver trim, presented on a stand.',true],
  ['crown-serving-pots','Crown-Lid Serving Pots','Kitchenware',79.99,'Luxury crown-lid serving pots with gold detailing, available in assorted colours.',true],
  ['silver-square-dinner-set','Silver Square Dinner Set','Crockery',99.99,'Modern square dinner set with silver scalloped edges.',false],
  ['boys-black-sherwani','Boys Black Sherwani Jacket','Clothing',49.99,'Smart black embroidered sherwani jacket for boys — ideal for weddings and celebrations.',false],
  ['boys-blue-sherwani','Boys Blue & Gold Sherwani Suit','Clothing',59.99,'Blue and gold patterned sherwani suit for boys with matching trousers.',false],
  ['mens-white-tuxedo','Men’s White Tuxedo Jacket','Clothing',129.99,'White tuxedo jacket with black satin lapels and bow tie styling.',false],
  ['mens-red-velvet-jacket','Men’s Red Velvet Jacket','Clothing',119.99,'Rich red velvet jacket with black lapels for parties and events.',false]
 ].map((p,i)=>({id:'p'+(i+1),slug:p[0],name:p[1],category:p[2],price:p[3],description:p[4],featured:p[5],image:'/images/'+p[0]+'.jpg',stock:10,available:true})),
 orders:[]
});
let db;
try{db=JSON.parse(fs.readFileSync(DATA_FILE,'utf8'));if(!db.settings||!Array.isArray(db.products))throw 0;}catch(e){db=seed();save();}
function save(){try{fs.writeFileSync(DATA_FILE,JSON.stringify(db,null,2));}catch(e){console.error('save failed',e.message);}}
const send=(res,code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store'});res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));};
const readBody=(req,limit=8e6)=>new Promise((resolve,reject)=>{let chunks=[],n=0;req.on('data',c=>{n+=c.length;if(n>limit){reject(new Error('Too large'));req.destroy();}else chunks.push(c);});req.on('end',()=>resolve(Buffer.concat(chunks)));req.on('error',reject);});
const jsonBody=async req=>{const b=await readBody(req);return b.length?JSON.parse(b.toString()):{};};
const escId=s=>String(s||'').replace(/[^a-zA-Z0-9_-]/g,'');
function adminToken(){return crypto.createHmac('sha256',ADMIN_PASSWORD).update('gift-shop-admin').digest('hex');}
function isAdmin(req){if(!ADMIN_PASSWORD)return false;const c=req.headers.cookie||'';const m=c.match(/admin=([a-f0-9]+)/);if(!m)return false;const a=Buffer.from(m[1]),b=Buffer.from(adminToken());return a.length===b.length&&crypto.timingSafeEqual(a,b);}
function serveFile(res,file){const ext=path.extname(file).toLowerCase();const types={'.html':'text/html','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.svg':'image/svg+xml'};if(!types[ext])return send(res,404,{error:'Not found'});fs.readFile(file,(e,d)=>{if(e)return send(res,404,{error:'Not found'});res.writeHead(200,{'Content-Type':types[ext],'Cache-Control':ext==='.html'?'no-store':'public, max-age=86400'});res.end(d);});}
function safeJoin(dir,name){const p=path.resolve(dir,name);return p.startsWith(path.resolve(dir)+path.sep)?p:null;}
const money=n=>Math.round(Number(n||0)*100)/100;

function stripeRequest(method,apiPath,params){
 return new Promise((resolve,reject)=>{
  const body=params?new URLSearchParams(params).toString():'';
  const req=https.request({hostname:'api.stripe.com',path:apiPath,method,headers:{Authorization:'Bearer '+STRIPE_SECRET_KEY,'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)}},res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>{try{const j=JSON.parse(d);res.statusCode>=400?reject(new Error(j.error?.message||'Stripe error')):resolve(j);}catch(e){reject(e);}});});
  req.on('error',reject);req.end(body);
 });
}

async function createStripeSession(order,origin){
 const params={mode:'payment',success_url:origin+'/success?order='+order.ref+'&session_id={CHECKOUT_SESSION_ID}',cancel_url:origin+'/cancel?order='+order.ref,'metadata[order_ref]':order.ref};
 if(order.customer.email)params.customer_email=order.customer.email;
 order.items.forEach((it,i)=>{params[`line_items[${i}][price_data][currency]`]='gbp';params[`line_items[${i}][price_data][product_data][name]`]=it.name;params[`line_items[${i}][price_data][unit_amount]`]=Math.round(it.price*100);params[`line_items[${i}][quantity]`]=it.qty;});
 if(order.deliveryFee>0){const i=order.items.length;params[`line_items[${i}][price_data][currency]`]='gbp';params[`line_items[${i}][price_data][product_data][name]`]='Delivery';params[`line_items[${i}][price_data][unit_amount]`]=Math.round(order.deliveryFee*100);params[`line_items[${i}][quantity]`]=1;}
 return stripeRequest('POST','/v1/checkout/sessions',params);
}

const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://x'),p=url.pathname;
  if(p==='/healthz')return send(res,200,{ok:true});
  if(p==='/'||p==='/index.html')return serveFile(res,path.join(__dirname,'public','index.html'));
  if(p==='/admin')return serveFile(res,path.join(__dirname,'public','admin.html'));
  if(p==='/success'||p==='/cancel')return serveFile(res,path.join(__dirname,'public','index.html'));
  if(p.startsWith('/images/')){const f=safeJoin(path.join(__dirname,'public','images'),path.basename(p));return f?serveFile(res,f):send(res,404,{error:'Not found'});}
  if(p.startsWith('/uploads/')){const f=safeJoin(UPLOAD_DIR,path.basename(p));return f?serveFile(res,f):send(res,404,{error:'Not found'});}

  if(p==='/api/products'&&req.method==='GET')return send(res,200,{settings:db.settings,products:db.products.filter(x=>x.available!==false),stripeEnabled:!!STRIPE_SECRET_KEY});
  if(p==='/api/order-status'&&req.method==='GET'){
    const order=db.orders.find(o=>o.ref===url.searchParams.get('ref'));if(!order)return send(res,404,{error:'Order not found'});
    const sid=url.searchParams.get('session_id');
    if(sid&&STRIPE_SECRET_KEY&&order.paymentStatus!=='paid'){try{const s=await stripeRequest('GET','/v1/checkout/sessions/'+encodeURIComponent(sid));if(s.payment_status==='paid'&&s.metadata?.order_ref===order.ref){order.paymentStatus='paid';order.status='paid';save();}}catch(e){}}
    return send(res,200,{ref:order.ref,total:order.total,status:order.status,paymentStatus:order.paymentStatus,paymentMethod:order.paymentMethod});
  }
  if(p==='/api/checkout'&&req.method==='POST'){
    const b=await jsonBody(req);
    const items=(b.items||[]).map(it=>{const prod=db.products.find(x=>x.id===it.id&&x.available!==false);if(!prod)return null;const qty=Math.max(1,Math.min(99,parseInt(it.qty)||1));return{id:prod.id,name:prod.name,price:money(prod.price),qty};}).filter(Boolean);
    if(!items.length)return send(res,400,{error:'Basket is empty'});
    const c=b.customer||{};
    if(!c.name||!c.phone)return send(res,400,{error:'Name and phone are required'});
    const fulfilment=b.fulfilment==='collection'?'collection':'delivery';
    if(fulfilment==='delivery'&&!c.address)return send(res,400,{error:'Delivery address is required'});
    const subtotal=money(items.reduce((s,i)=>s+i.price*i.qty,0));
    const deliveryFee=fulfilment==='collection'||subtotal>=Number(db.settings.freeDeliveryOver||0)?0:money(db.settings.deliveryFee);
    const order={ref:'PCP-'+Date.now().toString(36).toUpperCase(),createdAt:new Date().toISOString(),items,subtotal,deliveryFee,total:money(subtotal+deliveryFee),fulfilment,customer:{name:String(c.name).slice(0,120),phone:String(c.phone).slice(0,40),email:String(c.email||'').slice(0,160),address:String(c.address||'').slice(0,500)},notes:String(b.notes||'').slice(0,1000),status:'new',paymentStatus:'unpaid',paymentMethod:STRIPE_SECRET_KEY?'stripe':(b.paymentMethod==='bank'?'bank-transfer':'pay-on-collection')};
    db.orders.unshift(order);save();
    if(STRIPE_SECRET_KEY){
      try{const origin=(req.headers['x-forwarded-proto']||'http')+'://'+req.headers.host;const session=await createStripeSession(order,origin);order.stripeSessionId=session.id;save();return send(res,201,{ref:order.ref,total:order.total,checkoutUrl:session.url,paymentMethod:'stripe'});}
      catch(e){order.paymentStatus='stripe-error';save();return send(res,502,{error:'Payment could not be started: '+e.message,ref:order.ref});}
    }
    return send(res,201,{ref:order.ref,total:order.total,paymentMethod:order.paymentMethod,message:order.paymentMethod==='bank-transfer'?'Order saved. Bank transfer details to be confirmed by the shop.':'Order saved. Pay on collection / as arranged with the shop.'});
  }
  if(p==='/api/stripe-webhook'&&req.method==='POST'){
    const raw=await readBody(req,1e6);
    if(STRIPE_WEBHOOK_SECRET){
      const sig=req.headers['stripe-signature']||'';const parts=Object.fromEntries(sig.split(',').map(x=>x.split('=')));
      const expected=crypto.createHmac('sha256',STRIPE_WEBHOOK_SECRET).update(parts.t+'.'+raw.toString()).digest('hex');
      if(!parts.v1||!crypto.timingSafeEqual(Buffer.from(parts.v1),Buffer.from(expected)))return send(res,400,{error:'Bad signature'});
    }
    const event=JSON.parse(raw.toString());
    if(event.type==='checkout.session.completed'){const ref=event.data.object.metadata?.order_ref;const order=db.orders.find(o=>o.ref===ref);if(order){order.paymentStatus='paid';order.status='paid';save();}}
    return send(res,200,{received:true});
  }

  // Admin
  if(p==='/api/admin/login'&&req.method==='POST'){
    if(!ADMIN_PASSWORD)return send(res,503,{error:'Admin is locked: ADMIN_PASSWORD is not set on the server.'});
    const b=await jsonBody(req);const a=Buffer.from(String(b.password||'')),bb=Buffer.from(ADMIN_PASSWORD);
    if(a.length!==bb.length||!crypto.timingSafeEqual(a,bb))return send(res,401,{error:'Wrong password'});
    res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':`admin=${adminToken()}; HttpOnly; Path=/; SameSite=Lax${req.headers['x-forwarded-proto']==='https'?'; Secure':''}`});return res.end(JSON.stringify({ok:true}));
  }
  if(p.startsWith('/api/admin/')){
    if(!ADMIN_PASSWORD)return send(res,503,{error:'Admin is locked: ADMIN_PASSWORD is not set.'});
    if(!isAdmin(req))return send(res,401,{error:'Login required'});
    if(p==='/api/admin/data'&&req.method==='GET')return send(res,200,{settings:db.settings,products:db.products,orders:db.orders,stripeEnabled:!!STRIPE_SECRET_KEY});
    if(p==='/api/admin/settings'&&req.method==='POST'){const b=await jsonBody(req);db.settings={...db.settings,shopName:String(b.shopName||db.settings.shopName),whatsapp:String(b.whatsapp||''),address:String(b.address||''),deliveryFee:money(b.deliveryFee),freeDeliveryOver:money(b.freeDeliveryOver)};save();return send(res,200,{settings:db.settings});}
    if(p==='/api/admin/upload'&&req.method==='POST'){
      const b=await jsonBody(req,8e6);const m=String(b.dataUrl||'').match(/^data:(image\/(jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
      if(!m)return send(res,400,{error:'Only JPG, PNG, WebP or GIF images are allowed'});
      const buf=Buffer.from(m[3],'base64');if(buf.length>5e6)return send(res,400,{error:'Image too large (max 5MB)'});
      const ext={jpeg:'.jpg',png:'.png',webp:'.webp',gif:'.gif'}[m[2]];
      const name=Date.now().toString(36)+'-'+crypto.randomBytes(4).toString('hex')+ext;
      fs.writeFileSync(path.join(UPLOAD_DIR,name),buf);return send(res,201,{url:'/uploads/'+name});
    }
    if(p==='/api/admin/products'&&req.method==='POST'){
      const b=await jsonBody(req);
      const prod={id:b.id?escId(b.id):'p'+Date.now().toString(36),name:String(b.name||'Untitled').slice(0,160),category:String(b.category||'Gifts').slice(0,60),price:money(b.price),description:String(b.description||'').slice(0,2000),image:String(b.image||'').slice(0,500),stock:Math.max(0,parseInt(b.stock)||0),available:b.available!==false,featured:!!b.featured};
      const i=db.products.findIndex(x=>x.id===prod.id);if(i>=0)db.products[i]={...db.products[i],...prod};else db.products.unshift(prod);
      save();return send(res,200,{product:prod});
    }
    if(p.startsWith('/api/admin/products/')&&req.method==='DELETE'){const id=escId(p.split('/').pop());db.products=db.products.filter(x=>x.id!==id);save();return send(res,200,{ok:true});}
    if(p.startsWith('/api/admin/orders/')&&req.method==='POST'){const ref=p.split('/').pop();const b=await jsonBody(req);const o=db.orders.find(x=>x.ref===ref);if(!o)return send(res,404,{error:'Not found'});o.status=String(b.status||o.status).slice(0,40);save();return send(res,200,{order:o});}
  }
  return send(res,404,{error:'Not found'});
 }catch(e){console.error(e);return send(res,500,{error:e.message||'Server error'});}
});
server.listen(PORT,'0.0.0.0',()=>console.log('Gift shop listening on '+PORT+(ADMIN_PASSWORD?'':' (admin locked: set ADMIN_PASSWORD)')+(STRIPE_SECRET_KEY?' (Stripe on)':' (Stripe off: fallback checkout)')));
