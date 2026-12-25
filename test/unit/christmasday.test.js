import { describe, it, expect } from 'vitest';
import { goalsFor, DAY_GOALS, STAR_GOALS, modeForDate, normalizeAction, applyAction, initialState, toolResultText } from '../../src/shared/actions.js';
import { buildFullPrompt, buildGreeting, personaFor, SANTA_PERSONA } from '../../src/shared/santaPrompt.js';
import { scriptFor, findLine, DAY_SCRIPT, SCRIPT } from '../../src/shared/script.js';
import { visionPrompt, describesTarget } from '../../server/vision.js';
import { backendInstructions } from '../../src/tv/providers/openai.js';
import { claimedStars } from '../../src/tv/providers/gemini.js';
import { Room } from '../../server/room.js';

const kids = [{ name: 'Niamh', say: 'Neeve', age: '6' }, { name: 'Aoife', say: 'Eefa', age: '3' }];

describe('Christmas Day thank-you call', () => {
  it('defaults to Christmas Day on Dec 25-26 and Christmas Eve otherwise', () => {
    expect(modeForDate(new Date(2026, 11, 24, 18))).toBe('eve');
    expect(modeForDate(new Date(2026, 11, 25, 9))).toBe('day');
    expect(modeForDate(new Date(2026, 11, 26, 9))).toBe('day');
    expect(modeForDate(new Date(2026, 11, 27, 9))).toBe('eve');
  });

  it('uses different challenges and a thank-you story', () => {
    expect(goalsFor('day')).toBe(DAY_GOALS);
    expect(goalsFor('eve')).toBe(STAR_GOALS);
    expect(goalsFor(undefined)).toBe(STAR_GOALS);
    const p = buildFullPrompt({ mode: 'day', kids, toy: 'Snowy' });
    expect(p).toMatch(/Christmas Day/);
    expect(p).toMatch(/THANK-YOU HEARTS/);
    expect(p).toMatch(/favourite present/i);
    expect(p).toMatch(/Today is Christmas Day/);
    expect(p).not.toMatch(/can't fly tonight/);
    expect(p).toMatch(/BRITISH Father Christmas/);
    expect(p).toMatch(/Neeve \(spelled "Niamh"/);
    // Christmas Eve is unchanged.
    expect(SANTA_PERSONA).toBe(personaFor('eve'));
    expect(buildFullPrompt({ kids })).toMatch(/can't fly tonight/);
  });

  it('greets with Merry Christmas and the spoken names', () => {
    expect(buildGreeting({ mode: 'day', kids, toy: 'Snowy' })).toBe("Ho ho ho! Merry Christmas, Neeve and Eefa! It's Santa, calling from the North Pole! And look, I'm here with Snowy, your friend!");
    expect(buildGreeting({ kids, toy: '' })).toBe("Ho ho ho! Hello Neeve and Eefa! It's Santa, calling all the way from the North Pole!");
  });

  it('tells Santa about hearts and the victory lap after each tool', () => {
    let s = { ...initialState(), mode: 'day' };
    const a = normalizeAction('award_star', { starNumber: 1 }).action;
    s = applyAction(s, a);
    expect(toolResultText(a, s)).toMatch(/^Heart 1 is glowing \(1\/5\)\. Next is heart 2: Give a teddy/);
    for (const n of [2, 3, 4, 5]) s = applyAction(s, normalizeAction('award_star', { starNumber: n }).action);
    expect(toolResultText(a, s)).toMatch(/victory lap/);
    expect(toolResultText(normalizeAction('launch_sleigh', {}).action, s)).toMatch(/victory lap/);
    expect(toolResultText(normalizeAction('drop_present', { side: 'left' }).action, s)).toMatch(/see you next year/);
    // Eve wording stays.
    const eve = applyAction(initialState(), a);
    expect(toolResultText(a, eve)).toMatch(/^Star 1 is lit \(1\/5\)\. Next is star 2/);
  });

  it('has its own phone script, and every scripted line can be found', () => {
    expect(scriptFor('day')).toBe(DAY_SCRIPT);
    expect(scriptFor('eve')).toBe(SCRIPT);
    expect(findLine('d-hello').text).toMatch(/Merry Christmas/);
    expect(findLine('hello').text).toMatch(/Hello/);
    const ids = [...SCRIPT, ...DAY_SCRIPT].flatMap((s) => s.lines.map((l) => l.id));
    // The shared rescue lines appear in both scripts; everything else is unique.
    const rescue = SCRIPT.at(-1).lines.map((l) => l.id);
    expect(new Set(ids.filter((id) => !rescue.includes(id))).size).toBe(ids.length - rescue.length * 2);
    for (const sec of DAY_SCRIPT) for (const l of sec.lines) if (l.action) expect(normalizeAction(l.action[0], l.action[1]).ok).toBe(true);
  });

  it('checks the camera for the Christmas Day challenge', () => {
    expect(visionPrompt(1, 'day')).toMatch(/toy, present or gift/);
    expect(visionPrompt(1, 'eve')).toMatch(/something red/);
    expect(backendInstructions('day')).toMatch(/Favourite present/);
    expect(backendInstructions('day')).toMatch(/THANK-YOU HEARTS/);
    expect(backendInstructions('eve')).not.toMatch(/HEARTS/);
  });

  it('trusts the vision model when its own description names the target', () => {
    expect(describesTarget(1, 'eve', 'a red square')).toBe(true);
    expect(describesTarget(1, 'eve', 'no red object visible')).toBe(false);
    expect(describesTarget(3, 'eve', 'man wearing a patterned sweater')).toBe(false);
    expect(describesTarget(1, 'day', 'a girl holding a new doll')).toBe(true);
    expect(describesTarget(4, 'day', 'a thank-you card')).toBe(true);
  });

  it('catches Santa saying a heart is glowing', () => {
    expect(claimedStars('Look! Heart number two is glowing!')).toEqual([2]);
    expect(claimedStars('Our thank-you heart just lit up!')).toEqual([0]);
  });

  it('the room remembers the call type across a reset', () => {
    const room = new Room('t');
    const sent = [];
    const tv = { role: 'tv', send: (m) => sent.push(JSON.parse(m)) };
    room.join(tv);
    room.handle(tv, { t: 'config', kids, provider: 'gemini', mode: 'day' });
    expect(room.state.mode).toBe('day');
    room.handle(tv, { t: 'control', type: 'reset' });
    expect(room.state.mode).toBe('day');
    room.handle(tv, { t: 'config', kids, provider: 'gemini', mode: 'nonsense' });
    expect(room.state.mode).toBe('eve');
  });
});
