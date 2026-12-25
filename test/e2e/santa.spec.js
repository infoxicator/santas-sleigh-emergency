import { test, expect } from '@playwright/test';

/** Each test gets its own room so tests never interfere. */
const roomUrl = (path, room) => `${path}?room=${room}`;

async function openTv(page, room, { provider = 'rehearsal', mode = 'eve' } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => process.env.DEBUG_CONSOLE && console.log('[tv]', m.text()));
  page.on('console', (m) => m.type() === 'error' && !/favicon|fonts\.g/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() => { localStorage.clear(); window.__debugQueue = true; });
  await page.goto(roomUrl('/', room));
  await page.waitForFunction(() => window.__ready && window.__linked);
  await page.fill('input[name=k1name]', 'Mia');
  await page.fill('input[name=k1age]', '5');
  await page.fill('input[name=k2name]', 'Leo');
  await page.fill('input[name=k2age]', '2');
  await page.check(`input[name=provider][value=${provider}]`);
  await page.check(`input[name=mode][value=${mode}]`); // pin the story: the default follows today's date
  return errors;
}

async function ringAndAnswer(page) {
  await page.click('#btn-ring');
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'ringing');
  await expect(page.locator('#answer-btn')).toBeVisible();
  await page.click('#answer-btn', { force: true });
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'call');
}

test('setup → ringing → answer starts a rehearsal call with the camera bubble live', async ({ page }) => {
  const errors = await openTv(page, 'e2e-call');
  await expect(page.locator('#setup')).toBeVisible();
  await expect(page.locator('[data-badge=tavus]')).toHaveText('needs key');
  await expect(page.locator('#qr')).toHaveAttribute('src', /^data:image\/svg\+xml/);
  await ringAndAnswer(page);
  await expect(page.locator('#setup')).toBeHidden();
  await expect(page.locator('#santa-face canvas')).toBeVisible();
  // fake camera is streaming into the bubble
  await expect.poll(() => page.evaluate(() => document.getElementById('kid-video').videoWidth)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('parent remote drives stars, effects and the drawing capture on the TV', async ({ page, browser }) => {
  const errors = await openTv(page, 'e2e-remote');
  await ringAndAnswer(page);

  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phone = await phoneCtx.newPage();
  await phone.goto(roomUrl('/parent', 'e2e-remote'));
  await expect(phone.locator('#conn')).toHaveText('linked');
  await expect(phone.locator('#tv')).toHaveText(/TV on/);
  await expect(phone.locator('#phase')).toHaveText('call');
  // personalised script lines
  await expect(phone.locator('button[data-line=hello]')).toContainText('Hello Mia and Leo');

  await phone.fill('#item-seen', 'red fire truck');
  await phone.tap('button[data-star="1"]');
  await expect(page.locator('.star-slot[data-n="1"]')).toHaveClass(/lit/, { timeout: 8000 });
  await expect(page.locator('#stage-inner')).toHaveClass(/rudolph-lit/);
  await expect(phone.locator('#mini-stars')).toHaveText('⭐☆☆☆☆');
  await expect(phone.locator('#log')).toContainText('red fire truck');

  await phone.tap('button[data-effect=snow_storm]');
  await phone.tap('button[data-mood=laughing]');
  await expect(page.locator('#mood-pop')).toHaveText('HO HO HO!', { timeout: 8000 });

  await phone.fill('#drawing-title', 'Rainbow Reindeer');
  await phone.tap('#capture');
  await expect(page.locator('#ornament')).toHaveClass(/landed/, { timeout: 10000 });
  await expect(page.locator('#ornament-img')).toHaveAttribute('src', /^data:image\/jpeg/);
  await expect(phone.locator('#drawing-img')).toHaveAttribute('src', /^data:image/);
  await expect(phone.locator('#drawing-caption')).toContainText('Rainbow Reindeer');

  // no horizontal scroll on the phone
  expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await phoneCtx.close();
  expect(errors).toEqual([]);
});

test('Santa tool calls (JSON-string args) run the full 3-act story to goodbye', async ({ page }) => {
  const errors = await openTv(page, 'e2e-story');
  await ringAndAnswer(page);

  const r1 = await page.evaluate(() => window.__dispatch('award_star', '{"starNumber":1,"itemSeen":"red sock"}', 'santa'));
  expect(r1).toEqual({ ok: true, result: expect.stringContaining('Next is star 2') });
  const bad = await page.evaluate(() => window.__dispatch('trigger_effect', { kind: 'lasers' }, 'santa'));
  expect(bad.ok).toBe(false);

  for (const n of [2, 3, 4, 5]) await page.evaluate((n) => window.__dispatch('award_star', { starNumber: n }, 'santa'), n);
  await expect(page.locator('.star-slot.lit')).toHaveCount(5, { timeout: 30000 });
  // star 4 without an explicit capture still snapshots the drawing
  await expect(page.locator('#ornament')).toHaveClass(/landed/);

  const launch = await page.evaluate(() => window.__dispatch('launch_sleigh', {}, 'santa'));
  expect(launch.result).toContain('Left chimney or right chimney');
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'flight', { timeout: 12000 });
  await expect(page.locator('#rooftops')).toBeVisible();

  await page.evaluate(() => window.__dispatch('drop_present', { side: 'left', color: '#22c55e' }, 'santa'));
  await expect(page.locator('.gift')).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator('.house.left')).toHaveClass(/glow/, { timeout: 6000 });

  await page.keyboard.press('e');
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'goodbye');
  await expect(page.locator('.merry')).toBeVisible();
  expect(errors).toEqual([]);
});

test('parent "Santa line" speaks and fires its paired magic', async ({ page, browser }) => {
  await openTv(page, 'e2e-lines');
  await ringAndAnswer(page);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(roomUrl('/parent', 'e2e-lines'));
  await expect(phone.locator('#conn')).toHaveText('linked');
  await phone.locator('details', { hasText: 'Star 1' }).locator('summary').click();
  await phone.click('button[data-line=s1-win]');
  await expect(page.locator('.star-slot[data-n="1"]')).toHaveClass(/lit/, { timeout: 8000 });
  await expect(page.locator('#stage-inner')).toHaveClass(/rudolph-lit/);
  // remote ring/end from the phone
  await phone.click('button[data-control=end_call]');
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'goodbye');
  await phone.click('button[data-control=reset]');
  await expect(page.locator('.star-slot.lit')).toHaveCount(0);
});

test('phone can ring the TV and the kids answer with the big green bell', async ({ page, browser }) => {
  await openTv(page, 'e2e-ring');
  await page.click('#btn-ready');
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'idle');
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(roomUrl('/parent', 'e2e-ring'));
  await phone.click('button[data-control=ring]');
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'ringing');
  await page.click('#answer-btn', { force: true });
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'call');
});

test('if Tavus fails, the call falls back to Rehearsal Santa instead of breaking', async ({ page }) => {
  await page.route('**/api/tavus/start', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Tavus POST /personas → 401: Invalid access token' }) }));
  await openTv(page, 'e2e-fallback', { provider: 'tavus' });
  await ringAndAnswer(page);
  await expect(page.locator('#toast')).toContainText('backup Santa', { timeout: 10000 });
  await expect(page.locator('#santa-window')).not.toHaveClass(/is-connecting/);
  await expect(page.locator('#santa-face canvas')).toBeVisible();
});

test('Gemini without a key also falls back gracefully', async ({ page }) => {
  await openTv(page, 'e2e-gemini', { provider: 'gemini' });
  await ringAndAnswer(page);
  await expect(page.locator('#toast')).toContainText('backup Santa', { timeout: 10000 });
});

test('Tavus path lazy-loads the Daily SDK and joins the returned room (falls back if the room is unreachable)', async ({ page }) => {
  const chunks = [];
  page.on('request', (r) => /assets\/.*daily.*\.js/i.test(r.url()) && chunks.push(r.url()));
  await page.route('**/api/tavus/start', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversationId: 'c-test', conversationUrl: 'https://invalid-room.example/test' }) })
  );
  await page.route('**/api/tavus/end', (route) => route.fulfill({ status: 200, body: '{}' }));
  await openTv(page, 'e2e-daily', { provider: 'tavus' });
  await ringAndAnswer(page);
  await expect(page.locator('#santa-window')).toHaveClass(/face-off|is-connecting/);
  await expect(page.locator('#toast')).toContainText('backup Santa', { timeout: 30000 });
  expect(chunks.length).toBeGreaterThan(0);
});

test('a star Santa claims but the camera check does not confirm stays dark; a confirmed one lights', async ({ page }) => {
  const errors = await openTv(page, 'e2e-vision');
  let verdict = { checked: true, seen: false, what: 'an empty sofa' };
  const asked = [];
  await page.route('**/api/vision/check', async (r) => {
    asked.push(r.request().postDataJSON());
    await r.fulfill({ json: verdict });
  });
  await ringAndAnswer(page);
  await expect.poll(() => page.evaluate(() => document.getElementById('kid-video').videoWidth)).toBeGreaterThan(0);

  const refused = await page.evaluate(() => window.__dispatch('award_star', { starNumber: 1, itemSeen: 'red dress' }, 'santa'));
  expect(refused.result).toMatch(/did NOT light/);
  expect(refused.result).toContain('an empty sofa');
  expect(asked[0].star).toBe(1);
  expect(asked[0].mode).toBe('eve');
  expect(asked[0].image.length).toBeGreaterThan(1000);
  await page.waitForTimeout(800);
  await expect(page.locator('.star-slot.lit')).toHaveCount(0);

  verdict = { checked: true, seen: true, what: 'a red toy car' };
  const ok = await page.evaluate(() => window.__dispatch('award_star', { starNumber: 1, itemSeen: 'red toy car' }, 'santa'));
  expect(ok.result).toMatch(/Star 1 is lit/);
  await expect(page.locator('.star-slot[data-n="1"]')).toHaveClass(/lit/, { timeout: 8000 });
  expect(errors).toEqual([]);
});

test('OpenAI GPT-Live: WebRTC call with camera video, Santa voice drives the mouth, delegated award_star lights a star', async ({ page }) => {
  // Stand-in for OpenAI: an in-page WebRTC peer answers the offer our server would forward.
  await page.addInitScript(() => {
    const realFetch = window.fetch.bind(window);
    window.__oai = { events: [] };
    window.fetch = async (url, opts) => {
      if (!String(url).includes('/api/openai/session')) return realFetch(url, opts);
      const body = JSON.parse(opts.body);
      Object.assign(window.__oai, { session: body.session, offer: body.sdp });
      const peer = new RTCPeerConnection();
      const ac = new AudioContext();
      const osc = ac.createOscillator();
      const dest = ac.createMediaStreamDestination();
      osc.connect(dest);
      osc.start();
      peer.addTrack(dest.stream.getAudioTracks()[0], dest.stream);
      peer.ontrack = (e) => e.track.kind === 'video' && (window.__oai.gotVideo = true);
      peer.ondatachannel = (e) => {
        window.__oai.ch = e.channel;
        window.__oai.label = e.channel.label;
        e.channel.onmessage = (m) => window.__oai.events.push(JSON.parse(m.data));
      };
      await peer.setRemoteDescription({ type: 'offer', sdp: body.sdp });
      await peer.setLocalDescription(await peer.createAnswer());
      await new Promise((r) => {
        if (peer.iceGatheringState === 'complete') r();
        peer.onicegatheringstatechange = () => peer.iceGatheringState === 'complete' && r();
        setTimeout(r, 2000);
      });
      return new Response(JSON.stringify({ sdp: peer.localDescription.sdp, id: 'live_test' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
  });
  const logs = [];
  page.on('console', (m) => logs.push(m.text()));
  const errors = await openTv(page, 'e2e-openai', { provider: 'openai' });
  await page.route('**/api/vision/check', (r) => r.fulfill({ json: { checked: true, seen: true, what: 'a red truck' } }));
  await ringAndAnswer(page);

  await expect.poll(() => page.evaluate(() => window.__oai.ch?.readyState), { timeout: 15000 }).toBe('open');
  const s = await page.evaluate(() => window.__oai.session);
  expect(s.model).toBe('gpt-live-1.2');
  expect(s.delegation.responses.tools.map((t) => t.name)).toContain('award_star');
  expect(s.input[0].content[0].text).toContain('Hello Mia and Leo');
  const offer = await page.evaluate(() => window.__oai.offer);
  expect(offer).toMatch(/m=video/);
  expect(offer).toMatch(/H264/i);
  expect(await page.evaluate(() => window.__oai.label)).toBe('oai-events');
  await expect.poll(() => page.evaluate(() => !!window.__oai.gotVideo)).toBe(true); // camera reaches "OpenAI"
  await expect(page.locator('#santa-window')).toHaveClass(/speaking/, { timeout: 8000 }); // voice → mouth

  await page.evaluate(() => {
    const ch = window.__oai.ch;
    ch.send(JSON.stringify({ type: 'session.output_transcript.delta', delta: 'Ho ho ho! Hello Mia and Leo!', start_ms: 0, end_ms: 900 }));
    ch.send(JSON.stringify({ type: 'session.delegation.created', delegation: { id: 'd1', target: 'responses' } }));
    ch.send(JSON.stringify({ type: 'response.event', delegation_id: 'd1', event: { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_1', name: 'award_star', arguments: '{"starNumber":1,"itemSeen":"red truck"}' } } }));
    ch.send(JSON.stringify({ type: 'response.event', delegation_id: 'd1', event: { type: 'response.completed', response: { output: [] } } }));
  });
  await expect(page.locator('.star-slot[data-n="1"]')).toHaveClass(/lit/, { timeout: 8000 });
  await expect.poll(() => page.evaluate(() => window.__oai.events.map((e) => e.type).join(','))).toContain('response.item.create');
  const evs = await page.evaluate(() => window.__oai.events);
  const out = evs.find((e) => e.type === 'response.item.create');
  expect(out.item).toMatchObject({ type: 'function_call_output', call_id: 'call_1' });
  expect(out.item.output).toMatch(/Star 1 is lit/);
  await expect.poll(() => page.evaluate(() => window.__oai.events.some((e) => e.type === 'response.create'))).toBe(true);
  await expect.poll(() => logs.some((l) => l.includes('Ho ho ho! Hello Mia and Leo!'))).toBe(true);

  expect(errors).toEqual([]);
});

test('OpenAI without a key falls back gracefully', async ({ page }) => {
  const errors = await openTv(page, 'e2e-openai-nokey', { provider: 'openai' });
  await expect(page.locator('[data-badge=openai]')).toHaveText('needs key');
  await ringAndAnswer(page);
  await expect(page.locator('#toast')).toContainText('backup Santa', { timeout: 10000 });
  await expect.poll(() => page.evaluate(() => document.getElementById('app').dataset.phase)).toBe('call');
  expect(errors.filter((e) => !/Failed to load resource|400|OPENAI_API_KEY|OpenAI/.test(e))).toEqual([]);
});

test('Christmas Day: thank-you hearts, Merry Christmas script on the phone, hearts light up', async ({ page, browser }) => {
  const errors = await openTv(page, 'e2e-day');
  // Christmas Eve by default today; switch to the thank-you call.
  await page.check('input[name=mode][value=day]');
  await expect(page.locator('#setup h1')).toHaveText(/Thank-You Call/);
  await expect(page.locator('#stars')).toHaveClass(/hearts/);
  await expect(page.locator('.star-slot[data-n="1"] b')).toHaveText('🎁');
  await ringAndAnswer(page);
  await expect(page.locator('#app')).toHaveAttribute('data-mode', 'day');

  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const phone = await phoneCtx.newPage();
  await phone.goto(roomUrl('/parent', 'e2e-day'));
  await expect(phone.locator('#conn')).toHaveText('linked');
  await expect(phone.locator('button[data-line=d-hello]')).toContainText('Merry Christmas, Mia and Leo');
  await expect(phone.locator('button[data-line=emergency]')).toHaveCount(0);
  await expect(phone.locator('button[data-star="1"]')).toHaveAttribute('title', 'Favourite present');

  await phone.tap('button[data-star="1"]');
  await expect(page.locator('.star-slot[data-n="1"]')).toHaveClass(/lit/, { timeout: 8000 });
  await expect(page.locator('.star-slot[data-n="2"]')).not.toHaveClass(/lit/);
  // Santa's tool result talks about hearts, not stars.
  const r = await page.evaluate(() => window.__dispatch('award_star', { starNumber: 2 }, 'parent'));
  expect(r.result).toMatch(/^Heart 2 is glowing/);
  await phoneCtx.close();
  expect(errors).toEqual([]);
});
