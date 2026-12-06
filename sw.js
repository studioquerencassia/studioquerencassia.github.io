// Service worker do painel: deixa o painel instalável. Não guarda nada em cache,
// então o painel sempre abre atualizado e com os dados do banco.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
