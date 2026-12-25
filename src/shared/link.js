// Browser WebSocket link to the room, with auto-reconnect and an offline queue.
export function roomName() {
  const p = new URLSearchParams(location.search);
  return p.get('room') || 'north-pole';
}

export function createLink({ role, onMessage, onStatus = () => {} }) {
  let ws = null;
  let retry = 0;
  let closed = false;
  const queue = [];

  const connect = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?room=${encodeURIComponent(roomName())}&role=${role}`);
    ws.onopen = () => {
      retry = 0;
      onStatus(true);
      ws.send(JSON.stringify({ t: 'hello', role }));
      for (const m of queue.splice(0)) ws.send(m);
    };
    ws.onmessage = (ev) => {
      try {
        onMessage(JSON.parse(ev.data));
      } catch (e) {
        console.error('bad ws message', e);
      }
    };
    ws.onclose = () => {
      onStatus(false);
      if (closed) return;
      setTimeout(connect, Math.min(4000, 300 * 2 ** retry++));
    };
    ws.onerror = () => ws.close();
  };
  connect();

  return {
    send(msg) {
      const s = JSON.stringify(msg);
      if (ws && ws.readyState === 1) ws.send(s);
      else if (queue.length < 50) queue.push(s);
    },
    get connected() {
      return !!ws && ws.readyState === 1;
    },
    close() {
      closed = true;
      ws?.close();
    }
  };
}
