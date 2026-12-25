// Shared between the server, the TV screen, the /parent remote and the Santa adapters.
// The 6 "magic" actions Santa (or the parent) can trigger, plus a tiny game-state reducer.

export const MOODS = ['happy', 'laughing', 'surprised', 'proud', 'thinking', 'love'];
export const EFFECTS = ['snow_storm', 'jingle_bells', 'magic_sparkles', 'rudolph_glow', 'reindeer_jump'];
export const SIDES = ['left', 'right', 'center'];
export const PHASES = ['setup', 'idle', 'ringing', 'connecting', 'call', 'flight', 'goodbye'];

/** 'eve' = Christmas Eve sleigh rescue; 'day' = Christmas Day thank-you call. */
export const MODES = ['eve', 'day'];
export const normalizeMode = (m) => (m === 'day' ? 'day' : 'eve');
/** Christmas Day is the default on Dec 25-26, otherwise Christmas Eve. */
export function modeForDate(d = new Date()) {
  return d.getMonth() === 11 && (d.getDate() === 25 || d.getDate() === 26) ? 'day' : 'eve';
}

export const STAR_COLORS = ['#ff3b3b', '#ffb347', '#7dd3fc', '#c084fc', '#fde047'];

/** Christmas Eve: earn the stars so the sleigh can fly tonight. */
export const STAR_GOALS = [
  { n: 1, title: 'Something RED', hint: 'Show Santa something red, like a toy, a book or a sock.' },
  { n: 2, title: 'Something soft & cuddly', hint: 'Both kids grab a teddy or a pillow and give it a big squeeze.' },
  { n: 3, title: 'Reindeer power-up', hint: 'Flap your arms like a reindeer and jump 3 times!' },
  { n: 4, title: 'A drawing for the sleigh', hint: 'Hold a paper drawing up to the camera.' },
  { n: 5, title: 'Big Ho Ho Ho wave', hint: 'Everybody waves and shouts HO HO HO!' }
];

/** Christmas Day: "thank-you hearts" for the reindeer's victory lap after the big night (still award_star in the tools). */
export const DAY_GOALS = [
  { n: 1, title: 'Favourite present', hint: 'Show Santa your favourite present from this morning.' },
  { n: 2, title: 'A Christmas cuddle', hint: 'Give a teddy, or something soft, a big Christmas cuddle.' },
  { n: 3, title: 'Happy reindeer dance', hint: 'Do a happy reindeer dance and jump 3 times!' },
  { n: 4, title: 'A thank-you picture', hint: 'Hold up a drawing or card for the reindeer.' },
  { n: 5, title: 'Merry Christmas wave', hint: 'Everybody waves and shouts MERRY CHRISTMAS!' }
];

export const goalsFor = (mode) => (normalizeMode(mode) === 'day' ? DAY_GOALS : STAR_GOALS);

/** JSON-schema tool definitions (OpenAI / Gemini / Tavus compatible "parameters"). */
export const TOOL_DEFS = [
  {
    name: 'santa_react',
    description: "Show Santa's mood with a little burst of magic on the screen.",
    parameters: {
      type: 'object',
      properties: { mood: { type: 'string', enum: MOODS, description: 'How Santa feels right now.' } },
      required: ['mood']
    }
  },
  {
    name: 'trigger_effect',
    description: 'Play a magical effect on the kids\' screen.',
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: EFFECTS, description: 'Which effect to play.' } },
      required: ['kind']
    }
  },
  {
    name: 'award_star',
    description:
      'Award one of the 5 Magic Stars once the kids complete that star\'s challenge (the 5 challenges are listed in your instructions).',
    parameters: {
      type: 'object',
      properties: {
        starNumber: { type: 'integer', minimum: 1, maximum: 5, description: 'Which star (1-5).' },
        itemSeen: { type: 'string', description: 'What the child showed, e.g. "red fire truck".' },
        accentColor: { type: 'string', description: 'A CSS color for the star sparkles, e.g. "#ff3b3b" or "red".' }
      },
      required: ['starNumber']
    }
  },
  {
    name: 'capture_drawing_to_sleigh',
    description:
      'Snapshot the drawing the child is holding up to the camera and fly it onto Santa\'s sleigh as a glowing ornament. Call it WHILE the drawing is still in front of the camera.',
    parameters: {
      type: 'object',
      properties: { title: { type: 'string', description: 'A short sweet name for the drawing, e.g. "Rainbow Reindeer".' } },
      required: []
    }
  },
  {
    name: 'launch_sleigh',
    description: 'Start the 3-2-1 countdown and fly the sleigh over the snowy rooftops. Use it only after all 5 stars.',
    parameters: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'drop_present',
    description: 'Drop a glowing present (a parcel of Christmas magic) down a chimney during the sleigh flight.',
    parameters: {
      type: 'object',
      properties: {
        side: { type: 'string', enum: SIDES, description: 'Which chimney the child pointed to.' },
        color: { type: 'string', description: 'Wrapping-paper color, e.g. "#22c55e".' }
      },
      required: ['side']
    }
  }
];

export const ACTION_NAMES = TOOL_DEFS.map((t) => t.name);

const COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;

function cleanText(v, max = 60) {
  if (v == null) return undefined;
  const s = String(v).replace(/[<>]/g, '').trim().slice(0, max);
  return s || undefined;
}

function cleanColor(v, fallback) {
  const s = v == null ? '' : String(v).trim();
  return COLOR_RE.test(s) ? s : fallback;
}

/**
 * Validate + normalize an action. Accepts args as object or JSON string (Tavus sends strings).
 * Returns { ok: true, action: { name, args } } or { ok: false, error }.
 */
export function normalizeAction(name, rawArgs) {
  let args = rawArgs;
  if (typeof args === 'string') {
    try {
      args = args.trim() ? JSON.parse(args) : {};
    } catch {
      return { ok: false, error: 'arguments are not valid JSON' };
    }
  }
  if (args == null || typeof args !== 'object') args = {};

  switch (name) {
    case 'santa_react': {
      const mood = MOODS.includes(args.mood) ? args.mood : 'happy';
      return { ok: true, action: { name, args: { mood } } };
    }
    case 'trigger_effect': {
      if (!EFFECTS.includes(args.kind)) return { ok: false, error: `unknown effect "${args.kind}"` };
      return { ok: true, action: { name, args: { kind: args.kind } } };
    }
    case 'award_star': {
      const n = Number.parseInt(args.starNumber ?? args.star ?? args.number, 10);
      if (!(n >= 1 && n <= 5)) return { ok: false, error: 'starNumber must be 1..5' };
      return {
        ok: true,
        action: {
          name,
          args: {
            starNumber: n,
            itemSeen: cleanText(args.itemSeen) ?? `Star ${n}`,
            accentColor: cleanColor(args.accentColor, STAR_COLORS[n - 1])
          }
        }
      };
    }
    case 'capture_drawing_to_sleigh':
      return { ok: true, action: { name, args: { title: cleanText(args.title, 40) ?? 'Magic Drawing' } } };
    case 'launch_sleigh':
      return { ok: true, action: { name, args: {} } };
    case 'drop_present': {
      const side = SIDES.includes(args.side) ? args.side : 'center';
      const palette = ['#ef4444', '#22c55e', '#3b82f6', '#eab308', '#ec4899'];
      return {
        ok: true,
        action: { name, args: { side, color: cleanColor(args.color, palette[Math.floor(Math.random() * palette.length)]) } }
      };
    }
    default:
      return { ok: false, error: `unknown action "${name}"` };
  }
}

export function initialState() {
  return {
    phase: 'setup',
    stars: [null, null, null, null, null],
    drawing: null,
    presents: [],
    mood: 'happy',
    launched: false,
    mode: 'eve',
    kids: [],
    provider: 'rehearsal'
  };
}

export function starsEarned(state) {
  return state.stars.filter(Boolean).length;
}

/** Pure reducer for magic actions. Returns a new state. */
export function applyAction(state, action) {
  const s = structuredClone(state);
  const { name, args } = action;
  switch (name) {
    case 'santa_react':
      s.mood = args.mood;
      break;
    case 'award_star':
      s.stars[args.starNumber - 1] = { itemSeen: args.itemSeen, accentColor: args.accentColor };
      break;
    case 'capture_drawing_to_sleigh':
      s.drawing = { title: args.title };
      break;
    case 'launch_sleigh':
      s.launched = true;
      s.phase = 'flight';
      break;
    case 'drop_present':
      s.presents = [...s.presents, { side: args.side, color: args.color }].slice(-20);
      break;
    default:
      break;
  }
  return s;
}

/** What to tell the AI Santa after a tool ran, so it keeps the story moving. */
export function toolResultText(action, state) {
  const earned = starsEarned(state);
  const day = normalizeMode(state.mode) === 'day';
  switch (action.name) {
    case 'award_star': {
      const next = state.stars.findIndex((x) => !x);
      if (next === -1)
        return day
          ? `Heart ${action.args.starNumber} is glowing! ALL 5 thank-you hearts are glowing. Do the big 3-2-1 countdown with the kids for the reindeer's victory lap, then call launch_sleigh.`
          : `Star ${action.args.starNumber} is lit! ALL 5 Magic Stars are lit. Do the big 3-2-1 countdown with the kids, then call launch_sleigh.`;
      const what = day ? 'Heart' : 'Star';
      return `${what} ${action.args.starNumber} is ${day ? 'glowing' : 'lit'} (${earned}/5). Next is ${what.toLowerCase()} ${next + 1}: ${goalsFor(state.mode)[next].hint} Ask for it, then stop and WAIT until you actually see them do it before awarding.`;
    }
    case 'capture_drawing_to_sleigh':
      return `The drawing "${action.args.title}" is now glowing on the sleigh. Award star 4 if you have not already.`;
    case 'launch_sleigh':
      return day
        ? 'The reindeer are doing their happy victory lap over the snowy rooftops! Ask: "Left chimney or right chimney? Point!" and then call drop_present to send down some Christmas magic.'
        : 'The sleigh is flying over snowy rooftops! Ask: "Left chimney or right chimney? Point!" and then call drop_present.';
    case 'drop_present':
      return day
        ? `Some Christmas magic went down the ${action.args.side} chimney. Drop one or two more, then say goodbye warmly: have a wonderful Christmas Day, see you next year.`
        : `A present went down the ${action.args.side} chimney. Drop one or two more, then say goodbye warmly: you will visit after they fall asleep.`;
    default:
      return 'Done! The magic worked.';
  }
}

/** Non-magic control messages (from the parent remote or the TV). */
export const CONTROL_TYPES = ['ring', 'answer', 'end_call', 'reset', 'say', 'nudge', 'set_phase', 'capture_now'];
