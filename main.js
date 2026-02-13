import * as PIXI from "pixi.js";

// register a simple service worker to cache app files for offline / faster reloads
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(()=>{/* ignore */});
}

/* Prefer full viewport size for mobile; clamp fallback for odd envs */
const W = window.innerWidth || 360;
const H = window.innerHeight || 640;

const app = new PIXI.Application({
  view: undefined,
  width: W,
  height: H,
  backgroundColor: 0xfff7ef,
  resolution: devicePixelRatio || 1,
  autoDensity: true,
  antialias: true,
});
document.getElementById('app').appendChild(app.view);
app.view.style.width = "100%";
app.view.style.height = "100%";
app.renderer.view.style.touchAction = "manipulation";
document.body.style.touchAction = 'manipulation'; // reinforce touch behavior
// prevent context menu and accidental text selection on long-press mobile
document.addEventListener('contextmenu', e => e.preventDefault());
// ensure PIXI renderer background follows theme and keep canvas CSS in sync
const applyCanvasTheme = (dark) => {
  app.renderer.backgroundColor = dark ? 0x0f1412 : 0xfff7ef;
  app.view.style.backgroundColor = dark ? '#0f1412' : '#fff7ef';
};
applyCanvasTheme(document.body.classList.contains('dark'));

/* Top timer element (HTML) */
const timerWrap = document.createElement('div');
timerWrap.className = 'timer';
timerWrap.innerHTML = `<div class="bar" id="timerBar"></div>`;
document.getElementById('app').appendChild(timerWrap);

/* Overlay controls (HTML) - add theme toggle */
const controls = document.createElement('div');
controls.className = 'controls';
controls.innerHTML = `
  <div style="display:flex;gap:8px;align-items:center;">
    <button id="theme" class="btn secondary" aria-label="Theme"><span class="material-icons" aria-hidden="true">brightness_6</span></button>
    <button id="prev" class="btn secondary" aria-label="New"><span class="material-icons" aria-hidden="true">refresh</span></button>
  </div>
  <div style="display:flex;flex-direction:column;align-items:center;">
    <div class="small">Счетчик</div>
    <div id="count" class="counter">0</div>
  </div>
  <div style="display:flex;gap:8px;">
    <button id="dec" class="btn" aria-label="Decrease"><span class="material-icons" aria-hidden="true">remove</span></button>
    <button id="inc" class="btn" aria-label="Increase"><span class="material-icons" aria-hidden="true">add</span></button>
    <button id="submit" class="btn secondary" aria-label="Submit"><span class="material-icons" aria-hidden="true">check</span></button>
  </div>
`;
document.getElementById('app').appendChild(controls);

/* Feedback bubble */
const feedback = document.createElement('div');
feedback.className = 'feedback';
feedback.id = 'feedback';
document.getElementById('app').appendChild(feedback);

/* Game variables */
let mandarins = new PIXI.Container();
app.stage.addChild(mandarins);

let currentNumber = 0;
let realCount = 0;
let difficulty = 1; // increases mandarins up to 12
const maxMandarins = 12;

/* Timer variables */
let timerDurBase = 12; // base seconds
let timerRemaining = 0;
let timerRunning = false;
let timerLast = 0;
const timerBar = document.getElementById('timerBar');

/* Create a reusable mandarin texture (vector draw) */
function createMandarinTexture(size = 80){
  const g = new PIXI.Graphics();
  const r = size/2;
  // orange body
  g.beginFill(0xff8c00);
  g.drawEllipse(r, r, r, r*0.9);
  g.endFill();
  // subtle shading
  g.beginFill(0xffffff, 0.08);
  g.drawEllipse(r - r*0.25, r - r*0.2, r*0.45, r*0.3);
  g.endFill();
  // little leaf
  g.beginFill(0x2a8f3a);
  g.drawEllipse(r + r*0.3, r - r*0.6, r*0.3, r*0.15);
  g.endFill();
  const texture = app.renderer.generateTexture(g, {scaleMode: PIXI.SCALE_MODES.LINEAR, resolution: 1});
  g.destroy();
  return texture;
}
const mandarinTex = createMandarinTexture(Math.round(Math.min(W,H) * 0.2));

/* Place mandarins randomly without overlap — with simple sessionStorage position caching */
function layoutMandarins(count){
  mandarins.removeChildren();
  const padding = 12;
  const area = {
    x: padding,
    y: padding,
    w: app.screen.width - padding*2,
    h: app.screen.height - (controls.getBoundingClientRect().height + 40) - padding*2
  };
  const items = [];
  const size = Math.round(Math.min(app.screen.width, app.screen.height) * 0.16);

  // cache key uses count and current screen size so layouts are reused when possible
  const cacheKey = `mandarin-layout:${count}:${Math.round(app.screen.width)}x${Math.round(app.screen.height)}`;
  let posList = null;
  try {
    const raw = sessionStorage.getItem(cacheKey);
    if (raw) posList = JSON.parse(raw);
  } catch(e){ posList = null; }

  if (posList && Array.isArray(posList) && posList.length === count) {
    // restore from cached positions
    for(let i=0;i<count;i++){
      const p = posList[i];
      const sprite = new PIXI.Sprite(mandarinTex);
      sprite.width = size;
      sprite.height = size;
      sprite.anchor.set(0.5);
      sprite.x = p.x;
      sprite.y = p.y;
      sprite.interactive = true;
      sprite.cursor = "pointer";
      sprite.on('pointerdown', ()=> gspriteTap(sprite));
      mandarins.addChild(sprite);
      items.push(sprite);
    }
  } else {
    // generate fresh layout and save positions to sessionStorage
    const saved = [];
    for(let i=0;i<count;i++){
      const sprite = new PIXI.Sprite(mandarinTex);
      sprite.width = size;
      sprite.height = size;
      sprite.anchor.set(0.5);
      // try to find non-overlapping position
      let tries = 0;
      while(tries < 200){
        const x = area.x + Math.random()*(area.w);
        const y = area.y + Math.random()*(area.h);
        let ok = true;
        for(const other of items){
          const dx = other.x - x;
          const dy = other.y - y;
          const minDist = (size*0.75);
          if (Math.hypot(dx,dy) < minDist) { ok = false; break; }
        }
        if(ok){
          sprite.x = x;
          sprite.y = y;
          items.push(sprite);
          saved.push({x: Math.round(x), y: Math.round(y)});
          break;
        }
        tries++;
      }
      // small bounce animation on pointerdown to allow user to tap mandarins (optional)
      sprite.interactive = true;
      sprite.cursor = "pointer";
      sprite.on('pointerdown', ()=> {
        // quick scale feedback
        gspriteTap(sprite);
      });
      mandarins.addChild(sprite);
    }
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify(saved));
    } catch(e){ /* ignore storage failures */ }
  }

  // gentle entrance
  for(const s of mandarins.children){
    s.alpha = 0;
    s.scale.set(0.8);
  }
  let t = 0;
  app.ticker.add(function fade(dt){
    t += dt;
    for(let i=0;i<mandarins.children.length;i++){
      const s = mandarins.children[i];
      const targetAlpha = 1;
      s.alpha = Math.min(targetAlpha, s.alpha + 0.08 * dt);
      s.scale.x += (1 - s.scale.x) * 0.12 * dt;
      s.scale.y = s.scale.x;
    }
    if(t > 12){
      app.ticker.remove(fade);
    }
  });
}

/* small tap animation */
function gspriteTap(sprite){
  const start = sprite.scale.x;
  const end = start * 1.15;
  let phase = 0;
  const dur = 12;
  app.ticker.add(function pulse(dt){
    phase += dt;
    const p = Math.min(1, phase/dur);
    // simple ease
    const s = start + (end - start) * (Math.sin(p*Math.PI));
    sprite.scale.set(s);
    if(p >= 1){
      sprite.scale.set(1);
      app.ticker.remove(pulse);
    }
  });
}

/* Timer handling */
function startTimer(){
  stopTimer();
  const timeSec = Math.max(4, timerDurBase - Math.floor(difficulty * 0.8)); // shorter with difficulty
  timerRemaining = timeSec * 60; // convert to ticker ticks (approx 60fps)
  timerRunning = true;
  timerLast = performance.now();
  updateTimerBar();
  app.ticker.add(timerTick);
}
function stopTimer(){
  if(timerRunning){
    timerRunning = false;
    app.ticker.remove(timerTick);
  }
}
function timerTick(dt){
  // dt is frames; approximate countdown in frames
  timerRemaining -= dt;
  if(timerRemaining <= 0){
    timerRemaining = 0;
    updateTimerBar();
    stopTimer();
    // auto-submit when time runs out
    checkAnswer(true);
    return;
  }
  updateTimerBar();
}
function updateTimerBar(){
  const totalFrames = Math.max(1, (Math.max(4, timerDurBase - Math.floor(difficulty * 0.8)) * 60));
  const frac = Math.max(0, timerRemaining / totalFrames);
  timerBar.style.width = (frac*100) + '%';
  // use solid colors (no gradients) and switch by remaining fraction
  if(frac < 0.33){
    timerBar.style.background = '#ff3b3b'; // red
  } else if(frac < 0.6){
    timerBar.style.background = '#ff9a2b'; // amber
  } else {
    timerBar.style.background = '#ff7a00'; // orange
  }
}

/* New round */
function newRound(){
  currentNumber = 0;
  updateCounter();
  const base = Math.min(3 + difficulty, maxMandarins);
  const extra = Math.floor(Math.random() * Math.min(3, difficulty));
  realCount = Math.min(base + extra, maxMandarins);
  layoutMandarins(realCount);
  // hide feedback
  feedback.style.display = 'none';
  // start timer for this round
  startTimer();
}

/* Controls */
const countEl = document.getElementById('count');
document.getElementById('inc').addEventListener('click', ()=> {
  currentNumber = Math.min(currentNumber + 1, maxMandarins);
  updateCounter();
});
document.getElementById('dec').addEventListener('click', ()=> {
  currentNumber = Math.max(currentNumber - 1, 0);
  updateCounter();
});
document.getElementById('prev').addEventListener('click', ()=> {
  // restart & decrease difficulty slowly
  difficulty = Math.max(1, difficulty - 1);
  newRound();
});
document.getElementById('submit').addEventListener('click', ()=> {
  checkAnswer();
});
document.getElementById('theme').addEventListener('click', ()=> {
  // toggle dark theme and persist
  const dark = document.body.classList.toggle('dark');
  localStorage.setItem('mandarin-dark', dark ? '1' : '0');
  // update canvas background to match theme (both PIXI renderer and CSS)
  applyCanvasTheme(dark);
});

/* restore theme */
if(localStorage.getItem('mandarin-dark') === '1'){
  document.body.classList.add('dark');
  // make canvas match restored dark theme (both renderer and CSS)
  applyCanvasTheme(true);
}

/* Keyboard support for desktop */
window.addEventListener('keydown', (e)=>{
  if(e.key === 'ArrowUp' || e.key === '+') { document.getElementById('inc').click(); }
  if(e.key === 'ArrowDown' || e.key === '-') { document.getElementById('dec').click(); }
  if(e.key === 'Enter') { document.getElementById('submit').click(); }
});

/* Update counter text */
function updateCounter(){
  countEl.textContent = currentNumber;
}

/* Show feedback - use CSS classes so theme-aware styles apply */
function showFeedback(text, ok){
  feedback.textContent = text;
  feedback.classList.remove('ok','bad');
  feedback.classList.add(ok ? 'ok' : 'bad');
  feedback.style.display = 'block';
  // fade out smoothly
  feedback.style.opacity = '1';
  setTimeout(()=> {
    feedback.style.opacity = '0';
    // hide after transition
    setTimeout(()=> feedback.style.display = 'none', 220);
  }, 1200);
}

/* Check answer
   autoFlag: true when auto-submitted by timer (to allow different messaging) */
function checkAnswer(autoFlag = false){
  stopTimer();
  if(currentNumber === realCount){
    showFeedback('Верно!'); 
    difficulty = Math.min(difficulty + 1, 9);
    // small success animation: pop all mandarins
    for(const s of mandarins.children){
      s.interactive = false;
      const targetY = s.y - 30 - Math.random()*40;
      let phase = 0;
      const dur = 24;
      app.ticker.add(function pop(dt){
        phase += dt;
        const p = Math.min(1, phase/dur);
        s.y = s.y + (targetY - s.y) * 0.14 * dt;
        s.alpha = 1 - p;
        s.scale.set(1 + p*0.4);
        if(p >= 1){
          app.ticker.remove(pop);
        }
      });
    }
    setTimeout(newRound, 900);
  } else {
    showFeedback(autoFlag ? 'Время!' : 'Неверно', false);
    // small shake
    const orig = app.stage.x;
    let t = 0;
    const dur = 12;
    app.ticker.add(function shake(dt){
      t += dt;
      const p = Math.min(1, t/dur);
      app.stage.x = orig + Math.sin(p*12)*8*(1-p);
      if(p >= 1){
        app.ticker.remove(shake);
        app.stage.x = orig;
      }
    });
    // restart next round after short pause
    setTimeout(newRound, 900);
  }
}

/* Start immediately */
newRound();

/* Resize handling: ensure canvas and layout reflow nicely on orientation change / safe-area changes */
function handleResize(){
  const w = window.innerWidth;
  const h = window.innerHeight;
  app.renderer.resize(w,h);
  app.view.style.width = '100%';
  app.view.style.height = '100%';
  // recreate texture at sensible size when screen drastically changes
  layoutMandarins(realCount);
}
window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', ()=> setTimeout(handleResize, 200));