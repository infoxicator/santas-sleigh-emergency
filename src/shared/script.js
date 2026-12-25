// Rehearsal / "Puppet Santa" script. A grown-up taps a line on /parent and Santa says it on the TV,
// with the paired magic action (if any) firing at the same time. Works with zero API keys.
// {kids} = "Mia and Leo", {k1} = first child, {k2} = second child (or "little one").

export const SCRIPT = [
  {
    act: 'Act 1: Santa is calling',
    lines: [
      { id: 'hello', text: "Ho ho ho! Hello {kids}! It's Santa, calling from the North Pole!", action: ['santa_react', { mood: 'laughing' }] },
      { id: 'toy', text: "Look who's here with me! I'm here with {toy}, your friend! {toy} came all the way to the North Pole to help!", action: ['santa_react', { mood: 'love' }] },
      { id: 'see-you', text: 'Oh my, I can see you! You look so cozy and wonderful tonight!' },
      { id: 'little', text: 'And hello to you, {k2}! Can you wave to Santa?' },
      { id: 'emergency', text: 'Oh dear. I need your help. My sleigh lost its five Magic Stars!', action: ['santa_react', { mood: 'surprised' }] },
      { id: 'no-fly', text: "Without the stars, the sleigh can't fly tonight. Will you help me find them?" }
    ]
  },
  {
    act: 'Star 1: something RED',
    lines: [
      { id: 's1-ask', text: 'Star number one! Can you show me something RED? Go, go, go!' },
      { id: 's1-see', text: 'Ooh! Is that red? Hold it close to the magic window!' },
      { id: 's1-win', text: "Wonderful! That's the reddest red! Look at Rudolph's nose!", action: ['award_star', { starNumber: 1 }], also: ['trigger_effect', { kind: 'rudolph_glow' }] }
    ]
  },
  {
    act: 'Star 2: soft & cuddly',
    lines: [
      { id: 's2-ask', text: 'Star number two! Show me something soft and cuddly. A teddy? A pillow?' },
      { id: 's2-hug', text: 'Now give it a great big squeeze! Ahhh, so cozy!' },
      { id: 's2-win', text: 'That was the cuddliest hug ever! Golden magic for the sleigh!', action: ['award_star', { starNumber: 2 }], also: ['trigger_effect', { kind: 'magic_sparkles' }] }
    ]
  },
  {
    act: 'Star 3: reindeer power-up',
    lines: [
      { id: 's3-ask', text: 'Star number three! Flap your arms like a reindeer!' },
      { id: 's3-jump', text: 'Now jump with me! One! Two! Three!', action: ['trigger_effect', { kind: 'reindeer_jump' }] },
      { id: 's3-win', text: 'Ho ho ho! The reindeer are bouncing! The sleigh is floating!', action: ['award_star', { starNumber: 3 }], also: ['trigger_effect', { kind: 'snow_storm' }] }
    ]
  },
  {
    act: 'Star 4: the drawing',
    lines: [
      { id: 's4-ask', text: 'Star number four! Did you make a drawing? Hold it up to the magic window!' },
      { id: 's4-wow', text: 'Oh my goodness! That is beautiful! Hold it still... here comes my magic wand!' },
      { id: 's4-snap', text: 'Zap! Look! Your drawing is flying onto my sleigh!', action: ['capture_drawing_to_sleigh', { title: 'Magic Drawing' }] },
      { id: 's4-win', text: "It's glowing on my sleigh! I will take it with me tonight!", action: ['award_star', { starNumber: 4 }] }
    ]
  },
  {
    act: 'Star 5: Ho Ho Ho!',
    lines: [
      { id: 's5-ask', text: 'Last star! Everybody wave and shout HO HO HO with me! Ready?' },
      { id: 's5-hoho', text: 'HO! HO! HO!', action: ['santa_react', { mood: 'laughing' }] },
      { id: 's5-win', text: 'You did it! All five Magic Stars are shining!', action: ['award_star', { starNumber: 5 }], also: ['trigger_effect', { kind: 'jingle_bells' }] }
    ]
  },
  {
    act: 'Act 3: takeoff & presents',
    lines: [
      { id: 'count', text: "Let's fly! Count with me! Three... two... one... BLAST OFF!", action: ['launch_sleigh', {}] },
      { id: 'wee', text: 'Wheee! Look at all the snowy rooftops!' },
      { id: 'point', text: 'Left chimney or right chimney? Point!' },
      { id: 'left', text: 'Down the left chimney it goes!', action: ['drop_present', { side: 'left' }] },
      { id: 'right', text: 'Down the right chimney! Whoosh!', action: ['drop_present', { side: 'right' }] },
      { id: 'center', text: 'And one in the middle! Ho ho ho!', action: ['drop_present', { side: 'center' }] },
      { id: 'sleep', text: "Now you must go to sleep, so I can visit you tonight. I'll be so quiet!" },
      { id: 'bye', text: 'Thank you for saving Christmas, {kids}! Merry Christmas! Goodbye!', action: ['santa_react', { mood: 'love' }] }
    ]
  },
  {
    act: 'Rescue lines',
    lines: [
      { id: 'closer', text: 'Hold it a little closer to the magic window!' },
      { id: 'great', text: 'Ho ho ho! You are doing great!', action: ['santa_react', { mood: 'proud' }] },
      { id: 'shy', text: "It's okay to be shy. Santa is a little shy sometimes too!" },
      { id: 'wait', text: "Take your time. Santa will wait right here." },
      { id: 'elves', text: 'Oh! My elves are waving at you! Can you wave back?' },
      { id: 'laugh', text: 'Ho ho ho ho ho!', action: ['santa_react', { mood: 'laughing' }] }
    ]
  }
];

/** Christmas Day "thank-you call" (ids start with d- so they never clash with the Eve script). */
export const DAY_SCRIPT = [
  {
    act: 'Act 1: Merry Christmas!',
    lines: [
      { id: 'd-hello', text: "Ho ho ho! Merry Christmas, {kids}! It's Santa, calling from the North Pole!", action: ['santa_react', { mood: 'laughing' }] },
      { id: 'd-toy', text: "And look, I'm here with {toy}, your friend! {toy} stayed with me after the big night!", action: ['santa_react', { mood: 'love' }] },
      { id: 'd-thanks', text: 'Thank you SO much for helping me light the Magic Stars last night. My sleigh flew all around the world!', action: ['trigger_effect', { kind: 'magic_sparkles' }] },
      { id: 'd-morning', text: 'Did you find your presents this morning? Tell Santa all about it!' },
      { id: 'd-little', text: 'And {k2}, what did you get? Can you show me?' },
      { id: 'd-tired', text: "The reindeer are a teeny bit sleepy today. They've been munching carrots all morning!" },
      { id: 'd-lap', text: 'But they want to do a happy victory lap! They need five thank-you hearts. Will you help?' }
    ]
  },
  {
    act: 'Heart 1: favourite present',
    lines: [
      { id: 'd1-ask', text: 'Heart number one! Show me your favourite present! Hold it up to the magic window!' },
      { id: 'd1-wow', text: 'Oh, how wonderful! What do you like best about it?' },
      { id: 'd1-win', text: 'What a splendid present! The first heart is glowing!', action: ['award_star', { starNumber: 1 }], also: ['trigger_effect', { kind: 'magic_sparkles' }] }
    ]
  },
  {
    act: 'Heart 2: a Christmas cuddle',
    lines: [
      { id: 'd2-ask', text: 'Heart number two! Find a teddy, or something soft, and give it a big Christmas cuddle!' },
      { id: 'd2-win', text: 'Ahhh, the cosiest cuddle ever! Look at Rudolph glow!', action: ['award_star', { starNumber: 2 }], also: ['trigger_effect', { kind: 'rudolph_glow' }] }
    ]
  },
  {
    act: 'Heart 3: happy reindeer dance',
    lines: [
      { id: 'd3-ask', text: 'Heart number three! Do a happy reindeer dance with me!' },
      { id: 'd3-jump', text: 'Now jump! One! Two! Three!', action: ['trigger_effect', { kind: 'reindeer_jump' }] },
      { id: 'd3-win', text: 'Ho ho ho! The reindeer are dancing too!', action: ['award_star', { starNumber: 3 }], also: ['trigger_effect', { kind: 'snow_storm' }] }
    ]
  },
  {
    act: 'Heart 4: a thank-you picture',
    lines: [
      { id: 'd4-ask', text: 'Heart number four! Did you draw a picture for the reindeer? Hold it up!' },
      { id: 'd4-snap', text: 'Zap! Your picture is flying onto my sleigh!', action: ['capture_drawing_to_sleigh', { title: 'Thank-You Picture' }] },
      { id: 'd4-win', text: 'The reindeer love it! Heart four is glowing!', action: ['award_star', { starNumber: 4 }] }
    ]
  },
  {
    act: 'Heart 5: Merry Christmas wave',
    lines: [
      { id: 'd5-ask', text: 'Last heart! Everybody wave and shout MERRY CHRISTMAS! Ready?' },
      { id: 'd5-win', text: 'MERRY CHRISTMAS! All five thank-you hearts are glowing!', action: ['award_star', { starNumber: 5 }], also: ['trigger_effect', { kind: 'jingle_bells' }] }
    ]
  },
  {
    act: 'Act 3: victory lap',
    lines: [
      { id: 'd-count', text: 'Count with me! Three... two... one... VICTORY LAP!', action: ['launch_sleigh', {}] },
      { id: 'd-wee', text: 'Wheee! The reindeer are so happy!' },
      { id: 'd-point', text: 'Left chimney or right chimney? Point! Let\'s send some Christmas magic!' },
      { id: 'd-left', text: 'Christmas magic down the left chimney!', action: ['drop_present', { side: 'left' }] },
      { id: 'd-right', text: 'And down the right chimney! Whoosh!', action: ['drop_present', { side: 'right' }] },
      { id: 'd-play', text: 'Now go and have a lovely time playing with your new things!' },
      { id: 'd-bye', text: 'Thank you for helping me save Christmas, {kids}! See you next year! Merry Christmas!', action: ['santa_react', { mood: 'love' }] }
    ]
  },
  {
    act: 'Rescue lines',
    lines: [
      { id: 'closer', text: 'Hold it a little closer to the magic window!' },
      { id: 'great', text: 'Ho ho ho! You are doing great!', action: ['santa_react', { mood: 'proud' }] },
      { id: 'shy', text: "It's okay to be shy. Santa is a little shy sometimes too!" },
      { id: 'wait', text: "Take your time. Santa will wait right here." },
      { id: 'elves', text: 'Oh! My elves are waving at you! Can you wave back?' },
      { id: 'laugh', text: 'Ho ho ho ho ho!', action: ['santa_react', { mood: 'laughing' }] }
    ]
  }
];

export const scriptFor = (mode) => (mode === 'day' ? DAY_SCRIPT : SCRIPT);

export function fillNames(text, kids = [], toy = 'Snowy') {
  const names = kids.map((k) => k && k.name).filter(Boolean);
  const all = names.length === 0 ? 'friends' : names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return text
    .replaceAll('{kids}', all)
    .replaceAll('{k1}', names[0] || 'friend')
    .replaceAll('{k2}', names[1] || 'little one')
    .replaceAll('{toy}', toy || 'my little friend');
}

export function findLine(id) {
  for (const sec of [...SCRIPT, ...DAY_SCRIPT]) for (const l of sec.lines) if (l.id === id) return l;
  return null;
}
