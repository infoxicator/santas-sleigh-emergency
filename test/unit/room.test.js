import { describe, it, expect, beforeEach } from 'vitest';
import { Room, Rooms } from '../../server/room.js';

function client(role) {
  const c = { role, inbox: [], send: (s) => c.inbox.push(JSON.parse(s)) };
  c.last = (t) => [...c.inbox].reverse().find((m) => m.t === t);
  return c;
}

describe('Room', () => {
  let room, tv, phone;
  beforeEach(() => {
    room = new Room('test');
    tv = client('tv');
    phone = client('parent');
    room.join(tv);
    room.join(phone);
  });

  it('sends state on join and tracks presence', () => {
    expect(tv.inbox[0].t).toBe('state');
    expect(phone.last('presence')).toMatchObject({ tv: 1, parent: 1 });
    room.leave(tv);
    expect(phone.last('presence')).toMatchObject({ tv: 0, parent: 1 });
  });

  it('validates + broadcasts parent actions to the TV with updated state', () => {
    const r = room.handle(phone, { t: 'action', name: 'award_star', args: { starNumber: 1, itemSeen: 'red sock' }, source: 'parent' });
    expect(r.ok).toBe(true);
    const msg = tv.last('action');
    expect(msg.action).toEqual({ name: 'award_star', args: { starNumber: 1, itemSeen: 'red sock', accentColor: '#ff3b3b' } });
    expect(msg.source).toBe('parent');
    expect(msg.state.stars[0].itemSeen).toBe('red sock');
  });

  it('relays Santa tool calls from the TV back to the TV itself (single render path)', () => {
    room.handle(tv, { t: 'action', name: 'launch_sleigh', args: '{}', source: 'santa' });
    expect(tv.last('action').source).toBe('santa');
    expect(phone.last('action').state.phase).toBe('flight');
  });

  it('logs and drops invalid actions', () => {
    const r = room.handle(phone, { t: 'action', name: 'trigger_effect', args: { kind: 'lasers' } });
    expect(r.ok).toBe(false);
    expect(tv.last('action')).toBeUndefined();
    expect(phone.last('log').entry.level).toBe('warn');
  });

  it('reset clears magic but keeps the kids', () => {
    room.handle(tv, { t: 'config', kids: [{ name: 'Mia', age: '5' }], provider: 'tavus' });
    room.handle(phone, { t: 'action', name: 'award_star', args: { starNumber: 2 } });
    room.handle(phone, { t: 'control', type: 'reset' });
    expect(room.state.stars.every((s) => s === null)).toBe(true);
    expect(room.state.kids[0].name).toBe('Mia');
    expect(room.state.provider).toBe('tavus');
    expect(tv.last('control').type).toBe('reset');
  });

  it('handles ring / set_phase / end_call controls', () => {
    room.handle(phone, { t: 'control', type: 'ring' });
    expect(room.state.phase).toBe('ringing');
    expect(room.handle(phone, { t: 'control', type: 'set_phase', payload: { phase: 'nope' } }).ok).toBe(false);
    room.handle(phone, { t: 'control', type: 'set_phase', payload: { phase: 'call' } });
    expect(room.state.phase).toBe('call');
    room.handle(phone, { t: 'control', type: 'end_call' });
    expect(room.state.phase).toBe('goodbye');
    expect(room.handle(phone, { t: 'control', type: 'format_disk' }).ok).toBe(false);
  });

  it('passes drawing thumbnails to remotes and remembers the last one', () => {
    expect(room.handle(tv, { t: 'drawing', thumb: 'javascript:alert(1)' }).ok).toBe(false);
    room.handle(tv, { t: 'drawing', thumb: 'data:image/jpeg;base64,AAAA', title: 'Rainbow' });
    expect(phone.last('drawing')).toMatchObject({ title: 'Rainbow' });
    expect(tv.last('drawing')).toBeUndefined();
    const late = client('parent');
    room.join(late);
    expect(late.inbox[0].drawing.title).toBe('Rainbow');
  });

  it('sanitizes room names', () => {
    const rooms = new Rooms();
    expect(rooms.get('North Pole!!').name).toBe('northpole');
    expect(rooms.get().name).toBe('north-pole');
    expect(rooms.get('x')).toBe(rooms.get('X'));
  });
});
