// Navigate by ordinary anchors. The highlighted folder tracks the chapter in view.
const links = [...document.querySelectorAll('nav a[href^="#"]')];
const chapters = links.map(link => document.querySelector(link.hash));
const nav = document.querySelector('nav');
function markChapter() {
  const edge = nav.offsetHeight + 12;
  const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  let index = 0;
  chapters.forEach((chapter, i) => {
    if (atEnd || chapter.getBoundingClientRect().top <= edge) index = i;
  });
  if (links[index].hasAttribute('aria-current')) return;
  links.forEach(link => link.removeAttribute('aria-current'));
  links[index].setAttribute('aria-current', 'location');
}
window.addEventListener('scroll', markChapter, { passive: true });
window.addEventListener('resize', markChapter);
window.addEventListener('load', markChapter);
markChapter();

// Each scene is a drawing of the example, independent of any live terminal.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
// A visibility pause is temporary. A reader's pause or step selection persists.
const loops = new Set();
function syncLoops() { loops.forEach(control => control.sync()); }
document.addEventListener('visibilitychange', syncLoops);
window.addEventListener('pageshow', syncLoops);
window.addEventListener('pagehide', () => loops.forEach(control => control.suspend()));

function bindLoop(root, toggle, title, actions) {
  const cluster = document.createElement('div');
  cluster.className = 'playback';
  toggle.before(cluster);
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.className = 'replay';
  replay.title = 'Replay from start';
  replay.setAttribute('aria-label', 'Replay ' + title + ' from start');
  replay.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v6h6M3.5 10a8.5 8.5 0 1 1 .8 6"/></svg>';
  cluster.append(toggle, replay);
  let visible = false, active = false, intent = 'auto', timer;
  function display(running) {
    active = running;
    root.classList.toggle('playing', running);
    const label = running ? 'Pause' : 'Play';
    toggle.querySelector('span').textContent = label;
    toggle.setAttribute('aria-label', label + ' ' + title);
    toggle.title = label + ' ' + title;
  }
  function suspend() {
    clearTimeout(timer);
    if (active) {
      actions.pause();
      display(false);
    }
  }
  function sync(immediate = false) {
    const wantsPlay = intent === 'play' || (intent === 'auto' && !reduceMotion.matches);
    const canPlay = visible && !document.hidden && !document.querySelector('#viewer[open]');
    if (!wantsPlay || !canPlay) { suspend(); return; }
    if (active) return;
    clearTimeout(timer);
    if (!immediate) {
      // Skip sections the reader scrolls past quickly.
      timer = setTimeout(() => sync(true), 160);
      return;
    }
    display(true);
    actions.start();
  }
  function hold() {
    intent = 'pause';
    suspend();
  }
  function playNow() {
    intent = 'play';
    visible = true;
    sync(true);
  }
  function restart() {
    suspend();
    actions.reset();
    playNow();
  }
  toggle.addEventListener('click', () => active ? hold() : playNow());
  replay.addEventListener('click', restart);
  display(false);
  loops.add({ sync, suspend });
  reduceMotion.addEventListener('change', () => {
    suspend();
    if (intent !== 'pause') intent = 'auto';
    actions.reset();
    sync();
  });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      // Include short landscape viewports, but never scroll the page on playback.
      const target = Math.min(180, entry.boundingClientRect.height * .38, innerHeight * .28);
      visible = entry.isIntersecting && entry.intersectionRect.height >= (active ? 1 : target);
      sync();
    }, { rootMargin:'-54px 0px 0px 0px', threshold: Array.from({length: 21}, (_,i) => i / 20) });
    observer.observe(root);
  } else {
    const check = () => {
      const rect = root.getBoundingClientRect();
      visible = rect.top < innerHeight && rect.bottom > 0;
      sync();
    };
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    check();
  }
  return { hold, restart, get running() { return active; }, get paused() { return intent === 'pause'; } };
}

const player = document.querySelector('#walkthrough');
const play = player.querySelector('.play');
const track = player.querySelector('.timeline div');
const steps = [...player.querySelectorAll('.steps button')];
const scenes = [...player.querySelectorAll('.scene')];
const [back, forward] = player.querySelectorAll('.paging button');
const choices = [...player.querySelectorAll('.choices button')];
const note = player.querySelector('.switch');
const feedback = player.querySelector('.feedback');
const promptText = feedback.textContent;
const fileDetail = scenes[2].querySelector('p');
const addedText = fileDetail.textContent;
fileDetail.setAttribute('aria-live', 'polite');
const response = [
  'Rereading confirms what the agent wrote. Both reads can agree even when the answer is wrong.',
  'Comparing with the target exposes the mismatch. This is the alternative in the failure contract.'
];
const durations = [5400, 7500, 7300, 6400];
let current = 0, elapsed = 0, startTime = 0, frameID;
let guidedChoice = -1;

function choose(strategy) {
  scenes[1].dataset.choice = ['self', 'target'][strategy] || '';
  choices.forEach((button, index) => button.setAttribute('aria-pressed', index === strategy));
  feedback.textContent = response[strategy] || promptText;
}
function includeNote(included) {
  note.setAttribute('aria-checked', included);
  fileDetail.textContent = included ? addedText
    : 'This is the original TMax-15K task. Add the note to recreate the choice from Task A. The instruction and verifier stay the same.';
  scenes[2].classList.toggle('without-note', !included);
  scenes[2].querySelector('svg').setAttribute('aria-label', included
    ? 'TraceGym adds output_review.md. The instruction and tests stay fixed.'
    : 'Original Task B with its instruction and tests. The extra note is absent.');
}
function pauseExample() {
  cancelAnimationFrame(frameID);
  elapsed = Math.min(durations[current], Math.max(0, performance.now() - startTime));
  player.classList.add('paused');
  for (const message of announcements) message.setAttribute('aria-live','polite');
}
function drawProgress() {
  const fraction = Math.min(1, elapsed / durations[current]);
  track.style.transform = 'scaleX(' + ((current + fraction) / scenes.length) + ')';
}
function showScene(index) {
  if (index < 0 || index >= scenes.length) return;
  current = index;
  guidedChoice = -1;
  elapsed = 0;
  player.classList.remove('paused');
  scenes.forEach((scene, i) => {
    scene.hidden = current !== i;
    steps[i].setAttribute('aria-pressed', current === i);
  });
  back.disabled = current === 0;
  forward.disabled = current === scenes.length - 1;
  player.querySelector('.counter').textContent = (current + 1) + ' / ' + scenes.length;
  drawProgress();
}
function tick(now) {
  if (!exampleLoop.running) return;
  elapsed = Math.max(0, now - startTime);
  if (current === 1) {
    const strategy = elapsed < 1400 ? -1 : elapsed < 4700 ? 0 : 1;
    if (strategy !== guidedChoice) {
      guidedChoice = strategy;
      choose(strategy);
    }
  }
  if (current === 2 && elapsed >= 2150 && note.getAttribute('aria-checked') === 'false') {
    includeNote(true);
  }
  if (elapsed >= durations[current]) {
    startTime = now;
    const next = (current+1) % scenes.length;
    if (next === 1) choose(-1);
    if (next === 2) includeNote(false);
    showScene(next);
  }
  drawProgress();
  frameID = requestAnimationFrame(tick);
}
const announcements = [feedback, fileDetail, player.querySelector('.counter')];
function startExample() {
  for (const message of announcements) message.setAttribute('aria-live','off');
  if (!elapsed) {
    if (current <= 1) choose(-1);
    if (current <= 2) includeNote(current !== 2);
    player.classList.add('restarting');
    void scenes[current].offsetWidth;
    player.classList.remove('restarting');
  }
  player.classList.remove('paused');
  startTime = performance.now() - elapsed;
  frameID = requestAnimationFrame(tick);
}
const exampleLoop = bindLoop(player, play, 'example', {
  start: startExample, pause: pauseExample,
  reset() { showScene(0); choose(-1); includeNote(true); }
});
function chooseScene(i) {
  exampleLoop.hold();
  showScene(i);
}
steps.forEach((button, i) => button.addEventListener('click', () => chooseScene(i)));
// Do not hide an interactive control while a keyboard user is working with it.
player.querySelector('.story').addEventListener('focusin', () => exampleLoop.hold());
function move(direction, focusStep) {
  if (current + direction < 0 || current + direction >= scenes.length) return;
  chooseScene(current + direction);
  if (focusStep || document.activeElement === document.body) steps[current].focus({ preventScroll: true });
}
back.addEventListener('click', () => move(-1));
forward.addEventListener('click', () => move(1));
player.querySelectorAll('button.advance').forEach(button => {
  button.addEventListener('click', () => move(1, true));
});
choices.forEach((button, i) => button.addEventListener('click', () => {
  exampleLoop.hold();
  player.classList.remove('paused');
  guidedChoice = i;
  choose(i);
}));
note.addEventListener('click', () => {
  exampleLoop.hold();
  player.classList.remove('paused');
  includeNote(note.getAttribute('aria-checked') !== 'true');
});
player.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    move(event.key === 'ArrowRight' ? 1 : -1, true);
  }
});
const story = player.querySelector('.story');
let gesture;
story.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.target.closest('button,a')) return;
  gesture = [e.clientX, e.clientY];
  story.setPointerCapture(e.pointerId);
});
story.addEventListener('pointerup', e => {
  if (!gesture || !e.isPrimary) return;
  const dx = e.clientX - gesture[0], dy = e.clientY - gesture[1];
  gesture = null;
  if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
});
story.addEventListener('pointercancel', () => { gesture = null; });
showScene(0);
player.hidden = false;
// Reserve the tallest scene so that the text below the player never jumps.
function reserveSpace() {
  story.classList.add('sizing');
  story.style.minHeight = '';
  const height = story.offsetHeight;
  story.style.minHeight = height + 'px';
  story.classList.remove('sizing');
}
reserveSpace();
document.fonts.ready.then(reserveSpace);
window.addEventListener('resize', reserveSpace);

// View any original figure in place. Modified clicks still open the image link.
const viewer = document.querySelector('#viewer');
const canvas = viewer.querySelector('.canvas');
const [minus, plus, closeViewer] = viewer.querySelectorAll('button');
let zoom = 1;
function fitFigure(factor = 1, centerX = .5, centerY = .5) {
  const image = canvas.querySelector('img');
  if (!image) return;
  zoom = Math.min(8, Math.max(1, factor));
  const ratio = Number(image.getAttribute('width')) / Number(image.getAttribute('height'));
  const fit = Math.min(canvas.clientWidth, canvas.clientHeight * ratio);
  image.style.width = (fit * zoom) + 'px';
  image.classList.toggle('enlarged', zoom > 1);
  canvas.scrollLeft = image.width * centerX - canvas.clientWidth / 2;
  canvas.scrollTop = image.height * centerY - canvas.clientHeight / 2;
  minus.disabled = zoom <= 1;
  plus.disabled = zoom >= 8;
}
function changeZoom(factor) {
  fitFigure(factor, (canvas.scrollLeft + canvas.clientWidth / 2) / canvas.scrollWidth,
    (canvas.scrollTop + canvas.clientHeight / 2) / canvas.scrollHeight);
}
if (viewer.showModal) {
  document.querySelectorAll('.teaser, .diagram, .expand').forEach(link => {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      const group = link.closest('figure[data-lens], .overview');
      const original = group.querySelector('img');
      const image = original.cloneNode();
      image.loading = 'eager';
      image.addEventListener('click', e => {
        image.getAnimations().forEach(a => a.cancel());
        fitFigure(zoom > 1 ? 1 : 3, e.offsetX / image.width, e.offsetY / image.height);
      });
      viewer.querySelector('#view-title').textContent = group.querySelector('.expand')
        .getAttribute('aria-label').replace(/^Full figure for (the )?/, '').replace(/^./, c => c.toUpperCase());
      canvas.replaceChildren(image);
      viewer.showModal();
      syncLoops();
      initLens(group.dataset.lens, link.dataset.focus);
    });
  });
  plus.addEventListener('click', () => changeZoom(zoom * 2));
  minus.addEventListener('click', () => changeZoom(zoom / 2));
  closeViewer.addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', event => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener('close', () => { canvas.replaceChildren(); syncLoops(); });
  window.addEventListener('resize', () => { if (viewer.open) focusRegion(activeRegion, false); });
}

// Regions are expressed in the source figures' native pixels, not screen pixels.
// The full paper image remains intact. The same controls work at either size.
const regions = {
  method: [
    ['Diagnosis', 0, 397, 695, 337, 'Two LLM steps identify the failure. The agent treated inspecting its output as proof of correctness.'],
    ['Contract', 0, 724, 750, 468, 'Each of the 10 most widespread failure codes becomes a contract. Here the alternative is an independent check.'],
    ['Task match', 815, 0, 1185, 511, 'TraceGym selects a task whose solution requires the target decision. It can propose a single file for the task or abstain.'],
    ['Audit', 814, 508, 1186, 685, 'The compiler preserves the instruction and verifier. A static audit and a runtime check filter candidate environments.']
  ],
  yield: [
    ['Static check', 0, 0, 789, 360, 'Of 2,500 attempts, 390 fail the static check. The remaining 2,110 proceed to rollout.'],
    ['Rollout', 420, 0, 780, 360, 'Infrastructure errors account for 164 attempts, leaving 1,946 valid interactions.'],
    ['Verifier', 922, 0, 665, 360, 'The model succeeds in 1,508 interactions. The 438 failures go on to re-diagnosis.'],
    ['Training pool', 1390, 0, 610, 360, '231 failures match the intended code. Removing 6 with missing inputs or unreachable targets leaves 225 training environments.']
  ],
  results: [
    ['Environments', 0, 0, 827, 450, '120 failures on 41 Terminal-Bench 2.1 tasks yield 10 failure codes. The 225 training environments use tasks from a separate pool.'],
    ['Success rates', 827, 0, 694, 450, 'Under the paper’s protocol, success rises by 7.4 pp for the 27B model and 3.0 pp for the 4B model. Terminal-Bench 2.1 also supplied the original failures.'],
    ['Errors', 1521, 0, 679, 450, 'Across trials 1–2, finished attempts rejected by the verifier drop from 23.0% to 14.0%. Targeted codes fall more on average, but the gap is within noise.']
  ]
};
const lens = viewer.querySelector('.lens');
const lensCaption = viewer.querySelector('.lens-caption');
let activeRegion = 0, available = [];
function buildLens(parent, entries, select) {
  const names = entries.map(([name]) => name);
  names.unshift('Full figure');
  parent.replaceChildren();
  names.forEach((name, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => select(i));
    parent.append(button);
  });
}
function initLens(type, selected) {
  available = regions[type] || [];
  lens.hidden = !available.length;
  if (available.length) buildLens(lens, available, focusRegion);
  focusRegion(0, false);
  if (selected) focusRegion(Number(selected));
}
function focusRegion(index, animate = true) {
  const image = canvas.querySelector('img');
  if (!image) return;
  activeRegion = index;
  const old = image.getBoundingClientRect();
  const region = available[index - 1];
  lensCaption.hidden = !region;
  lensCaption.textContent = region ? region[5] : '';
  [...lens.children].forEach((button, i) => button.setAttribute('aria-pressed', i === index));
  if (region) {
    const [, x, y, width, height] = region;
    const iw = Number(image.getAttribute('width')), ih = Number(image.getAttribute('height'));
    const fit = Math.min(canvas.clientWidth / iw, canvas.clientHeight / ih);
    const target = Math.min(canvas.clientWidth / width, canvas.clientHeight / height);
    fitFigure(target / fit, (x + width / 2) / iw, (y + height / 2) / ih);
  } else {
    fitFigure();
  }
  if (!animate || reduceMotion.matches || !image.animate) return;
  const end = image.getBoundingClientRect();
  const dx = old.x - end.x, dy = old.y - end.y;
  image.getAnimations().forEach(a => a.cancel());
  image.animate([
    {transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + old.width / end.width + ')'},
    {transform: 'none'}
  ], {duration: 420, easing:'cubic-bezier(.2,.7,.22,1)'});
}
// Read the exact scores from the semantic tables. The numbers stay still and
// readable throughout the cycle. Each track spans the full 0–100% scale.
function animateTable(table) {
  const container = table.closest('.table-scroll');
  const controls = table.getAttribute('aria-labelledby') === 'controls';
  const filters = container.querySelector('.filters');
  const toolbar = document.createElement('div');
  toolbar.className = 'table-tools';
  const toggle = play.cloneNode(true);
  toggle.className = 'table-toggle';
  const key = document.createElement('span');
  key.className = 'baseline-key';
  key.textContent = controls ? 'TraceGym-27B reference' : 'Base model for each size';
  table.before(toolbar);
  if (filters) {
    toolbar.append(filters);
    table.after(key);
  } else {
    toolbar.append(key);
  }
  toolbar.append(toggle);

  const rows = Array.from(table.tBodies).flatMap(group => {
    const reference = parseFloat(group.rows[controls ? group.rows.length-1 : 0].cells[1].textContent);
    return [...group.rows].map(row => {
      const cell = row.cells[1];
      const value = parseFloat(cell.textContent);
      const scale = document.createElement('span');
      scale.className = 'measure';
      scale.setAttribute('aria-hidden','true');
      const fill = document.createElement('span');
      fill.className = 'score-fill';
      fill.style.width = value+'%';
      if (!controls && row.classList.contains('highlight')) {
        const gain = document.createElement('span');
        gain.className = 'score-gain';
        gain.style.left = (100*reference/value)+'%';
        fill.append(gain);
      }
      const marker = document.createElement('span');
      marker.className = 'reference-mark';
      marker.style.left = reference+'%';
      scale.append(fill,marker);
      cell.append(scale);
      return {row, group, fill, marker};
    });
  });
  let visible, elapsed=0, startTime=0, raf;
  const duration = 9400;
  const clamp = x => Math.min(1,Math.max(0,x));
  let settled=false;
  function draw(time, snapshot=false) {
    const opacity = snapshot ? 1 : clamp((duration-time)/470);
    // Hold the full comparison before fading the bars into the next pass.
    if (opacity===1 && time>=(visible.length-1)*645+1560 && !snapshot && settled) return;
    settled=opacity===1 && time>=(visible.length-1)*645+1560;
    visible.forEach(({row,fill,marker},i) => {
      const local = time-i*645;
      const fillPhase = clamp(local/1050);
      const linePhase = clamp((local-770)/350);
      const strength = clamp(local/230)*clamp((1560-local)/590);
      fill.style.opacity=marker.style.opacity=opacity;
      fill.style.transform='scaleX('+(1-(1-fillPhase)**3)+')';
      marker.style.transform='scaleY('+(linePhase*linePhase*(3-2*linePhase))+')';
      row.style.setProperty('--reading',strength.toFixed(3));
    });
  }
  function tick(now) {
    elapsed = Math.max(0,now-startTime) % duration;
    draw(elapsed);
    raf=requestAnimationFrame(tick);
  }
  function reset() {
    visible=rows.filter(({group})=>!group.hidden);
    elapsed=0;
    draw(duration,true);
  }
  reset();
  const loop = bindLoop(container, toggle, controls?'controls table':'model comparison', {
    start() {
      draw(elapsed);
      startTime=performance.now()-elapsed;
      raf=requestAnimationFrame(tick);
    },
    pause() { cancelAnimationFrame(raf); },
    reset
  });
  if (!filters) return;
  const summary = document.createElement('p');
  summary.className='filter-info';
  summary.setAttribute('aria-live','polite');
  summary.hidden=true;
  key.after(summary);
  const explanations = [
    '',
    'TraceGym-27B gains 7.4 pp over its base model across 5 attempts per task. The 41 tasks that supplied failure evidence account for most of this gain.',
    'TraceGym-4B gains 3.0 pp over its base model across 3 trials. It trained on environments built from the 27B model’s failures.'
  ];
  [...filters.children].forEach((button,index) => button.addEventListener('click',()=>{
    [...filters.children].forEach((b,i)=>b.setAttribute('aria-pressed',i===index));
    [...table.tBodies].forEach((group,i)=>{ group.hidden=index!==0 && i!==index-1; });
    summary.textContent=explanations[index];
    summary.hidden=!index;
    if (!loop.paused && !reduceMotion.matches) loop.restart();
    else { loop.hold(); reset(); }
  }));
  filters.hidden=false;
}
document.querySelectorAll('.table-scroll table').forEach(animateTable);

// With clipboard permission denied, leave the exact citation selected for manual copy.
const copy = document.querySelector('#copy');
const label = copy.querySelector('span');
const citation = document.querySelector('#bibtex');
let reset;
copy.hidden = false;
copy.addEventListener('click', async () => {
  clearTimeout(reset);
  try {
    await navigator.clipboard.writeText(citation.textContent);
    label.textContent = 'Copied';
  } catch {
    window.getSelection().selectAllChildren(citation);
    label.textContent = 'Selected';
  }
  reset = setTimeout(() => { label.textContent = 'Copy BibTeX'; }, 2600);
});

// Progressive enhancement: nothing is hidden while waiting for a scroll event.
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(({ target, isIntersecting }) => {
      if (!isIntersecting) return;
      target.classList.add('reveal');
      observer.unobserve(target);
    });
  });
  document.querySelectorAll('.numbers dl > div, h2, .prose, section figure, .results .split, .scope li, pre')
    .forEach(element => observer.observe(element));
}

// Draw from the paper's counts so labels, positions and animation share the same scales.
(() => {
  const ink = '#102b50', blue = '#075eae', teal = '#007460', soft = '#dfedfc';
  const faint = '#e9f4ff', red = '#af2340', gray = '#526d89';
  const svg = (w,h,inside,cls='') =>
    `<svg class="drawing ${cls}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${inside}</svg>`;
  const label = (x,y,str,size=18,weight=520,color=ink,anchor='start') =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${str}</text>`;
  const rule = (d,col=soft,width=2) =>
    `<path d="${d}" stroke="${col}" stroke-width="${width}" fill="none"/>`;
  const box = (x,y,w,h,fill,r=0) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" rx="${r}"/>`;
  const dot = (x,y,r,col) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>`;
  const use = (name,x,y,scale=1) =>
    `<use href="#${name}" transform="translate(${x} ${y}) scale(${scale})"/>`;
  const position = (x,y,content) => `<g transform="translate(${x} ${y})">${content}</g>`;
  // Start and end are seconds relative to this chapter, in a shared, pausable clock.
  const cue = (phase,from,to,kind,content) =>
    `<g data-cue="${phase} ${from} ${to} ${kind}">${content}</g>`;
  const number = n => n.toLocaleString('en-US');

  // Section 4.1 and Table 6. Support counts distinct tasks, not repeated traces.
  function drawMethod() {
    const heading = name => label(124,25,name,20,660,ink,'middle');
    const categories = [
      ['System',11,'#3c739d'],
      ['Solver quality',11,blue],
      ['Domain reasoning',8,teal]
    ];
    const taxonomy = categories.map(([name,count,color],i) => {
      const y = 71+i*65;
      const marks = Array.from({length:count},(_,k)=>{
        const t = .28+i*.76+k*.046;
        return cue(0,t,t+.27,'pop',dot(16+k*22,y+24,7.8,color));
      });
      return cue(0,.05+i*.76,.4+i*.76,'up',
        label(9,y,name,18,560) + label(244,y,count,20,685,color,'end')) + marks.join('');
    }).join('');
    const ranked = [['B.9',30],['B.10',20],['B.8',20],['B.1',16]].map(([id,count],i)=>{
      const y=93+i*44, start=.12+i*.45;
      return label(6,y,id,17,610) + box(55,y-13,144,13,soft,3) +
        position(55,y-13,cue(1,start,start+.78,'sweep',box(0,0,count/41*144,13,i===0?teal:blue,3))) +
        cue(1,start+.49,start+.9,'up',label(241,y,count,19,670,ink,'end'));
    }).join('');
    const pool = cue(2,0,.52,'up',box(4,49,246,74,ink,9)+
      label(127,79,'TMax-15K',21,675,'white','middle') +
      label(127,106,'14,601 source tasks',18,535,'#a4f3e7','middle')) +
      cue(2,.51,1.15,'rise',`<path d="M13 131H241L177 182H77Z" fill="#c6e4fb"/>`) +
      cue(2,.98,1.4,'up',label(127,159,'Contract fit',17,640,ink,'middle')) +
      cue(2,1.45,1.9,'up',box(30,193,194,43,'#cfefe8',7)+label(127,221,'Solvable task',18,630,teal,'middle'));
    const checks = [['Static','Reference passes'],['Runtime','Valid interaction'],['Diagnosis','Target code recurs']].map(([name,detail],i)=>{
      const y=50+i*66, start=i*.8;
      return cue(3,start,start+.43,'up',box(4,y,246,59,faint,8)+
        label(51,y+23,name,17,670,blue)+label(51,y+45,detail,17,510))+
        cue(3,start+.36,start+.75,'pop',use('accept',28,y+29,.79));
    }).join('');
    const topics = [
      heading('30 failure codes')+taxonomy,
      heading('Task coverage')+label(6,58,'Top four codes',16,530,gray)+label(241,58,'Tasks',16,530,gray,'end')+ranked,
      heading('Source selection')+pool,
      heading('Validation')+checks
    ];
    const arrow = i => svg(38,28,rule('M2 14H34m-7-7 7 7-7 7','#92bada',2.8)+
      cue(i,2.33,3.25,'travel',dot(3,14,4.8,blue)), 'transfer');
    return `<div class="process">${topics.map((art,i)=>
      `<div data-topic="${i}">${svg(254,256,art)}${i<3?arrow(i):''}</div>`).join('')}</div>`;
  }

  // The bands are proportional to all 2,500 attempts, including the six removed last.
  const kept = [2500,2110,1946,438,231,225];
  const names = ['Assigned','Static pass','Valid rollout','Valid failure','Code match','Training pool'];
  const exits = ['Rejected','Infra. error','Succeeded','No match','Removed'];
  function drawFlow(vertical) {
    const ribbons = ['#87bfe9','#56a5e3','#197bcb','#085aa7',teal];
    const gap = vertical ? 65 : 189, span = vertical ? 98 : 154;
    const origin = vertical ? [122,37] : [73,93];
    const size = n => n*span/kept[0];
    const chunks = kept.map((n,i) => {
      const last = i === kept.length-1;
      const x = gap*i, x1=x+gap;
      const h = size(n), next = size(kept[i+1]);
      const here = vertical ? origin[1]+x : origin[0]+x;
      const left = vertical ? 112 : here;
      const center = vertical ? 'end':'middle';
      let paths = '', notes = '';
      if (!last) {
        const off = vertical ? span+10-(h-next) : span+26-(h-next)/2;
        const path = (a,b)=>`C${x+gap*.48} ${a} ${x+gap*.51} ${b} ${x1} ${b}`;
        const connect = (a,b,c,d) => `M${x} ${a}${path(a,b)}L${x1} ${c}C${x+gap*.51} ${c} ${x+gap*.48} ${d} ${x} ${d}Z`;
        const out = connect(next,off,off+h-next,h);
        const stay = connect(0,0,next,next);
        const bands = (good,bad)=>`<path d="${stay}" fill="${good}"/><path d="${out}" fill="${bad}"/>`;
        const id = 'sweep-'+(vertical?'v':'h')+i;
        // Sweep a clipping rectangle over the actual branch geometry, without changing band thickness.
        paths = bands('#e3effa','#eef1f5') +
          `<clipPath id="${id}"><rect data-cue="${i} .06 1.86 sweep" x="${x}" y="-1" width="${gap+2}" height="${span*2+1}"/></clipPath>`+
          `<g clip-path="url(#${id})">${bands(ribbons[i],'#b9c8da')}</g>` +
          cue(i,.08,1.88,'follow', rule(`M${x} ${next/2}H${x1}`,'none')+dot(0,0,vertical?3.2:4.3,ink)) +
          cue(i,.08,1.88,'follow', rule(`M${x} ${(h+next)/2}${path((h+next)/2,off+(h-next)/2)}`,'none')+dot(0,0,vertical?2.7:3.7,gray)) +
          box(x1-3,off,6,h-next,gray,0) +
          (i===4 ? rule(`M${x} ${(h+next)/2}${path((h+next)/2,off+(h-next)/2)}`,gray,1) : '');
        const k = number(n-kept[i+1]);
        const noteX = vertical ? 241 : here + gap*.94;
        const noteY = vertical ? here+gap-6 : 345;
        const side = vertical ? 'start' : 'middle';
        notes = cue(i,1.56,2.13,'up',label(noteX,noteY,k,vertical?19:22,665,gray,side) +
          label(noteX,noteY+20,exits[i],vertical?15:17,510,gray,side));
      }
      const color = last ? teal : ink;
      const text = label(left,vertical?here-3:35,number(n),vertical?22:31,660,color,center) +
        label(left,vertical?here+17:62,names[i],vertical?15.5:19,560,color,center);
      const bar = box(x-4.5,0,9,h,color);
      const geometry = vertical ? `<g transform="matrix(0 1 1 0 0 0)">${paths+bar}</g>` : paths+bar;
      return position(...origin,geometry) + notes + (i ? cue(i-1,1.28,1.89,'up',text) : text);
    });
    return svg(vertical?322:1092,vertical?394:386,chunks.join(''),vertical?'narrow-flow':'wide-flow');
  }
  function evidence(vertical) {
    const rows = [
      ['120','failed attempts','41 Terminal-Bench 2.1 tasks'],
      ['10','failure codes','Ranked by task coverage'],
      ['225','training environments','9 domains · 8 languages · 29 skill types']
    ];
    const parts = rows.map(([count,title,detail],index)=>{
      const x = vertical ? 14 : [5,378,718][index];
      const y = vertical ? index*121+20 : 0;
      const delay = .1+index*.96;
      const arrow = vertical ? 'M55 78v30m-8-9 8 9 8-9' : index===0?'M321 34h38l-10-8m10 8-10 8':'M282 34h37l-10-8m10 8-10 8';
      const stat = label(vertical?120:79,vertical?54:48,count,vertical?52:40,655,[red,blue,teal][index],'end');
      const boxX = vertical ? 139 : 93;
      return position(x,y,cue(0,delay,delay+.5,'up',stat +
        label(boxX,vertical?31:28,title,vertical?25:20,640)+label(boxX,vertical?63:54,detail,vertical?21:17,490,gray))+
        (index<2 ? cue(0,delay+.5,delay+.88,'up',rule(arrow,'#69a1d3',3)) : ''));
    }).join('');
    return svg(vertical?551:1102,vertical?360:82,parts,vertical?'sample-small':'sample-wide');
  }


  function successChart() {
    const palette = ['#7896b1', '#3b5573', blue];
    const key = (x,name,color) => box(x,55,14,14,color,2)+label(x+21,68,name,17,520);
    const axis = i => {
      const y=315-i*3.06;
      return rule(`M44 ${y}H539`,i?'#dce9f5':'#9cb7d0',1.45)+label(32,y+6,i,17,480,gray,'end');
    };
    const col = (x,score,group,phase,delay) => {
      const h = score*3.06;
      return position(x,315,cue(phase+1,delay,delay+1.03,'rise',box(0,-h,56,h,palette[group],2))+
        cue(phase+1,delay+.87,delay+1.25,'up',label(28,-h-10,score.toFixed(1),19,group===2?720:540,ink,'middle')));
    };
    const gain = (x,y,delta,phase,delay) =>
      cue(phase+1,delay,delay+.5,'up',label(x,y,'+'+delta+' pp',20,670,teal,'middle'));
    const art = label(4,29,'Terminal-Bench 2.1 success (%)',22,650) +
      key(6,'Base',palette[0])+key(99,'Tmax-27B',palette[1])+key(240,'TraceGym',palette[2])+
      [0,20,40,60].map(axis).join('') +
      col(68,48.8,0,0,.08)+col(138,50.3,1,0,.57)+col(208,56.2,2,0,1.1)+gain(236,102,'7.4',0,2.28)+
      col(354,17.2,0,1,.08)+col(424,20.2,2,1,.74)+gain(452,215,'3.0',1,1.94)+
      label(166,345,'Qwen3.6-27B',18,600,ink,'middle') + label(417,345,'Qwen3.5-4B',18,600,ink,'middle');
    return svg(551,360,art,'model-plot');
  }

  function failureChart() {
    // Both circles use the same linear 0–30% scale. Only the TraceGym mark moves.
    const x = n => 18+n*16.6;
    const ring = (cx,cy,r)=>`<circle cx="${cx}" cy="${cy}" r="${r}" fill="white" stroke="${gray}" stroke-width="3.5"/>`;
    function comparison(title,row,before,after) {
      const y=139+row*76, d=.06+row*.87;
      const a=x(before),b=x(after);
      return label(7,y-26,title,18,555) +
        label(437,y-26,before.toFixed(1),18,555,gray,'end') + label(454,y-26,'→',18,550,gray,'middle') +
        cue(3,d+1,d+1.4,'up',label(522,y-26,after.toFixed(1),19,700,blue,'end')) +
        rule(`M18 ${y}H516`,'#e1edf7',2.5) +
        position(a,y,cue(3,d,d+1.18,'tether',box(b-a,-3,a-b,6,'#83bde8'))+
          ring(0,0,8.5) + cue(3,d,d+1.18,'shift:'+ (b-a),dot(0,0,9.5,blue)));
    }
    return svg(551,360,
      label(7,29,'Attempts with each error (%)',22,650)+
      ring(16,62,7)+label(33,68,'Base',17,520)+dot(116,62,8,blue)+label(133,68,'TraceGym-27B',17,520)+
      [0,10,20,30].map(n=>rule(`M${x(n)} 128v26m0 50v26m0 50v26`,'#d5e3f2',1.35)+
        label(x(n),334,n,17,510,gray,'middle')).join('')+
      comparison('Finished, rejected by verifier',0,23.0,14.0)+
      comparison('Targeted codes (mean of 10)',1,24.7,20.5)+
      comparison('Other codes (mean of 20)',2,9.4,7.2), 'error-plot');
  }

  // The last number in each chapter selects a detail of the original paper figure.
  const chaptersByFigure = {
    method: [
      ['Classify','Where do agents fail?', 'An LLM identified 561 failure points in 120 failed attempts. It grouped them into 30 codes across three categories.',1],
      ['Rank','Which errors recur?', 'TraceGym selects the 10 codes that affect the most tasks. For example, 30 of 41 tasks show evidence of faulty verification (B.9).',2],
      ['Match','Where can the agent practice?', 'Each contract pairs a mistake with a better decision. TraceGym finds a solvable task where the agent faces that choice.',3],
      ['Validate','Does the error recur?', 'The reference solution must still pass. After a valid run, the judge checks whether the agent failed for the intended reason.',4]
    ],
    yield: [
      ['Build','2,110 pass the static check','Each of 10 codes gets 250 attempts. The static check rejects 390 of the 2,500 candidates.',1],
      ['Rollout','1,946 valid interactions','Infrastructure errors interrupt 164 rollouts. Only valid interactions reach the verifier.',2],
      ['Verify','438 failures','The agent succeeds in 1,508 interactions. TraceGym inspects the failures to find out which mistake the agent made.',3],
      ['Match','231 match the intended code','Re-diagnosis finds the intended code in 231 failures. In 132 of them, it is the primary code.',4],
      ['Train','225 training environments','Six matches have missing inputs or unreachable targets. The training pool contains the other 225.',4]
    ],
    results: [
      ['Data','From failures to training tasks','The 10 most widespread failure codes guide construction. All 225 training environments come from TMax-15K, a separate task pool.',1],
      ['27B','48.8% to 56.2%','TraceGym-27B gains 7.4 percentage points over its base model. Most of the gain comes from the 41 tasks that supplied failure evidence.',2],
      ['4B','17.2% to 20.2%','TraceGym-4B gains 3.0 percentage points after training on environments built from the larger model’s failures.',2],
      ['Errors','Fewer rejected answers','Finished attempts rejected by the verifier drop from 23.0% to 14.0%. Targeted codes fall more than other codes, but the gap is within noise.',3]
    ]
  };
  const plans = {
    method: {title:'Training set construction', seconds:5.8, render:drawMethod},
    yield: {title:'Construction yield', seconds:4.2, render:()=>drawFlow(false)+drawFlow(true)},
    results: {title:'Terminal-Bench results', seconds:5.7, render:()=>evidence(false)+evidence(true)+successChart()+failureChart()}
  };

  function motionFor(group) {
    const [index,from,to,kind] = group.dataset.cue.split(' ');
    const [action,delta] = kind.split(':');
    const style = group.style;
    const path = action==='follow' && group.querySelector('path');
    const length = path && path.getTotalLength();
    const phaseNumber = Number(index), start=Number(from), duration=Number(to)-start;
    if (action==='pop') {
      style.transformBox = 'fill-box';
      style.transformOrigin = 'center';
    }
    let previous, pending=false;
    return (phase,time,focusOnly)=>{
      const current = phaseNumber===phase;
      const ahead = !focusOnly && phaseNumber>phase;
      // Keep the outline of later steps in sight while the highlighted step plays.
      if (ahead!==pending) {
        if (!ahead) style.opacity=1;
        pending=ahead;
        previous=undefined;
      }
      // When a reader jumps directly to one step, leave all other data visible for context.
      const t = current ? Math.min(1,Math.max(0,(time-start)/duration)) :
        (ahead && action==='sweep' ? 0 : 1);
      if (t===previous) return;
      previous=t;
      const ease = t*t*(3-2*t);
      const out = 1-(1-t)**3;
      if (action==='rise') style.transform='scaleY('+out+')';
      if (action==='tether') style.transform='scaleX('+ease+')';
      if (action==='shift') {
        style.opacity=Math.min(1,t*4);
        style.transform='translateX('+(delta*ease)+'px)';
      }
      if (action==='sweep') style.transform='scaleX('+ease+')';
      if (action==='follow') {
        const point=path.getPointAtLength(length*ease);
        const packet=group.lastElementChild.style;
        packet.opacity=Math.min(1,9*t,9*(1-t));
        packet.transform='translate('+point.x+'px,'+point.y+'px)';
      }
      if (action==='travel') {
        style.opacity=Math.min(1,6*t,6*(1-t));
        style.transform='translateX('+(31*ease)+'px)';
      }
      if (action==='up') {
        style.opacity=Math.min(1,t*2);
        style.transform='translateY('+13*(1-out)+'px)';
      }
      if (action==='pop') {
        style.transform='scale('+(out+.12*Math.sin(Math.PI*t))+')';
        style.opacity=out;
      }
      if (ahead && action!=='sweep' && action!=='travel' && action!=='follow') style.opacity=.57;
    };
  }

  function enhance(figure) {
    const type = figure.dataset.lens;
    const {title,seconds,render} = plans[type];
    const chapters = chaptersByFigure[type];
    const last = chapters.length-1;
    const film = document.createElement('div');
    film.className='film';
    film.id='animate-'+type;
    film.setAttribute('role','region');
    film.setAttribute('aria-label',title+' animation');
    film.innerHTML = `
      <div class="transport">
        <div class="shots" role="group" aria-label="Choose a step in ${title}">
          ${chapters.map(([name])=>`<button type="button">${name}</button>`).join('')}
        </div>
      </div>
      <div class="timeline" aria-hidden="true"><div></div></div>
      <div class="frame">${render()}</div>
      <div class="director">
        <div class="lines">${chapters.map(([,heading,copy])=>`<div><strong>${heading}</strong><p>${copy}</p></div>`).join('')}</div>
        <button class="detail" type="button" aria-haspopup="dialog">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg>
          View detail
        </button>
      </div>`;
    const toggle = play.cloneNode(true);
    toggle.className='film-toggle';
    const toolbar = film.querySelector('.transport');
    toolbar.prepend(toggle);
    const full = figure.querySelector('.expand');
    const detail = film.querySelector('.detail');
    detail.hidden = !viewer.showModal;
    const frame = film.querySelector('.frame');
    frame.setAttribute('role','img');
    frame.setAttribute('aria-label', type === 'method'
      ? 'Of 30 codes, 11 describe system failures, 11 solver quality and 8 domain reasoning. TraceGym selects the 10 most widespread. Evidence covers 30 tasks for B.9, 20 each for B.10 and B.8 and 16 for B.1. Tasks come from 14,601 TMax-15K sources and undergo static, runtime and diagnostic checks.'
      : figure.querySelector('img').alt);
    const buttons = [...toolbar.querySelectorAll('.shots button')];
    const copy = [...film.querySelector('.lines').children];
    const track = film.querySelector('.timeline div');
    const topics = [...film.querySelectorAll('[data-topic]')];
    figure.prepend(film);
    const motions = [...frame.querySelectorAll('[data-cue]')].map(motionFor);
    toolbar.append(full);
    figure.classList.add('animated-figure');
    let step=-1, elapsed=0, origin=0, raf=0, focused=false;

    function setStep(n,announce=false) {
      if (n===step && !announce) return;
      step=n;
      buttons.forEach((button,i)=>{
        button.setAttribute('aria-pressed',i===step);
        copy[i].setAttribute('aria-hidden',i!==step);
      });
      topics.forEach((topic,i)=>topic.classList.toggle('current',i===step));
      detail.setAttribute('aria-label','View '+regions[type][chapters[n][3]-1][0].toLowerCase()+' in the paper figure');
      film.dataset.step=n;
      if (announce) buttons[n].setAttribute('aria-description',copy[n].innerText);
    }
    function draw() {
      const time=reduceMotion.matches ? seconds : elapsed;
      motions.forEach(renderCue=>renderCue(step,time,focused || reduceMotion.matches));
      const progress=(step+(focused?1:elapsed/seconds))/chapters.length;
      track.style.transform='scaleX('+Math.min(1,progress)+')';
    }
    function stop() {
      cancelAnimationFrame(raf);
    }
    function tick(now) {
      if (!loop.running) return;
      elapsed=Math.max(0,(now-origin)/1000);
      if (elapsed>=seconds) {
        setStep((step+1) % chapters.length);
        origin=now;
        elapsed=0;
      }
      draw();
      raf=requestAnimationFrame(tick);
    }
    function start() {
      stop();
      // Continue from a chosen chapter, including a wrap from the last to the first.
      if (focused && elapsed>=seconds) {
        setStep((step+1) % chapters.length);
        elapsed=0;
      }
      focused=false;
      origin=performance.now()-elapsed*1000;
      draw();
      raf=requestAnimationFrame(tick);
    }
    function select(index) {
      if (index<0 || index>last) return;
      loop.hold();
      stop();
      focused=true;
      setStep(index,true);
      const start=performance.now();
      function preview(now) {
        elapsed=reduceMotion.matches?seconds:Math.min(seconds,(now-start)/1000*1.45);
        if (elapsed>=3.4) elapsed=seconds;
        draw();
        if (elapsed<seconds) raf=requestAnimationFrame(preview);
      }
      preview(start);
    }
    buttons.forEach((button,i)=>button.addEventListener('click',()=>select(i)));
    film.addEventListener('keydown',e=>{
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const n = e.key==='ArrowRight'?step+1:e.key==='ArrowLeft'?step-1:
        e.key==='Home'?0:e.key==='End'?last:-1;
      if (n<0 || n>last) return;
      e.preventDefault();
      select(n);
      buttons[n].focus({preventScroll:true});
    });
    let gesture;
    frame.addEventListener('pointerdown',e=>{
      if (!e.isPrimary) return;
      gesture=[e.clientX,e.clientY];
      frame.setPointerCapture(e.pointerId);
    });
    frame.addEventListener('pointercancel',()=>gesture=null);
    frame.addEventListener('pointerup',e=>{
      if (!gesture || !e.isPrimary) return;
      const dx=e.clientX-gesture[0],dy=e.clientY-gesture[1];
      gesture=null;
      if (Math.abs(dx)>44 && Math.abs(dx)>Math.abs(dy)) select(step+(dx<0?1:-1));
    });
    detail.addEventListener('click',()=>{
      full.dataset.focus=chapters[step][3];
      full.click();
      delete full.dataset.focus;
    });
    function rest() {
      stop();
      setStep(0);
      focused=true;
      elapsed=seconds;
      draw();
      track.style.transform='scaleX(0)';
      elapsed=0;
    }
    rest();
    const loop = bindLoop(film, toggle, title+' animation', {start, pause:stop, reset:rest});
  }
  document.querySelectorAll('figure[data-lens]').forEach(enhance);
})();
