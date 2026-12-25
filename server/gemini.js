// Gemini Live API proxy: the browser talks to ws://<host>/gemini, this server holds the key
// and pipes messages to Google's BidiGenerateContent WebSocket.
import { WebSocket } from 'ws';
import { GEMINI_WS, NO_GEMINI_KEY } from './geminiConfig.js';

export { DEFAULT_GEMINI_MODEL } from './geminiConfig.js';

export function attachGeminiProxy(client, { apiKey, log = () => {} }) {
  let upstream = null;
  const pending = [];

  const open = (key) => {
    if (!key) {
      client.send(JSON.stringify({ proxyError: NO_GEMINI_KEY }));
      client.close();
      return;
    }
    upstream = new WebSocket(`${GEMINI_WS}?key=${encodeURIComponent(key)}`);
    upstream.on('open', () => {
      log('Gemini Live connected');
      for (const m of pending.splice(0)) upstream.send(m);
    });
    upstream.on('message', (data) => {
      if (client.readyState === 1) client.send(data.toString());
    });
    upstream.on('close', (code, reason) => {
      log(`Gemini Live closed (${code}) ${reason}`);
      if (client.readyState === 1) {
        client.send(JSON.stringify({ proxyClosed: { code, reason: reason.toString() } }));
        client.close();
      }
    });
    upstream.on('error', (e) => log(`Gemini error: ${e.message}`));
  };

  let first = true;
  client.on('message', (data) => {
    const text = data.toString();
    if (first) {
      first = false;
      let key = apiKey;
      try {
        const m = JSON.parse(text);
        if (m.proxyAuth) {
          key = apiKey || m.proxyAuth.apiKey;
          open(key);
          return;
        }
      } catch {
        /* not auth */
      }
      open(key);
    }
    if (upstream && upstream.readyState === 1) upstream.send(text);
    else pending.push(text);
  });
  client.on('close', () => upstream?.close());
}
