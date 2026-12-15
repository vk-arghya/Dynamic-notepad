const express = require('express');
const http = require('http');
const path = require('path');
const app = express();
const server = http.createServer(app);
const io = require('socket.io')(server, { maxHttpBufferSize: 8500000 });
app.use(express.static(path.join(__dirname, '..', 'client')));
for (const [url, file] of Object.entries({
  '/konva.js': 'konva/konva.min.js',
  '/inter.woff2': '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  '/icons.js': 'lucide/dist/umd/lucide.min.js',
  '/purify.js': 'dompurify/dist/purify.min.js'
})) {
  app.get(url, (_, res) => res.sendFile(path.join(__dirname, '..', 'node_modules', file)));
}

let drawing = [];
let note = { title: '', html: '', updated: Date.now() };
function updateOnlineCount() {
  io.emit('online-count', io.of('/').sockets.size);
}
io.on('connection', socket => {
  updateOnlineCount();
  socket.on('disconnect', updateOnlineCount);
  socket.emit('text-update', note);
  socket.emit('drawing', drawing);
  socket.on('clear-all', () => {
    note = { title: '', html: '', updated: Date.now() };
    drawing = [];
    io.emit('text-update', note);
    io.emit('drawing', drawing, note.updated);
    io.emit('cleared');
  });
  socket.on('drawing', items => {
    if (!Array.isArray(items) || items.length > 500 || JSON.stringify(items).length > 8000000) return;
    drawing = items;
    note.updated = Date.now();
    socket.broadcast.emit('drawing', drawing, note.updated);
  });
  socket.on('text-change', data => {
    if (typeof data?.title !== 'string' || typeof data.html !== 'string') return;
    note = { title: data.title.slice(0, 120), html: data.html, updated: Date.now() };
    socket.broadcast.emit('text-update', note);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log('Listening on http://localhost:' + port));
