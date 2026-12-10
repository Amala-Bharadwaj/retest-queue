// Records the takes from the built pages in docs/, timed to her voice lines.
// Usage: DUR=<durations.json> NODE_PATH=<dir with playwright> node video/record.cjs <out dir> [take prefixes]
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'docs');
const BASE = '/';
const OUT = path.resolve(process.argv[2]);
const WPM = 150;
const LEAD = 0.7;
const TAIL = 0.6;
const SLOW = 4;
const DUR = process.env.DUR ? JSON.parse(fs.readFileSync(process.env.DUR, 'utf8')) : {};
const DECK = { width: 1536, scale: 1.25 };
const TOOL = { width: 1440, scale: 4 / 3 };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff' };

function serve() {
  return new Promise(ok => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p.startsWith(BASE)) p = '/' + p.slice(BASE.length);
      if (p.endsWith('/')) p += 'index.html';
      fs.readFile(path.join(ROOT, p), (err, body) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        res.end(body);
      });
    }).listen(0, () => ok(server));
  });
}


const sleep = ms => new Promise(r => setTimeout(r, ms * SLOW));
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function curve(a, b, c) {
  return t => {
    const u = ease(t), v = 1 - u;
    return [v * v * a[0] + 2 * v * u * c[0] + u * u * b[0], v * v * a[1] + 2 * v * u * c[1] + u * u * b[1]];
  };
}

function overlay([scale, slow]) {
  const now = performance.now.bind(performance), d0 = Date.now(), date = Date.now;
  performance.now = () => now() / slow;
  Date.now = () => d0 + (date() - d0) / slow;
  const timeout = setTimeout.bind(window), interval = setInterval.bind(window);
  window.setTimeout = (cb, ms, ...a) => timeout(cb, (ms || 0) * slow, ...a);
  window.setInterval = (cb, ms, ...a) => interval(cb, (ms || 0) * slow, ...a);
  const make = () => {
    if (document.getElementById('__cursor')) return;
    const el = document.createElement('div');
    el.id = '__cursor';
    el.style.cssText = `position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform;`;
    el.innerHTML = `<div style="zoom:${1 / scale};position:relative">`
      + '<i style="position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;border:3px solid rgba(255,255,255,.95);box-shadow:0 0 18px rgba(42,29,20,.45);opacity:0;transform:scale(.3)"></i>'
      + '<svg width="34" height="40" viewBox="0 0 30 36" style="position:absolute;left:-3px;top:-2px;filter:drop-shadow(0 3px 6px rgba(0,0,0,.45));transition:transform .12s"><path d="M3 2 L3 28 L10 21.5 L14.5 32 L19 30 L14.6 19.8 L24 19.8 Z" fill="#fff" stroke="#2a1d14" stroke-width="2" stroke-linejoin="round"/></svg></div>';
    document.documentElement.appendChild(el);
    const ring = el.firstChild.firstChild, arrow = el.firstChild.lastChild;
    const set = p => { el.style.transform = `translate(${p[0]}px,${p[1]}px)`; };
    set([720, 400]);
    window.__cur = {
      set,
      glide(a, b, c, ms) {
        const f = t => {
          const u = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, v = 1 - u;
          return [v * v * a[0] + 2 * v * u * c[0] + u * u * b[0], v * v * a[1] + 2 * v * u * c[1] + u * u * b[1]];
        };
        return new Promise(done => {
          const t0 = performance.now();
          const step = () => {
            const t = Math.min(1, (performance.now() - t0) / ms);
            set(f(t));
            if (t < 1) requestAnimationFrame(step); else done();
          };
          requestAnimationFrame(step);
        });
      },
      press(down) {
        arrow.style.transform = down ? 'scale(.86)' : '';
        if (!down) return;
        ring.animate([{ opacity: 0.9, transform: 'scale(.3)' }, { opacity: 0, transform: 'scale(1.25)' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
      },
    };
    window.__scroll = (y, speed) => new Promise(done => {
      const from = scrollY, to = Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight));
      const d = Math.abs(to - from), ms = Math.max(650, Math.min(2600, (d / speed) * 1000));
      const t0 = performance.now();
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / ms), u = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        scrollTo({ top: from + (to - from) * u, behavior: 'instant' });
        if (t < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', make); else make();
}

class Take {
  constructor(page, cdp, dir, cursor, scale) {
    Object.assign(this, { page, cdp, dir, cursor, scale, frames: [], lines: [], zooms: [], bend: 0.12 });
  }

  now() { return Date.now() / 1000 / SLOW; }

  async start() {
    fs.mkdirSync(this.dir, { recursive: true });
    await this.page.evaluate(p => window.__cur.set(p), this.cursor);
    await this.page.mouse.move(...this.cursor);
    const size = this.page.viewportSize();
    this.capturing = (async () => {
      for (let n = 0; !this.done; n++) {
        const a = this.now();
        const y = await this.page.evaluate(() => scrollY).catch(() => 0);
        const clip = { x: 0, y, ...size, scale: this.scale };
        const shot = await this.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, clip }).catch(() => null);
        if (!shot) { n--; continue; }
        const { data } = shot;
        const file = `${String(n).padStart(5, '0')}.jpg`;
        fs.writeFile(path.join(this.dir, file), Buffer.from(data, 'base64'), () => {});
        this.frames.push([file, (a + this.now()) / 2]);
      }
    })();
    await sleep(200);
    this.t0 = this.now();
    await sleep(LEAD * 1000);
  }

  async stop() {
    const settled = Math.max(0, ...this.zooms.map(z => z.t + z.in + z.hold + z.out + 0.9));
    await sleep(Math.max(TAIL, settled - this.now()) * 1000);
    this.t1 = this.now();
    await sleep(150);
    this.done = true;
    await this.capturing;
    const rel = t => +(t - this.t0).toFixed(3);
    fs.writeFileSync(path.join(this.dir, 'take.json'), JSON.stringify({
      duration: rel(this.t1),
      frames: this.frames.map(([f, t]) => [f, rel(t)]),
      lines: this.lines.map(l => ({ ...l, t: rel(l.t) })),
      zooms: this.zooms.map(z => ({ ...z, t: rel(z.t) })),
    }));
    return this.cursor;
  }

  async say(id, text, action) {
    const t = this.now();
    const dur = DUR[id];
    this.lines.push({ id, text, t, ...(dur && { dur }) });
    await action?.();
    const left = (dur ?? (text.split(/\s+/).length / WPM) * 60) + 0.35 - (this.now() - t);
    if (left > 0) await sleep(left * 1000);
    else console.warn(`${id}: action ran ${(-left).toFixed(1)} s past the line`);
  }

  async glide(x, y, ms, bend = this.bend) {
    const a = this.cursor, b = [x, y];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (dist < 1) return;
    ms ??= Math.max(450, Math.min(1300, 380 + dist * 0.7));
    if (bend === this.bend) this.bend = -this.bend;
    const c = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * bend, (a[1] + b[1]) / 2 + (b[0] - a[0]) * bend];
    const f = curve(a, b, c);
    const done = this.page.evaluate(([a, b, c, ms]) => window.__cur.glide(a, b, c, ms), [a, b, c, ms]);
    const t0 = this.now() * 1000;
    while (this.now() * 1000 - t0 < ms) {
      await this.page.mouse.move(...f((this.now() * 1000 - t0) / ms));
      await sleep(12);
    }
    await done;
    await this.page.mouse.move(...b);
    this.cursor = b;
  }

  async click(x, y) {
    if (x != null) { await this.glide(x, y); await sleep(250); }
    await this.page.evaluate(() => window.__cur.press(true));
    await this.page.mouse.down();
    await sleep(110);
    await this.page.mouse.up();
    await this.page.evaluate(() => window.__cur.press(false));
  }

  async clickOn(selector, fx = 0.5, fy = 0.5) {
    const b = await box(this.page, selector);
    await this.click(b.x + b.width * fx, b.y + b.height * fy);
  }

  async drag(x, y, ms) {
    await this.page.evaluate(() => window.__cur.press(true));
    await this.page.mouse.down();
    await sleep(180);
    await this.glide(x, y, ms, 0);
    await sleep(150);
    await this.page.mouse.up();
    await this.page.evaluate(() => window.__cur.press(false));
  }

  async scroll(y, speed = 700) {
    await this.page.evaluate(([y, s]) => window.__scroll(y, s), [y, speed]);
    await sleep(250);
  }

  zoom(b, scale, ms = { in: 1.4, hold: 3, out: 1.2 }) {
    const k = this.scale;
    this.zooms.push({ t: this.now(), cx: (b.x + b.width / 2) * k, cy: (b.y + b.height / 2) * k, scale, ...ms });
  }
}


const L = {
  R1: "When a bug is closed, nobody knows if it will stay closed. Re-test Queue answers that with a graph. Every closed issue is connected to the people who worked on it and to the earlier issues that came back. All of that lives in one Relate file inside the repo.",
  T1: "Testers can't re-check every issue closed this week. Re-test Queue gives them a short list of the ones most likely to come back. It runs inside Jira, works with a keyboard and screen reader, and you set how many issues you have time for.",
  L8: "This is one real week from Apache DeltaSpike. 15 issues were closed.",
  L9: "The list ranks them by how likely each one is to be reopened within 30 days.",
  L10: "Pick an issue, and the view follows its connections.",
  L11: "This one was assigned to someone whose earlier closes came back twice before.",
  L12: "The panel says why it's on the list, in plain words.",
  L13: "And this shows the Cypher behind it. The whole web is read from Relate, running right here in the browser, and it matches the app's own graph exactly.",
  L14: "When you've re-tested an issue, tick it off, and it turns green.",
  L15: "If you only have time for five, slide it down, and the list and web shrink together.",
  L16: "In this demo, you can see what really happened next. Number four was reopened five days after it was closed, and the same day this list was made.",
  L17: "I tested it on 142 public projects it never trained on. A list of 10 caught 60% of reopens against 52% for a random pick, and it beat random on 81 of the 142 projects.",
  L18: "The same Cypher queries match my Python pipeline exactly, on all 1,492 DeltaSpike closes.",
  L19: "I also tested whether the links between issues helped the model. They didn't, so I left them out of the score and kept them as context on the screen.",
  L20: "Re-test Queue. Re-test the right issues first.",
};

const box = (page, target) => (typeof target === 'string' ? page.locator(target) : target).first().boundingBox();

const nodeAt = (page, label) => page.evaluate(label => {
  const t = [...document.querySelectorAll('svg[role=img] text')].find(e => e.textContent.trim() === label);
  const r = t.parentNode.getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, label);

const panelScroll = (page, to, ms) => page.evaluate(([to, ms]) => new Promise(done => {
  const el = [...document.querySelectorAll('button')].find(b => /Mark as re-tested|Re-tested/.test(b.textContent)).closest('.overflow-y-auto');
  const from = el.scrollTop, end = to === 'bottom' ? el.scrollHeight - el.clientHeight : to;
  const t0 = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - t0) / ms), u = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    el.scrollTop = from + (end - from) * u;
    if (t < 1) requestAnimationFrame(step); else done();
  };
  requestAnimationFrame(step);
}), [to, ms]);

async function nextSlide(t) {
  await t.clickOn('button[aria-label="Next slide"]');
  await sleep(500);
}

const opening = (name, id) => ({
  name,
  url: 'deck.html#1',
  async run(t) {
    await t.say(id, L[id], async () => {
      await sleep(4000);
      await t.glide(1180, 420, 2400);
      await sleep(2500);
      await t.glide(1250, 560, 2200);
    });
  },
});

const TAKES = [
  opening('0-open-relate', 'R1'),
  opening('0-open-taskforge', 'T1'),
  {
    name: '2-tool',
    url: 'index.html',
    async run(t) {
      await t.say('L8', L.L8, async () => {
        await t.glide(820, 330, 1800);
      });
      await t.say('L9', L.L9, async () => {
        for (const n of [0, 1, 2]) {
          const b = await box(t.page, `ol li >> nth=${n}`);
          await t.glide(b.x + b.width * 0.55, b.y + b.height * 0.5, 1000);
          await sleep(1100);
        }
      });
      await t.say('L10', L.L10, async () => {
        await t.clickOn('ol li >> nth=0 >> button[data-key]', 0.5, 0.4);
        await sleep(600);
      });
      await t.say('L11', L.L11, async () => {
        await sleep(300);
        const [x, y] = await nodeAt(t.page, 'Person A');
        await t.glide(x + 6, y - 40, 1100);
      });
      await t.say('L12', L.L12, async () => {
        const r = await box(t.page, t.page.getByText('Why it is on the list'));
        await t.glide(r.x + 60, r.y + 40, 1100);
      });
      await t.say('L13', L.L13, async () => {
        const b = await box(t.page, t.page.getByRole('button', { name: /Read from Relate/ }));
        await t.click(b.x + b.width * 0.4, b.y + b.height / 2);
        await sleep(500);
        await panelScroll(t.page, 'bottom', 1800);
        const card = await box(t.page, t.page.getByText(/Read from Relate/).locator('xpath=../../..'));
        t.zoom({ x: card.x, y: Math.max(card.y, 150), width: card.width, height: 560 }, 1.6, { in: 1.2, hold: 3.6, out: 1.1 });
        await sleep(1500);
        await t.glide(card.x + card.width * 0.5, 420, 1300);
        await sleep(1200);
        await t.glide(card.x + card.width * 0.6, 600, 1300);
      });
      await t.say('L14', L.L14, async () => {
        const btn = t.page.getByRole('button', { name: /Read from Relate/ });
        const b = await box(t.page, btn);
        await t.click(b.x + b.width * 0.4, b.y + b.height / 2);
        await sleep(400);
        await panelScroll(t.page, 'bottom', 900);
        await t.clickOn(t.page.getByRole('button', { name: 'Mark as re-tested' }));
        await sleep(500);
      });
      await t.say('L15', L.L15, async () => {
        const s = await box(t.page, '[role=slider]');
        const y = s.y + s.height / 2;
        const at = v => s.x + s.width * ((v - 1) / 19);
        await t.glide(at(10), y, 1100);
        await sleep(250);
        await t.drag(at(5), y, 1700);
        const v = await t.page.locator('[role=slider]').getAttribute('aria-valuenow');
        if (Number(v) !== 5) console.warn(`slider landed on ${v}`);
      });
      await t.say('L16', L.L16, async () => {
        await t.clickOn(t.page.locator('label', { hasText: 'Show what happened next' }), 0.12, 0.5);
        await sleep(1400);
        await t.clickOn('ol li >> nth=3 >> button[data-key]', 0.5, 0.4);
        await sleep(900);
        const r = await box(t.page, t.page.getByText(/What happened next:/));
        await panelScroll(t.page, 'bottom', 900);
        const r2 = await box(t.page, t.page.getByText(/What happened next:/));
        await t.glide(r2.x + r2.width * 0.5, r2.y + r2.height * 0.6, 1100);
      });
    },
  },
  {
    name: '3-deck',
    url: 'deck.html#2',
    async run(t) {
      await t.say('L17', L.L17, async () => {
        await sleep(1500);
        const b = await box(t.page, t.page.getByText('Re-test Queue', { exact: true }));
        await t.glide(b.x + 300, b.y + 50, 1300);
        await sleep(4200);
        const n = await box(t.page, t.page.getByText('of 142 projects beat a random pick'));
        await t.glide(n.x + 160, n.y - 20, 1300);
        await sleep(400);
        const next = await box(t.page, 'button[aria-label="Next slide"]');
        await t.glide(next.x + next.width / 2, next.y + next.height / 2, 1800);
      });
      await t.say('L18', L.L18, async () => {
        await nextSlide(t);
        await sleep(1700);
        const b = await box(t.page, t.page.getByText(/0 mismatches/));
        await t.glide(b.x + b.width * 0.5, b.y + 30, 1300);
      });
      await t.say('L19', L.L19, async () => {
        await nextSlide(t);
        await sleep(2600);
        const b = await box(t.page, t.page.getByText('With link features'));
        await t.glide(b.x + 200, b.y + 40, 1300);
        await sleep(1200);
        const c = await box(t.page, t.page.getByText(/So they stay out/));
        await t.glide(c.x + c.width * 0.5, c.y + c.height + 20, 1300);
      });
      await t.say('L20', L.L20, () => nextSlide(t));
      await sleep(2500);
    },
  },
];

(async () => {
  const only = process.argv[3]?.split(',');
  const server = await serve();
  const base = `http://localhost:${server.address().port}${BASE}`;
  const browser = await chromium.launch({ channel: 'msedge' });
  let cursor = [1150, 600];
  for (const spec of TAKES) {
    const done = path.join(OUT, spec.name, 'take.json');
    if (only && !only.some(o => spec.name.startsWith(o))) {
      if (fs.existsSync(done)) cursor = JSON.parse(fs.readFileSync(done, 'utf8')).cursor ?? cursor;
      continue;
    }
    const tool = !spec.url.startsWith('deck');
    const view = tool ? TOOL : DECK;
    const context = await browser.newContext({ viewport: { width: view.width, height: Math.round(view.width * 9 / 16) }, deviceScaleFactor: view.scale });
    await context.addInitScript(overlay, [view.scale, SLOW]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });
    await page.goto(base + spec.url);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForSelector(tool ? '[role=slider]' : '[aria-roledescription=slide] h1');
    if (tool) await page.waitForSelector('text=same as the app', { timeout: 60000 });
    await sleep(tool ? 1500 : 300);
    await spec.prep?.(page);
    fs.rmSync(path.join(OUT, spec.name), { recursive: true, force: true });
    const take = new Take(page, cdp, path.join(OUT, spec.name), cursor.map(c => c / view.scale), view.scale);
    await take.start();
    await spec.run(take, L);
    cursor = (await take.stop()).map(c => c * view.scale);
    const meta = JSON.parse(fs.readFileSync(done, 'utf8'));
    fs.writeFileSync(done, JSON.stringify({ ...meta, cursor }));
    console.log(`${spec.name}: ${take.frames.length} frames, ${(take.t1 - take.t0).toFixed(1)} s`);
    await context.close();
  }
  await browser.close();
  server.close();
})();
