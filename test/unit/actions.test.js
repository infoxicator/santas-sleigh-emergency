import { describe, it, expect } from 'vitest';
import { normalizeAction, applyAction, initialState, toolResultText, TOOL_DEFS, ACTION_NAMES, starsEarned } from '../../src/shared/actions.js';
import { SCRIPT, fillNames, findLine } from '../../src/shared/script.js';
import { buildGreeting, buildKidsContext, buildFullPrompt, toyName, spokenKids } from '../../src/shared/santaPrompt.js';

describe('normalizeAction', () => {
  it('exposes exactly the 6 magic actions', () => {
    expect(ACTION_NAMES).toEqual(['santa_react', 'trigger_effect', 'award_star', 'capture_drawing_to_sleigh', 'launch_sleigh', 'drop_present']);
    for (const t of TOOL_DEFS) expect(t.parameters.type).toBe('object');
  });

  it('parses JSON-string arguments (Tavus sends strings)', () => {
    const r = normalizeAction('award_star', '{"starNumber":"2","itemSeen":"teddy bear","accentColor":"#ffb347"}');
    expect(r).toEqual({ ok: true, action: { name: 'award_star', args: { starNumber: 2, itemSeen: 'teddy bear', accentColor: '#ffb347' } } });
  });

  it('rejects bad JSON, unknown actions, unknown effects and out-of-range stars', () => {
    expect(normalizeAction('award_star', '{nope').ok).toBe(false);
    expect(normalizeAction('make_it_rain', {}).ok).toBe(false);
    expect(normalizeAction('trigger_effect', { kind: 'lasers' }).ok).toBe(false);
    expect(normalizeAction('award_star', { starNumber: 0 }).ok).toBe(false);
    expect(normalizeAction('award_star', { starNumber: 6 }).ok).toBe(false);
  });

  it('fills sensible defaults and sanitizes text + colors', () => {
    const a = normalizeAction('award_star', { starNumber: 1, itemSeen: '<script>red sock</script>', accentColor: 'url(javascript:x)' }).action;
    expect(a.args.itemSeen).not.toMatch(/[<>]/);
    expect(a.args.accentColor).toBe('#ff3b3b');
    expect(normalizeAction('santa_react', { mood: 'grumpy' }).action.args.mood).toBe('happy');
    expect(normalizeAction('drop_present', { side: 'up' }).action.args.side).toBe('center');
    expect(normalizeAction('drop_present', { side: 'left', color: 'red' }).action.args.color).toBe('red');
    expect(normalizeAction('capture_drawing_to_sleigh', undefined).action.args.title).toBe('Magic Drawing');
    expect(normalizeAction('launch_sleigh', '').ok).toBe(true);
  });
});

describe('reducer + tool results', () => {
  it('walks the whole 3-act story', () => {
    let s = initialState();
    for (let n = 1; n <= 5; n++) {
      const a = normalizeAction('award_star', { starNumber: n }).action;
      s = applyAction(s, a);
      const text = toolResultText(a, s);
      if (n < 5) expect(text).toContain(`Next is star ${n + 1}`);
      else expect(text).toContain('launch_sleigh');
    }
    expect(starsEarned(s)).toBe(5);
    s = applyAction(s, normalizeAction('capture_drawing_to_sleigh', { title: 'Rainbow Reindeer' }).action);
    expect(s.drawing.title).toBe('Rainbow Reindeer');
    s = applyAction(s, normalizeAction('launch_sleigh', {}).action);
    expect(s.phase).toBe('flight');
    s = applyAction(s, normalizeAction('drop_present', { side: 'left' }).action);
    expect(s.presents).toHaveLength(1);
  });

  it('does not mutate the previous state', () => {
    const s0 = initialState();
    applyAction(s0, normalizeAction('award_star', { starNumber: 3 }).action);
    expect(s0.stars[2]).toBeNull();
  });

  it('tells Santa to wait for the next unlit star even when stars arrive out of order', () => {
    let s = initialState();
    const a = normalizeAction('award_star', { starNumber: 3 }).action;
    s = applyAction(s, a);
    expect(toolResultText(a, s)).toContain('Next is star 1');
  });
});

describe('script + prompt', () => {
  it('every scripted line triggers a valid action', () => {
    for (const sec of SCRIPT) {
      for (const l of sec.lines) {
        if (l.action) expect(normalizeAction(l.action[0], l.action[1]).ok, l.id).toBe(true);
        if (l.also) expect(normalizeAction(l.also[0], l.also[1]).ok, l.id).toBe(true);
      }
    }
    const ids = SCRIPT.flatMap((s) => s.lines.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(findLine('s4-snap').action[0]).toBe('capture_drawing_to_sleigh');
  });

  it('fills kid names', () => {
    const kids = [{ name: 'Mia' }, { name: 'Leo' }];
    expect(fillNames('Hello {kids}! Hi {k2}!', kids)).toBe('Hello Mia and Leo! Hi Leo!');
    expect(fillNames('Hi {k2}', [{ name: 'Mia' }])).toBe('Hi little one');
    expect(buildGreeting({ kids })).toContain('Hello Mia and Leo');
    expect(buildGreeting({})).toContain('Ho ho ho');
  });

  it('puts personalization in the AI context', () => {
    const ctx = buildKidsContext({ kids: [{ name: 'Mia', age: '5' }, { name: 'Leo', age: '2' }], facts: 'Loves unicorns, dog is called Biscuit' });
    expect(ctx).toContain('Mia, age 5');
    expect(ctx).toContain('Biscuit');
    const prompt = buildFullPrompt({ kids: [{ name: 'Mia' }] });
    for (const name of ACTION_NAMES) expect(prompt).toContain(name);
  });
});

describe('Snowy, the kids\' cuddly toy', () => {
  it('Santa greets with Snowy by default and the prompt tells him to introduce Snowy', () => {
    const cfg = { kids: [{ name: 'Mia' }, { name: 'Leo' }] };
    expect(toyName(cfg)).toBe('Snowy');
    expect(buildGreeting(cfg)).toMatch(/Mia and Leo.*I'm here with Snowy, your friend!/);
    expect(buildKidsContext(cfg)).toMatch(/holding Snowy/);
  });
  it('can be renamed or switched off', () => {
    expect(buildGreeting({ kids: [], toy: 'Bunny' })).toMatch(/with Bunny, your friend/);
    expect(buildGreeting({ kids: [], toy: '' })).not.toMatch(/your friend/);
    expect(buildKidsContext({ toy: '' })).not.toMatch(/holding/);
    expect(fillNames('Hi {toy}!', [], 'Bunny')).toBe('Hi Bunny!');
  });
});

describe('name pronunciation', () => {
  const cfg = { kids: [{ name: 'Niamh', say: 'Neeve', age: '6' }, { name: 'Aoife', say: 'Eefa', age: '3' }] };
  it('tells the voice model how to say each name', () => {
    const c = buildKidsContext(cfg);
    expect(c).toContain('Neeve (spelled "Niamh", but ALWAYS say it exactly like "Neeve")');
    expect(c).toContain('Eefa (spelled "Aoife"');
  });
  it('greets with the spoken names', () => {
    const g = buildGreeting(cfg);
    expect(g).toContain('Neeve');
    expect(g).toContain('Eefa');
    expect(g).not.toMatch(/\bRei\b/);
  });
  it('leaves names without a pronunciation alone', () => {
    expect(spokenKids([{ name: 'Mia' }])[0].name).toBe('Mia');
    expect(buildKidsContext({ kids: [{ name: 'Mia' }] })).not.toContain('spelled');
  });
});
