// Rehearsal / Puppet Santa: zero API keys. Lines come from the /parent remote (or the greeting),
// spoken with the browser's built-in speech voice; the storybook Santa's mouth follows along.
const PREFERRED = [/daniel/i, /google uk english male/i, /arthur/i, /fred/i, /ralph/i, /microsoft (guy|george|ryan|david)/i, /aaron/i, /male/i, /alex/i];

function pickVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const en = voices.filter((v) => /^en/i.test(v.lang));
  for (const re of PREFERRED) {
    const v = en.find((x) => re.test(x.name));
    if (v) return v;
  }
  return en[0] || voices[0] || null;
}

export function createRehearsalProvider(ctx) {
  let mouthTimer = null;
  let speaking = false;
  const synth = window.speechSynthesis;
  synth?.getVoices();
  if (synth) synth.onvoiceschanged = () => {};

  const startMouth = () => {
    clearInterval(mouthTimer);
    mouthTimer = setInterval(() => ctx.face.setMouth(speaking ? 0.25 + Math.random() * 0.75 : 0), 90);
  };
  const stopMouth = () => {
    clearInterval(mouthTimer);
    ctx.face.setMouth(0);
  };

  function say(text) {
    return new Promise((resolve) => {
      if (!synth) {
        ctx.toast('No speech voice in this browser: Santa will mime!');
        speaking = true;
        startMouth();
        setTimeout(() => {
          speaking = false;
          stopMouth();
          resolve();
        }, Math.min(6000, 500 + text.length * 60));
        return;
      }
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice();
      if (v) u.voice = v;
      u.pitch = 0.55;
      u.rate = 0.86;
      u.volume = 1;
      u.onstart = () => {
        speaking = true;
        ctx.onSpeaking(true);
        startMouth();
      };
      u.onboundary = () => ctx.face.setMouth(1);
      const done = () => {
        speaking = false;
        ctx.onSpeaking(false);
        stopMouth();
        resolve();
      };
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
      // Safety: some voices never fire onend.
      setTimeout(() => speaking && done(), 2000 + text.length * 110);
    });
  }

  return {
    kind: 'rehearsal',
    usesFace: true,
    async prepare() {},
    async start() {
      ctx.setConnecting(false);
      ctx.log('Rehearsal Santa ready. Drive his lines from /parent.');
      if (ctx.cfg.autoGreet !== false) await say(ctx.greeting);
    },
    say,
    nudge(text) {
      ctx.toast(`Director note: ${text}`);
    },
    notifyAction() {},
    stop() {
      synth?.cancel();
      stopMouth();
    }
  };
}
