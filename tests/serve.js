// Petit serveur statique pour les tests : sert la racine du dépôt sur le port 4173.
const http = require('http');
const path = require('path');
const handler = require('serve-handler');

http
  .createServer((req, res) => handler(req, res, { public: path.join(__dirname, '..'), cleanUrls: false, rewrites: [{ source: '/', destination: '/index.html' }] }))
  .listen(4173, () => console.log('static server on http://localhost:4173'));
