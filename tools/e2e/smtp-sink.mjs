import { createServer } from 'node:net';

export async function startSmtpSink() {
  const messages = [];
  const sockets = new Set();
  const smtp = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write('220 localhost test\r\n');
    let buffer = '', to = '', text = '', data = false;
    socket.on('data', chunk => {
      buffer += chunk;
      while (buffer.includes('\r\n')) {
        const pos = buffer.indexOf('\r\n');
        const line = buffer.slice(0, pos);
        buffer = buffer.slice(pos + 2);
        if (data) {
          if (line === '.') {
            messages.push({ to, text });
            data = false;
            socket.write('250 accepted\r\n');
          } else {
            text += line + '\n';
          }
        } else if (line.startsWith('EHLO')) {
          socket.write('250 localhost\r\n');
        } else if (line === 'DATA') {
          data = true;
          socket.write('354 continue\r\n');
        } else if (line === 'QUIT') {
          socket.end('221 bye\r\n');
        } else {
          if (line.startsWith('MAIL FROM:')) { to = ''; text = ''; }
          if (line.startsWith('RCPT TO:')) to += line;
          socket.write('250 ok\r\n');
        }
      }
    });
  });
  await new Promise(resolve => smtp.listen(0, '127.0.0.1', resolve));
  return {
    url: 'smtp://127.0.0.1:' + smtp.address().port,
    messages,
    stop() {
      for (const socket of sockets) socket.destroy();
      return new Promise(resolve => smtp.close(resolve));
    },
  };
}
