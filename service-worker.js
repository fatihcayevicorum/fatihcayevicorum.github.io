importScripts("/assets/js/boiler-notification-visuals.js?v=669");
/* R397 - Müşteri bilgilendirme penceresinde Fatih Çay Evi logosu */
self.addEventListener("notificationclick",event=>{
  const raw=event.notification?.data||{},link=raw.link||raw.FCM_MSG?.data?.link||raw.FCM_MSG?.fcmOptions?.link||"/taze-dem-paneli/";
  event.notification.close();
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
    const target=new URL(link,self.location.origin).href,open=list.find(client=>client.url===target&&"focus"in client);
    return open?open.focus():clients.openWindow(target)
  }))
});
importScripts("https://www.gstatic.com/firebasejs/12.16.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.16.0/firebase-messaging-compat.js");
firebase.initializeApp({apiKey:"AIzaSyA9FqCksDbPCkhzDZXrhobHYYgEcpu_RYU",authDomain:"fatihcayevi.firebaseapp.com",projectId:"fatihcayevi",storageBucket:"fatihcayevi.firebasestorage.app",messagingSenderId:"511481308540",appId:"1:511481308540:web:7229a1eb147bc7dfc4f0f9"});
const messaging=firebase.messaging();
messaging.onBackgroundMessage(payload=>{
  if(payload?.notification?.title||payload?.notification?.body)return;
  const data=payload?.data||{},type=String(data.type||"");
  if(!data.title&&!data.body)return;
  return self.registration.showNotification(globalThis.fatihNotificationTitle(data,data.title||"Fatih Çay Evi"),{
    body:globalThis.fatihNotificationBody(data,data.body||""),...globalThis.fatihNotificationVisuals(data),
    tag:data.tag||type||"fatih-admin-tea",renotify:true,data:{link:data.link||"/taze-dem-paneli/"}
  })
});
const VERSION="fatih-cay-evi-r682-taze-dem",STATIC_CACHE=`${VERSION}-static`,RUNTIME_CACHE=`${VERSION}-runtime`;
const CORE=[
  "./faturalarim/","./faturalarim/index.html","./faturalarim/script.js?v=672","./faturalarim/style.css?v=672","./faturalarim/ocr-parser.js?v=671","./assets/js/supplier-report.js?v=672",
  "./assets/js/boiler-notification-visuals.js?v=669",
  "./assets/icons/boiler/badge-r669.png",
  "./assets/icons/boiler/red-alert-r668.png","./assets/icons/boiler/orange-alert-r668.png","./assets/icons/boiler/wifi-r668.png","./assets/icons/boiler/link-r668.png","./assets/icons/boiler/unlink-r668.png","./assets/icons/boiler/power-r668.png","./assets/icons/boiler/target-r668.png","./assets/icons/boiler/sensor-r668.png","./assets/icons/boiler/shield-r668.png","./assets/icons/boiler/shield-warning-r668.png",

  "./akilli-kazan/","./akilli-kazan/index.html","./akilli-kazan/script.js","./assets/js/smart-boiler.js","./assets/js/smart-boiler-plan.js","./assets/js/smart-boiler-live.js","./assets/js/smart-boiler-settings.js","./assets/js/smart-boiler-settings.js?v=663","./assets/css/smart-boiler.css",
  "./assets/js/product-group-summary.js","./assets/css/product-group-summary.css",
  "./assets/js/product-pricing.js","./assets/js/current-account-pricing.js","./assets/js/current-account-pricing-store.js",
  "./assets/js/sales-mode.js","./assets/js/table-layout.js","./assets/js/theme.js","./assets/js/theme.js?v=677","./assets/js/finance-account-compat.js","./assets/js/finance-real-accounts.js","./assets/js/payment-methods.js","./assets/js/payment-account-routing.js","./assets/css/theme.css","./assets/css/theme.css?v=677",
  "./islem-gecmisi/","./islem-gecmisi/index.html","./islem-gecmisi/style.css","./islem-gecmisi/script.js",
  "./birikim-hesaplari/","./birikim-hesaplari/index.html","./birikim-hesaplari/style.css","./birikim-hesaplari/script.js","./assets/js/savings.js","./isletme-asistani/campaign-cost.js","./assets/js/estimated-cost.js","./menu-yonetimi/cost-groups.js","./assets/js/stock-recipe.js","./assets/js/collection-summary.js",
  "./","./index.html","./offline.html","./assets/images/logo.png","./assets/css/home.css","./assets/css/home-dynamic.css","./assets/css/campaign-enhancements.css","./assets/css/news-campaign-layout.css",
  "./assets/js/home.js","./assets/js/tea-live.js","./assets/js/site-dynamic.js","./assets/js/admin-push.js","./assets/js/customer-push.js","./assets/js/merchant-push.js","./assets/js/admin-notifications.js","./assets/js/notification-sounds.js",
  "./menu.html","./assets/css/menu.css","./assets/js/menu.js","./yonetici-giris.html","./assets/css/yonetici-giris.css","./assets/js/yonetici-giris.js","./esnaf-giris.html","./assets/css/esnaf-giris.css","./assets/js/esnaf-giris.js",
  "./assets/js/firebase-config.js","./assets/js/admin-access.js","./assets/js/device-access.js","./taze-dem-paneli/","./taze-dem-paneli/index.html",
  "./yonetim-merkezi/","./yonetim-merkezi/index.html","./yonetim-merkezi/style.css","./yonetim-merkezi/script.js",
  "./tanimlamalar/","./tanimlamalar/index.html","./tanimlamalar/style.css","./tanimlamalar/script.js",
  "./bildirim-merkezi/","./bildirim-merkezi/index.html","./bildirim-merkezi/style.css","./bildirim-merkezi/script.js",
  "./taze-dem-paneli/style.css","./taze-dem-paneli/script.js",
  "./adisyon/index.html","./adisyon/style.css","./adisyon/script.js","./adisyon/enhancements.css","./adisyon/internal-consumption.js","./adisyon/polish.css","./adisyon/polish.css?v=674","./adisyon/quick-cash.css","./adisyon/quick-cash.js","./adisyon/personnel-mode.css","./adisyon/personnel-mode.js","./adisyon/history-modal.css","./adisyon/history-modal.js","./adisyon-gecmisi/","./adisyon-gecmisi/index.html","./adisyon-gecmisi/style.css","./adisyon-gecmisi/script.js",
  "./stok-yonetimi/index.html","./stok-yonetimi/style.css","./stok-yonetimi/simple-stock.css","./stok-yonetimi/script.js",
  "./cari-hesaplar/","./cari-hesaplar/index.html","./cari-hesaplar/style.css","./cari-hesaplar/script.js",
  "./siparis-listesi/","./siparis-listesi/index.html","./siparis-listesi/style.css","./siparis-listesi/script.js",
  "./kasa-hesap-yonetimi/","./kasa-hesap-yonetimi/index.html","./kasa-hesap-yonetimi/style.css","./kasa-hesap-yonetimi/script.js",
  "./esnaf-paneli/index.html","./esnaf-paneli/style.css","./esnaf-paneli/header-enhancements.css","./esnaf-paneli/order-types.css","./esnaf-paneli/script.js",
  "./esnaf-yonetimi/index.html","./esnaf-yonetimi/style.css","./esnaf-yonetimi/enhancements.css","./esnaf-yonetimi/balance-correction.css","./esnaf-yonetimi/device-reset.css","./esnaf-yonetimi/script.js",
  "./raporlar/index.html","./raporlar/style.css?v=682","./raporlar/script.js?v=682",
  "./isletme-asistani/","./isletme-asistani/index.html","./isletme-asistani/style.css","./isletme-asistani/script.js",
  "./personel-yonetimi/","./personel-yonetimi/index.html","./personel-yonetimi/style.css","./personel-yonetimi/script.js",
  "./assets/js/backup-package.js","./veri-yonetimi/index.html","./veri-yonetimi/style.css","./veri-yonetimi/script.js",
  "./kullanici-yonetimi/device-reset.css",
  "./assets/css/panel-header.css","./assets/css/panel-scroll.css","./assets/css/management-forms.css","./assets/js/panel-scroll.js","./assets/js/management-forms.js","./assets/js/system-confirm.js","./assets/js/internal-consumption-guard.js","./assets/js/system-ui.js","./assets/js/connection-status.js","./assets/js/pwa.js","./assets/js/sensitive-access.js","./assets/js/offline-firestore.js",
  "./menu-yonetimi/","./menu-yonetimi/index.html","./menu-yonetimi/style.css","./menu-yonetimi/script.js",
  "./ana-sayfa-yonetimi/","./ana-sayfa-yonetimi/index.html","./ana-sayfa-yonetimi/style.css","./ana-sayfa-yonetimi/enhancements.css","./ana-sayfa-yonetimi/script.js",
  "./kullanici-yonetimi/","./kullanici-yonetimi/index.html","./kullanici-yonetimi/style.css","./kullanici-yonetimi/script.js",
  "./manifest.webmanifest","./admin-manifest.webmanifest",
  "./esnaf-manifest.webmanifest","./assets/icons/icon-192.png","./assets/icons/icon-512.png","./assets/icons/notification-badge-96.png",
  "./assets/icons/icon-maskable-192.png","./assets/icons/icon-maskable-512.png"
];
const EXTERNAL_CORE=[
  "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js",
  "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js",
  "https://www.gstatic.com/firebasejs/12.16.0/firebase-functions.js",
  "https://www.gstatic.com/firebasejs/12.16.0/firebase-storage.js",
  "https://www.gstatic.com/firebasejs/12.16.0/firebase-messaging.js",
  "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.6.0/css/all.min.css",
  "https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap",
  "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap"
];
self.addEventListener("install",event=>{event.waitUntil(caches.open(STATIC_CACHE).then(cache=>Promise.allSettled([...CORE,...EXTERNAL_CORE].map(url=>cache.add(url)))).then(()=>self.skipWaiting()))});
self.addEventListener("activate",event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith("fatih-cay-evi-")&&!key.startsWith(VERSION)).map(key=>caches.delete(key)))).then(()=>self.clients.claim()))});
self.addEventListener("message",event=>{if(event.data?.type==="SKIP_WAITING")self.skipWaiting()});
async function matchAppCache(request){const exact=await caches.match(request);if(exact)return exact;const url=new URL(request.url);if(url.origin!==self.location.origin)return null;url.search="";return await caches.match(url.href)}
self.addEventListener("fetch",event=>{
  const request=event.request;if(request.method!=="GET")return;
  const url=new URL(request.url),staticHosts=["www.gstatic.com","cdnjs.cloudflare.com","fonts.googleapis.com","fonts.gstatic.com"];
  if(url.origin!==self.location.origin){
    if(!staticHosts.includes(url.hostname))return;
    event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{if(response.ok||response.type==="opaque"){const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy))}return response})));
    return;
  }
  if(url.pathname.endsWith("/assets/js/smart-boiler-settings.js")){
    const latest=new URL(url);latest.searchParams.set("v","663");
    event.respondWith(caches.open(RUNTIME_CACHE).then(async cache=>{
      try{const response=await fetch(latest.href,{cache:"reload"});if(response.ok){await cache.put(latest.href,response.clone());return response}return (await cache.match(latest.href))||response}
      catch{return (await cache.match(latest.href))||await matchAppCache(new Request(latest.href))||await matchAppCache(request)||Response.error()}
    }));return;
  }
  if(url.pathname.endsWith("/assets/js/system-ui.js")){
    const latest=new URL(url);latest.searchParams.set("v","659");
    event.respondWith(caches.open(RUNTIME_CACHE).then(async cache=>{const cached=await cache.match(latest.href);if(cached)return cached;const response=await fetch(latest.href);if(response.ok)await cache.put(latest.href,response.clone());return response}).catch(()=>matchAppCache(request)));
    return;
  }
  if(url.pathname.endsWith('/assets/js/admin-access.js')){
    const latest=new URL(url);latest.searchParams.set('v','592');
    event.respondWith(caches.open(RUNTIME_CACHE).then(async cache=>{const cached=await cache.match(latest.href);if(cached)return cached;const response=await fetch(latest.href);if(response.ok)await cache.put(latest.href,response.clone());return response}).catch(()=>matchAppCache(request)));return;
  }
  if(url.pathname.endsWith("/assets/js/connection-status.js")&&url.searchParams.get("v")!=="510"){
    const latest=new URL(url);latest.searchParams.set("v","510");
    event.respondWith(fetch(latest.href).then(response=>{if(response.ok){const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>matchAppCache(request)));
    return;
  }
  if(url.pathname.endsWith("/assets/js/system-confirm.js")&&url.searchParams.get("v")!=="566"){const latest=new URL(url);latest.searchParams.set("v","566");event.respondWith(fetch(latest.href).then(response=>{if(response.ok){const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>matchAppCache(request)));return;}
  if(url.pathname.endsWith("/assets/js/pwa.js")&&url.searchParams.get("v")!=="571"){const latest=new URL(url);latest.searchParams.set("v","571");event.respondWith(fetch(latest.href).then(response=>{if(response.ok){const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>matchAppCache(request)));return;}
  if(url.pathname.endsWith("/assets/css/theme.css")||url.pathname.endsWith("/assets/js/theme.js")){
    const latest=new URL(url);latest.searchParams.set("v","677");
    event.respondWith(caches.open(RUNTIME_CACHE).then(async cache=>{
      const cached=await cache.match(latest.href)||await caches.match(latest.href);if(cached)return cached;
      try{const response=await fetch(latest.href,{cache:"reload"});if(response.ok){try{await cache.put(latest.href,response.clone())}catch{}return response}return await matchAppCache(new Request(latest.href))||response}
      catch{return await matchAppCache(new Request(latest.href))||await matchAppCache(request)||Response.error()}
    }));return;
  }
  if(url.pathname.endsWith("/veri-yonetimi/script.js")&&url.searchParams.get("v")!=="575"){const latest=new URL(url);latest.searchParams.set("v","575");event.respondWith(fetch(latest.href).then(response=>{if(response.ok){const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>matchAppCache(request)));return;}
  if(request.mode==="navigate"){event.respondWith(fetch(request).then(response=>{const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy));return response}).catch(async()=>await matchAppCache(request)||await caches.match("./offline.html")));return}
  if(/\.(?:js|css)$/.test(url.pathname)){
    event.respondWith(caches.open(RUNTIME_CACHE).then(async cache=>{const cached=await cache.match(request);if(cached)return cached;const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response}).catch(()=>matchAppCache(request)));return;
  }
  event.respondWith(fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(RUNTIME_CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>matchAppCache(request)))
});

