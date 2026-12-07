/*
  Planning RO — service worker (version 2.3.1)

  Ce qu'il fait :
  - Avec du réseau : il va TOUJOURS chercher la dernière version de la page sur le serveur
    (avant, l'ancienne version restait coincée dans le cache du téléphone).
  - Sans réseau, ou si le réseau est trop lent (plus de 4 secondes) : il affiche la dernière version gardée,
    donc l'appli marche toujours hors connexion.
  - À chaque nouvelle version de ce fichier, il prend la main tout de suite et efface les anciens caches.

  Pour publier une mise à jour de l'appli : il suffit de remplacer index.html sur le serveur.
  Ce fichier-ci n'a plus besoin d'être modifié.
  Vos vacations ne sont pas dans ce cache : elles restent dans la mémoire du navigateur et ne sont jamais effacées ici.
*/
const VERSION = '2.3.1';
const CACHE = 'planning-ro-' + VERSION;
const CORE = ['./', './index.html', './manifest.json', './icon-192.png'];
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.all(CORE.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if(event.data === 'skipWaiting') self.skipWaiting();
});

/* Safari refuse une page servie après une redirection : on la recopie proprement. */
function cleanResponse(res){
  if(!res || !res.redirected) return Promise.resolve(res);
  return res.blob().then(body => new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers }));
}

function fromCache(request){
  return caches.match(request, { ignoreSearch: true }).then(res => {
    if(res || request.mode !== 'navigate') return res;
    return caches.match('./index.html').then(r => r || caches.match('./'));
  });
}

/* Réseau d'abord (en revalidant auprès du serveur), cache en secours. */
function networkFirst(request){
  return new Promise(resolve => {
    let settled = false;
    const finish = res => { if(!settled && res){ settled = true; resolve(res); } };
    const timer = setTimeout(() => { fromCache(request).then(finish); }, NETWORK_TIMEOUT_MS);
    fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(cleanResponse)
      .then(res => {
        clearTimeout(timer);
        if(res && res.ok){
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {});
        }
        if(res && !res.ok && !settled){
          /* erreur du serveur (404, 500…) : on préfère la dernière version gardée si on l'a */
          return fromCache(request).then(cached => finish(cached || res));
        }
        finish(res);
      })
      .catch(() => {
        clearTimeout(timer);
        fromCache(request).then(cached => {
          if(cached) finish(cached);
          else if(!settled){ settled = true; resolve(Response.error()); }
        });
      });
  });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if(request.method !== 'GET') return;
  const url = new URL(request.url);
  if(url.origin !== self.location.origin) return; /* météo, actualités : directement sur Internet */
  event.respondWith(networkFirst(request));
});
