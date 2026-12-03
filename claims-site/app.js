{
/* ---------- config: change the placeholder name here ---------- */
const BRAND = 'ClaimOwed';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const money = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
};
async function copyText(text, msgEl){
  try{ await navigator.clipboard.writeText(text); msgEl.textContent = 'Copied.'; }
  catch(e){ msgEl.textContent = 'Your browser blocked copying. Select the text and copy it by hand.'; }
}

$$('.brand').forEach(el => el.textContent = BRAND);
document.title = BRAND + ' Concept Site';

/* ---------- router ---------- */
const views = $$('.view');
function route(){
  const want = location.hash.slice(1) || 'home';
  const name = views.some(v => v.dataset.view === want) ? want : 'home';
  views.forEach(v => v.classList.toggle('on', v.dataset.view === name));
  $$('nav.links a').forEach(a => { if(a.getAttribute('href') === '#' + name) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();

/* ---------- claim check wizard ---------- */
const panes = $$('#wiz .pane');
const stepLis = $$('#wsteps li');
let step = 0;
const back = $('#w-back'), next = $('#w-next');

const localISO = d => d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
const ago = new Date(); ago.setDate(ago.getDate() - 40);
$('#w-date').value = localISO(ago);

function showStep(i){
  step = i;
  panes.forEach((p, k) => p.classList.toggle('on', k === i));
  stepLis.forEach((li, k) => { li.classList.toggle('cur', k === i); li.classList.toggle('done', k < i); });
  back.style.visibility = i === 0 ? 'hidden' : 'visible';
  back.textContent = i === 5 ? 'Change my answers' : 'Back';
  next.textContent = i === 4 ? 'See my result' : i === 5 ? 'Start over' : 'Next';
}
showStep(0);

$('#w-files').addEventListener('change', e => {
  const f = [...e.target.files];
  $('#w-filelist').textContent = f.length ? f.length + ' file(s) ready: ' + f.map(x => x.name).join(', ') + '. In this demo, files stay on your device.' : '';
});

back.addEventListener('click', () => { if(step > 0) showStep(step === 5 ? 4 : step - 1); });
next.addEventListener('click', () => {
  if(step === 4){
    if(!$('#w-consent').checked){ $('#w-err').textContent = 'Please tick the box so your adjuster can contact you.'; return; }
    $('#w-err').textContent = '';
    renderResult(); showStep(5); return;
  }
  if(step === 5){ $('#wiz').reset(); $('#w-date').value = localISO(ago); $('#w-filelist').textContent=''; showStep(0); return; }
  showStep(step + 1);
});

const TYPE_LABEL = {hail:'hail or roof damage', wind:'hurricane or wind damage', water:'water damage', fire:'fire or smoke damage', other:'property damage'};
const STATE_NOTES = {
  TX: 'In Texas, a contractor may not act as your public adjuster on a property they repair. Keep your adjuster and your roofer separate.',
  FL: 'In Florida, public adjuster fees are capped at 10% for claims from a declared emergency and 20% otherwise.',
  NY: 'In New York, at your written direction the insurer must put your public adjuster on the check together with you.',
  CA: 'In California, any claim money a public adjuster holds must sit in a trust account and belongs to you.',
  IL: 'In Illinois, your contract may name your public adjuster as co-payee on the check. The fee is your obligation, not the insurer’s.'
};

function renderResult(){
  const v = n => $(n).value;
  const type = document.querySelector('input[name=type]:checked').value;
  const status = (document.querySelector('input[name=status]:checked') || {}).value || 'offer';
  const state = v('#w-state'), prop = v('#w-prop');
  const offer = Number(v('#w-offer')) || 0, est = Number(v('#w-est')) || 0, ded = Number(v('#w-ded')) || 0;
  const docs = new Set($$('#w-docs input:checked').map(i => i.value));
  const name = v('#w-name').trim();
  let days = null;
  if(v('#w-date')){ const [y,m,d] = v('#w-date').split('-').map(Number); days = Math.floor((new Date() - new Date(y, m-1, d)) / 864e5); }

  const owed = est ? Math.max(0, est - ded) : 0;
  const gap = est ? owed - offer : null;
  let pill, headline, big = gap != null && gap > 0 ? money(gap) : '';
  const reasons = [], steps = [];

  if(state === 'AR'){
    pill = 'We can’t represent you'; headline = 'Public adjusters aren’t permitted in Arkansas.'; big = '';
    steps.push('Contact the Arkansas Insurance Department’s consumer services for free help.', 'If the amount is large, speak with a property insurance attorney.');
  } else if(state === 'KS' && prop !== 'biz'){
    pill = 'Commercial claims only'; headline = 'In Kansas, public adjusters can only handle commercial property claims.'; big = '';
    steps.push('Contact the Kansas Insurance Department for help with a home claim.');
  } else if(status === 'notfiled'){
    pill = 'Start it right'; headline = 'You haven’t filed yet. That’s the best time to get help.';
    steps.push('Report the claim to your insurer promptly. Policies require prompt notice.', 'Photograph and video everything before cleanup, then prevent further damage (tarp, water shut-off) and keep receipts.', 'Don’t sign anything from a contractor that hands them your claim.');
  } else if(status === 'denied'){
    pill = 'Worth a second look'; headline = 'Denials are often based on a few standard reasons, and many can be challenged with the right evidence.';
    reasons.push('Paste your denial letter into the <a href="#decoder">denial decoder</a> to see which reasons they used.');
  } else if(!est){
    pill = 'We need an estimate'; headline = 'Without a repair estimate we can’t size the gap yet. Your adjuster will build a full one for you.';
  } else if(gap >= 3000 && gap / Math.max(owed, 1) >= 0.2){
    pill = 'Strong case for a review'; headline = 'The offer is ' + Math.round(100 * gap / owed) + '% below your repair estimate, after your deductible.';
  } else if(gap > 0){
    pill = 'Possible underpayment'; headline = 'There’s a gap, but it’s modest. A line-by-line review will show whether it’s worth pursuing.';
  } else {
    pill = 'Offer looks in range'; headline = 'Based on these numbers, the offer roughly matches your estimate. We’ll confirm, and tell you honestly if you don’t need us.'; big = '';
  }

  if(gap > 0 && state !== 'AR' && !(state === 'KS' && prop !== 'biz')){
    const fee = gap * 0.2;
    reasons.push('If we recover the full gap, our sample fee would be <b>' + money(fee) + '</b> (20% of the increase) and you’d receive <b>' + money(offer + gap - fee) + '</b> instead of ' + money(offer) + '. <a href="#calculator">Try other numbers.</a>');
  }
  if(type === 'hail' || type === 'wind') reasons.push('Storm claims often miss decking, drip edge, code-required underlayment and interior damage. We check all of them.');
  if(type === 'water') reasons.push('Water claims are often denied as “long-term seepage.” A plumber’s report on cause and timing is the key evidence.');
  if(type === 'fire') reasons.push('Fire claims usually need a full contents list. Start one with our <a href="#inventory">contents list builder</a>.');
  if(STATE_NOTES[state]) reasons.push(STATE_NOTES[state]);
  if(v('#w-mort') !== 'no') reasons.push('Your mortgage company will likely be named on the check and may release repair money in stages. We coordinate that with them.');
  if(prop === 'assoc') reasons.push('For association claims we work with your manager and the board’s attorney, and can present to the board.');

  if(days != null && days > 0){
    steps.push((days > 300 ? '<b>Time matters.</b> ' : '') + 'The damage happened ' + days + ' days ago. Policies set deadlines for notice, proof of loss and lawsuits; we check yours first.');
  }
  if(!docs.has('policy')) steps.push('Ask your insurer in writing for a complete copy of your policy, with all endorsements.');
  if(!docs.has('carrier') && status !== 'notfiled') steps.push('Ask your insurer in writing for a copy of their estimate and any engineer or inspection report.');
  if(!docs.has('photos')) steps.push('Take photos and video of every damaged area, wide and close up.');
  if(!docs.has('contractor') && status !== 'notfiled') steps.push('Get one written repair estimate, or let your adjuster prepare one.');

  $('#w-result').innerHTML =
    '<h2>' + (name ? esc(name.split(' ')[0]) + ', here’s' : 'Here’s') + ' your first read</h2>' +
    '<span class="pill">' + pill + '</span>' +
    (big ? '<div class="big num" style="margin:14px 0 4px;color:var(--brick)">' + big + '</div><div class="muted">possible gap between your estimate (after deductible) and what the insurer offered</div>' : '') +
    '<p style="margin-top:14px"><b>' + headline + '</b></p>' +
    (reasons.length ? '<ul>' + reasons.map(r => '<li>' + r + '</li>').join('') + '</ul>' : '') +
    (steps.length ? '<h3>What to do now</h3><ol>' + steps.map(s => '<li>' + s + '</li>').join('') + '</ol>' : '') +
    '<div class="note">A licensed public adjuster reviews your ' + TYPE_LABEL[type] + ' claim within 48 hours and calls you' + (v('#w-lang') === 'Español' ? ' in Spanish' : '') + '. <b>Demo: nothing was sent.</b> This first read is automated and isn’t a promise of any result.</div>';
}

/* ---------- calculator ---------- */
const PRESETS = [
  {n:'Hail roof', o:6800, f:19400},
  {n:'Water leak, denied', o:0, f:14000},
  {n:'Hurricane', o:42000, f:88000},
  {n:'Fire, total loss', o:210000, f:305000}
];
const cOffer = $('#c-offer'), cFinal = $('#c-final'), cOurs = $('#c-ours'), cTyp = $('#c-typ');
$('#c-presets').innerHTML = PRESETS.map((p, i) => '<button type="button" class="btn ghost sm" data-i="' + i + '">' + p.n + '</button>').join('');
$('#c-presets').addEventListener('click', e => {
  const b = e.target.closest('button'); if(!b) return;
  const p = PRESETS[b.dataset.i]; cOffer.value = p.o; cFinal.value = p.f; calc();
});
cOffer.addEventListener('input', () => { if(+cFinal.value < +cOffer.value) cFinal.value = cOffer.value; calc(); });
cFinal.addEventListener('input', () => { if(+cFinal.value < +cOffer.value) cOffer.value = cFinal.value; calc(); });
[cOurs, cTyp].forEach(el => el.addEventListener('input', calc));

function bar(label, keep, fee, total){
  const k = total ? 100 * keep / total : 0, f = total ? 100 * fee / total : 0;
  return '<div class="split"><div class="who"><span>' + label + '</span><span class="num">' + money(keep) + (fee ? ' <span class="muted" style="font-weight:500">+ ' + money(fee) + ' fee</span>' : '') + '</span></div>' +
    '<div class="track"><div class="k" style="width:' + k + '%"></div><div class="f" style="width:' + f + '%"></div></div></div>';
}
function calc(){
  const o = +cOffer.value, f = +cFinal.value;
  const ours = Math.max(0, +cOurs.value || 0) / 100, typ = Math.max(0, +cTyp.value || 0) / 100;
  const inc = f - o, ourFee = inc * ours, typFee = f * typ;
  const keepOurs = f - ourFee, keepTyp = f - typFee;
  $('#c-offer-v').textContent = money(o);
  $('#c-final-v').textContent = money(f);
  $('#c-keep').textContent = money(keepOurs);
  $('#c-delta').textContent = (keepOurs - o >= 0 ? '+' : '') + money(keepOurs - o) + ' compared with taking the first offer';
  $('#c-bars').innerHTML =
    bar('Take the first offer', o, 0, f) +
    bar('Typical adjuster, ' + Math.round(typ*100) + '% of total', keepTyp, typFee, f) +
    bar(BRAND + ', ' + Math.round(ours*100) + '% of the increase', keepOurs, ourFee, f);
  const be = ours > 0 ? f * (1 - typ / ours) : 0;
  let note;
  if(keepOurs >= keepTyp){
    note = 'You keep <b>' + money(keepOurs - keepTyp) + ' more</b> than with a typical adjuster on this claim. ';
  } else {
    note = '<b>Here a typical adjuster costs less.</b> That happens when the first offer is very low or a full denial, because then almost the whole settlement is "increase." For denials we expect to offer a lower percentage of the total, which is one of the pricing questions we’re testing. ';
  }
  if(ours > 0 && be > 0) note += 'For this settlement, our fee is lower whenever the first offer is above <b>' + money(be) + '</b>.';
  $('#c-note').innerHTML = note;
  $('#c-math').innerHTML = '<p>Increase = ' + money(f) + ' − ' + money(o) + ' = <b>' + money(inc) + '</b></p>' +
    '<p>Our fee = ' + money(inc) + ' × ' + Math.round(ours*100) + '% = <b>' + money(ourFee) + '</b>; you keep ' + money(f) + ' − ' + money(ourFee) + ' = <b>' + money(keepOurs) + '</b></p>' +
    '<p>Typical fee = ' + money(f) + ' × ' + Math.round(typ*100) + '% = <b>' + money(typFee) + '</b>; you keep <b>' + money(keepTyp) + '</b></p>' +
    '<p class="muted">Break-even offer = settlement × (1 − typical% ÷ our%). Before fees, any mortgage company on the check may hold repair funds and release them in stages.</p>';
}
cOffer.value = 6800; cFinal.value = 19400; calc();

/* ---------- denial letter decoder ---------- */
const RULES = [
  {t:'Wear and tear or age', re:/wear and tear|deteriorat\w*|\bage\b|lack of maintenance|granule loss/gi,
   m:'They say the damage came from aging, not from a sudden event like a storm. Most policies exclude gradual wear.',
   c:'Show the damage is new and storm-caused: dated photos, a hail or wind report for your address and date, and a roofer’s written opinion separating storm damage from age.',
   d:'Before-storm photos (listing photos, street-view images), weather report for the date of loss, roofer or engineer statement'},
  {t:'"Cosmetic" damage', re:/cosmetic/gi,
   m:'They accept hail hit the roof but say it only affects appearance. Some policies have a cosmetic-damage exclusion endorsement; many don’t.',
   c:'Check whether your policy actually contains a cosmetic exclusion. If not, damage is damage. If it does, show loss of function: cracked mats, exposed fiberglass, leaks.',
   d:'Full policy with endorsements, close-up photos, manufacturer specifications'},
  {t:'Repeated seepage or long-term leak', re:/repeated seepage|seepage|continuous(?:ly)? leak\w*|over a period of time|long[- ]term leak\w*/gi,
   m:'They say water leaked slowly over weeks or months, which most policies exclude, rather than suddenly.',
   c:'Prove it was sudden: a plumber’s report on the cause and when it failed, moisture readings, and when you first noticed it. Also check for "ensuing loss" language.',
   d:'Plumber or leak-detection report, failed part (keep it), moisture map, water bill history'},
  {t:'Under your deductible', re:/below (?:your|the) deductible|does not exceed (?:your|the) deductible|less than (?:your|the) deductible/gi,
   m:'Their estimate came in lower than your deductible, so they pay nothing.',
   c:'This usually means their estimate is incomplete. A full line-by-line estimate often lands well above the deductible.',
   d:'Independent contractor estimate, the insurer’s estimate to compare line by line'},
  {t:'Depreciation and actual cash value', re:/actual cash value|recoverable depreciation|depreciation|holdback/gi,
   m:'They paid the depreciated value first. With replacement-cost coverage, the withheld amount is often paid after repairs are done.',
   c:'Confirm whether your policy is replacement cost or actual cash value, check whether depreciation was applied to labor, and track the deadline to complete repairs and claim the rest.',
   d:'Declarations page, repair invoices, proof of completion'},
  {t:'Late notice', re:/not reported promptly|late notice|prompt notice|untimely/gi,
   m:'They say you reported too late. Policies require "prompt" notice.',
   c:'In many states an insurer must show the delay actually hurt its investigation. Document when you discovered the damage and why you reported when you did.',
   d:'Timeline of discovery, any earlier contact with the insurer or agent'},
  {t:'Flood or surface water', re:/flood|surface water|rising water|storm surge/gi,
   m:'Homeowners policies exclude flood. Flood is covered separately (e.g. through NFIP).',
   c:'In storms, separate what wind and wind-driven rain did (usually covered) from what rising water did. Check for a separate flood policy.',
   d:'Photos of water lines, roof and window damage, any flood policy'},
  {t:'Mold limit', re:/\bmold\b|fungi|fungus/gi,
   m:'Many policies limit mold coverage to a small amount, or cover it only when it results from a covered water loss.',
   c:'Tie the mold to a covered sudden water event, and check the exact sublimit in your policy.',
   d:'Mold assessment, water-loss timeline'},
  {t:'Prior or pre-existing damage', re:/pre-?existing|prior damage|previous damage|old damage/gi,
   m:'They say the damage was already there before this event.',
   c:'Show the condition before the loss: inspection reports, listing photos, earlier claims history (or the lack of one).',
   d:'Home inspection report, real-estate listing photos, dated photos'},
  {t:'Reservation of rights', re:/reservation of rights/gi,
   m:'They’re still handling the claim but keeping the option to deny part or all of it later. It’s a warning sign, not a denial.',
   c:'Respond carefully and in writing. This is a good point to get representation.',
   d:'All correspondence, the specific policy sections they cite'},
  {t:'Examination or recorded statement', re:/examination under oath|recorded statement/gi,
   m:'They want formal sworn or recorded testimony.',
   c:'You generally must cooperate, but prepare. Consider having a professional, or an attorney for an examination under oath, with you.',
   d:'Your timeline, receipts, prior correspondence'},
  {t:'Building code upgrades', re:/ordinance or law|building code|code upgrade/gi,
   m:'Repairs may have to meet today’s building code, which costs more than restoring what was there.',
   c:'Check for "ordinance or law" coverage on your declarations page. It’s often missed entirely.',
   d:'Declarations page, local code requirements, contractor’s code items'},
  {t:'Matching', re:/\bmatch(?:ing)?\b|uniform appearance/gi,
   m:'Whether undamaged parts must be replaced so repairs match, such as siding or flooring.',
   c:'Some states have regulations on matching. Ask the insurer in writing how it applied them.',
   d:'Photos showing the mismatch, product discontinuation evidence'}
];
const SAMPLE_LETTER = 'Dear Policyholder,\n\nWe have completed our investigation of your claim for damage reported on March 14 at 1204 Example Lane.\n\nOur inspection found that the roof shows granule loss and deterioration consistent with wear and tear and age, which is excluded under Section I, Exclusions, of your policy. The hail impacts observed are cosmetic and do not affect the function of the roofing system. Interior staining on the hallway ceiling is the result of repeated seepage or leakage of water over a period of time.\n\nDamage to the gutters and fence is covered. After applying depreciation and your deductible of $1,000, the actual cash value payment is $6,800. Recoverable depreciation may be claimed after repairs are completed.\n\nThis letter is sent under a reservation of rights. Please also note that the claim was not reported promptly as required by your policy.\n\nSincerely,\nClaims Department, Sample Mutual Insurance Company';
const dText = $('#d-text');
dText.value = SAMPLE_LETTER;
function decode(){
  const text = dText.value;
  const hits = [];
  RULES.forEach(r => {
    r.re.lastIndex = 0;
    const found = [...text.matchAll(r.re)];
    if(found.length){
      const i = found[0].index, s = Math.max(0, text.lastIndexOf('.', i) + 1), e = text.indexOf('.', i);
      hits.push({r, words: [...new Set(found.map(f => f[0].toLowerCase()))], quote: text.slice(s, e < 0 ? undefined : e + 1).trim()});
    }
  });
  if(!text.trim()){
    $('#d-sum').innerHTML = '<b>Paste a letter to begin.</b>'; $('#d-out').innerHTML = ''; return;
  }
  $('#d-sum').innerHTML = hits.length
    ? '<span class="pill">' + hits.length + ' reason' + (hits.length > 1 ? 's' : '') + ' found</span><h3 style="margin-top:10px">Send these questions to your insurer in writing</h3><ol class="small"><li>Which exact policy language supports each reason?</li><li>Please send your full estimate and any inspection, engineer or lab reports.</li><li>Please send a complete certified copy of my policy with all endorsements.</li><li>What is the deadline to dispute this decision or request appraisal?</li></ol>'
    : '<b>No common denial phrases found.</b> <span class="muted">That doesn’t mean the decision is right. A licensed adjuster reads every letter in the free review.</span>';
  $('#d-out').innerHTML = hits.map(h =>
    '<div class="finding"><h3>' + h.r.t + '</h3><q>' + esc(h.quote).replace(new RegExp('(' + h.words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|') + ')', 'gi'), '<mark>$1</mark>') + '</q>' +
    '<dl><dt>What it means</dt><dd>' + h.r.m + '</dd><dt>Often challenged by</dt><dd>' + h.r.c + '</dd><dt>Evidence that helps</dt><dd>' + h.r.d + '</dd></dl></div>').join('');
}
$('#d-go').addEventListener('click', decode);
$('#d-sample').addEventListener('click', () => { dText.value = SAMPLE_LETTER; decode(); });
$('#d-clear').addEventListener('click', () => { dText.value = ''; decode(); dText.focus(); });
decode();

/* ---------- contents inventory ---------- */
const LIFE = {'Electronics':5,'Furniture':10,'Appliances':10,'Clothing':4,'Kitchenware':8,'Bedding & linens':5,'Decor & art':20,'Tools':10,'Toys & sports':5};
$('#i-cat').innerHTML = Object.keys(LIFE).map(c => '<option>' + c + '</option>').join('');
const SAMPLE_INV = [
  ['Living room','Sectional sofa','Furniture',1,4,2400],['Living room','65-inch TV','Electronics',1,2,900],['Living room','Wool area rug','Decor & art',1,6,650],['Living room','Floor lamps','Furniture',2,3,140],
  ['Kitchen','Refrigerator','Appliances',1,5,2100],['Kitchen','Stand mixer','Kitchenware',1,3,450],['Kitchen','Dinnerware set','Kitchenware',1,8,300],
  ['Primary bedroom','King bed and mattress','Furniture',1,3,1900],['Primary bedroom','Clothing, assorted','Clothing',1,3,3500],['Office','Laptop','Electronics',1,2,1400]
].map(([room,item,cat,qty,age,cost]) => ({room,item,cat,qty,age,cost}));
const KITS = {
  'Living room': [['Sofa','Furniture',1,5,1600],['Coffee table','Furniture',1,5,350],['TV','Electronics',1,3,800],['Bookshelf and books','Furniture',1,6,600],['Curtains','Decor & art',2,4,120]],
  'Kitchen': [['Microwave','Appliances',1,4,250],['Cookware set','Kitchenware',1,5,500],['Small appliances','Kitchenware',4,3,90],['Pantry food','Kitchenware',1,0,400]],
  'Primary bedroom': [['Dresser','Furniture',1,7,900],['Nightstands','Furniture',2,7,250],['Bedding set','Bedding & linens',1,2,300],['Shoes, assorted','Clothing',1,2,800]]
};
let inv = store.get('co_inv', null) || SAMPLE_INV.map(x => ({...x}));
const undoStack = [];
function snap(){ undoStack.push(JSON.stringify(inv)); if(undoStack.length > 30) undoStack.shift(); }
const dep = r => Math.min(0.8, (r.age || 0) / (LIFE[r.cat] || 8));
function renderInv(){
  store.set('co_inv', inv);
  let rcv = 0, acv = 0;
  $('#i-table tbody').innerHTML = inv.length ? inv.map((r, i) => {
    const t = r.qty * r.cost, a = t * (1 - dep(r)); rcv += t; acv += a;
    return '<tr><td data-l="Room">' + esc(r.room) + '</td><td data-l="Item">' + esc(r.item) + '</td><td data-l="Type">' + esc(r.cat) + '</td><td class="r" data-l="Qty">' + r.qty + '</td><td class="r" data-l="Age">' + r.age + ' yr</td><td class="r" data-l="Replacement">' + money(t) + '</td><td class="r" data-l="Depreciated">' + money(a) + '</td><td data-l=""><button class="del" type="button" data-del="' + i + '" aria-label="Remove ' + esc(r.item) + '">Remove</button></td></tr>';
  }).join('') : '<tr><td colspan="8" class="muted">No items yet. Add one above or quick-add a room.</td></tr>';
  $('#i-sum').innerHTML =
    '<div><span class="muted small">Items</span><b class="num">' + inv.reduce((s, r) => s + r.qty, 0) + '</b></div>' +
    '<div><span class="muted small">Replacement cost</span><b class="num">' + money(rcv) + '</b></div>' +
    '<div><span class="muted small">Depreciated value (paid first)</span><b class="num">' + money(acv) + '</b></div>' +
    '<div><span class="muted small">Recoverable after replacing</span><b class="num" style="color:var(--brick)">' + money(rcv - acv) + '</b></div>';
}
$('#i-add').addEventListener('click', () => {
  const item = $('#i-item').value.trim(), cost = Number($('#i-cost').value);
  if(!item || !(cost > 0)){ $('#i-msg').textContent = 'Add an item name and a cost.'; return; }
  snap();
  inv.push({room: $('#i-room').value, item, cat: $('#i-cat').value, qty: Math.max(1, +$('#i-qty').value || 1), age: Math.max(0, +$('#i-age').value || 0), cost});
  $('#i-item').value = ''; $('#i-cost').value = ''; $('#i-msg').textContent = 'Added.'; renderInv(); $('#i-item').focus();
});
$('#i-table').addEventListener('click', e => {
  const b = e.target.closest('[data-del]'); if(!b) return;
  snap(); inv.splice(+b.dataset.del, 1); $('#i-msg').textContent = 'Removed. Undo is available.'; renderInv();
});
$$('[data-kit]').forEach(b => b.addEventListener('click', () => {
  snap(); const room = b.dataset.kit;
  KITS[room].forEach(([item,cat,qty,age,cost]) => inv.push({room,item,cat,qty,age,cost}));
  $('#i-msg').textContent = 'Added typical ' + room.toLowerCase() + ' items. Edit costs to match yours.'; renderInv();
}));
$('#i-undo').addEventListener('click', () => { if(!undoStack.length){ $('#i-msg').textContent = 'Nothing to undo.'; return; } inv = JSON.parse(undoStack.pop()); $('#i-msg').textContent = 'Undone.'; renderInv(); });
$('#i-reset').addEventListener('click', () => { snap(); inv = SAMPLE_INV.map(x => ({...x})); $('#i-msg').textContent = 'Reset to sample.'; renderInv(); });
$('#i-copy').addEventListener('click', () => {
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const csv = ['Room,Item,Type,Qty,Age (yrs),Cost each,Replacement total,Depreciated value'].concat(inv.map(r => [q(r.room), q(r.item), q(r.cat), r.qty, r.age, r.cost, r.qty * r.cost, Math.round(r.qty * r.cost * (1 - dep(r)))].join(','))).join('\n');
  copyText(csv, $('#i-msg'));
});
renderInv();

/* ---------- client portal (sample) ---------- */
const STAGES = ['Intake','Policy review','Inspection','Submitted','Negotiating','Settled','Paid'];
const CUR = 4;
$('#p-track').innerHTML = STAGES.map((s, i) => '<div class="' + (i < CUR ? 'd' : i === CUR ? 'c' : '') + '" title="' + s + '"></div>').join('');
$('#p-names').innerHTML = STAGES.map((s, i) => '<span class="' + (i === CUR ? 'c' : '') + '">' + s + '</span>').join('');
const LINES = [['Roof replacement, 32 squares',5400,11200],['Roof decking replacement',0,1850],['Drip edge',0,620],['Code-required underlayment',0,940],['Gutters and downspouts',1100,1450],['Hallway ceiling repair',0,780],['Fence repair',1300,1560],['Contractor overhead and profit',0,2000]];
const DED = 1000;
const ti = LINES.reduce((s, l) => s + l[1], 0), to = LINES.reduce((s, l) => s + l[2], 0);
$('#p-lines').innerHTML = LINES.map(l => '<tr' + (l[1] === 0 ? ' class="hl"' : '') + '><td data-l="Item">' + l[0] + '</td><td class="r" data-l="Insurer">' + (l[1] ? money(l[1]) : 'Missing') + '</td><td class="r" data-l="Ours">' + money(l[2]) + '</td></tr>').join('');
$('#p-tot').innerHTML = '<tr><td data-l="">Total less ' + money(DED) + ' deductible</td><td class="r" data-l="Insurer">' + money(ti - DED) + '</td><td class="r" data-l="Ours">' + money(to - DED) + '</td></tr>';
const settle = to - DED, first = ti - DED, inc = settle - first, fee = inc * 0.2;
$('#p-stmt').innerHTML = [
  ['Insurer’s check, payable to you, ' + BRAND + ' and Sample Mortgage Co.', money(settle)],
  ['Insurer’s first offer', money(first)],
  ['Increase we recovered', money(inc)],
  ['Our fee: 20% of the increase', '−' + money(fee)],
  ['Mortgage company', 'Endorses the check; may hold repair funds and release them in stages'],
  ['Paid to you', money(settle - fee)]
].map((r, i, a) => '<tr' + (i === a.length - 1 ? ' class="hl"' : '') + '><td>' + (i === a.length - 1 ? '<b>' + r[0] + '</b>' : r[0]) + '</td><td class="r" style="white-space:normal">' + (i === a.length - 1 ? '<b>' + r[1] + '</b>' : r[1]) + '</td></tr>').join('');

/* ---------- how we get paid ---------- */
const FLOW = [
  ['Insurer settles the claim','Pays the agreed amount, sample ' + money(settle)],
  ['One check, several names','Payable to you, ' + BRAND + ' and your mortgage company. Nobody can cash it alone.'],
  ['Licensed trust account','You endorse it and it’s deposited. The money legally stays yours.'],
  ['Paid out within 5 days','You get ' + money(settle - fee) + '. Our fee is ' + money(fee) + ', 20% of the increase only.']
];
$('#m-flow').innerHTML = FLOW.map((n, i) => '<div class="node"><span class="pill' + (i === 3 ? '' : ' ink') + '">' + (i + 1) + '</span><h3>' + n[0] + '</h3><p class="small">' + n[1] + '</p></div>' + (i < FLOW.length - 1 ? '<div class="arrow" aria-hidden="true"></div>' : '')).join('');
const STATES = [
  ['Texas','Contractors may not act as your public adjuster on a property they repair (Ins. Code 4102.163, upheld by the Texas Supreme Court in 2024). Referral payments are restricted (4102.160, 4102.164). One source reports a 10% fee cap.','Launch candidate. Model the increase-only fee against any cap. No contractor partnerships.'],
  ['Florida','Fees capped at 10% for declared emergencies, 20% otherwise. Adjusters may pay referral fees only to other adjusters (626.854). Citizens reportedly stopped naming adjusters on checks.','Big market, tough climate. Rely on the trust account and contract.'],
  ['New York','At the insured’s written direction, the insurer names the adjuster on the check. The adjuster can’t be payee for more than the fee.','Strong co-payee protection.'],
  ['Illinois','The contract may name the adjuster as co-payee. A 2026 bulletin addresses insurers adding adjusters without consent. The fee is the insured’s obligation, not the insurer’s.','Co-payee by contract.'],
  ['Maryland','The adjuster may be co-payee. The contract can’t require the check in the adjuster’s name only, or take the whole fee from the first of several checks.','Spread the fee across checks.'],
  ['California','Funds an adjuster holds must go into a non-interest-bearing escrow or trust account and belong to the insured.','Trust account is the standard.'],
  ['Virginia','No fee, retainer or deposit before settlement. The contract can’t require the check in the adjuster’s name only.','Matches our no-upfront-fee model.'],
  ['Kentucky','From July 2026, fees may be based only on settlement proceeds actually paid.','Compatible with fee on increase.'],
  ['Utah','Fees capped at 20% for non-catastrophic claims (2026 amendment).','Fits.'],
  ['Pennsylvania','A pending bill would cap fees at 20% standard and 10% catastrophe, and double the bond to $40,000.','Watch.'],
  ['Arkansas','Public adjusters are not permitted.','Cannot serve.'],
  ['Kansas','Public adjusters may handle commercial claims only.','Commercial only.']
];
$('#m-states').innerHTML = STATES.map(s => '<tr><td data-l="State"><b>' + s[0] + '</b></td><td data-l="Rule">' + s[1] + '</td><td data-l="Effect">' + s[2] + '</td></tr>').join('');
$('#m-qs').innerHTML = [
  'Will insurers accept an adjuster-signed estimate built with AI help (in Xactimate format) without extra friction or re-inspections?',
  'Can one licensed adjuster really carry 3 to 5 times the usual caseload if software handles documents and estimates? What breaks first?',
  'Is a fee charged only on the increase above the first offer allowed where caps are written as a percentage of the total settlement, as in Florida and possibly Texas?',
  'When does an offer count as the "first offer" baseline: the insurer’s first written estimate, or whatever was paid before the contract was signed?',
  'How do insurers react to a firm named on many checks: slower payment, more re-inspections, non-renewals?',
  'How do mortgage servicers release a public adjuster’s fee from loss-draft accounts in practice?',
  'Which partners would send us homeowners with no referral fee involved, and why?',
  'What makes a homeowner trust us over a door-knocking adjuster in the first 10 seconds?',
  'What is the smallest claim that’s worth taking, given these economics?',
  'Would you partner with, invest in or sell your adjusting firm to a company like this? What would you need to see?'
].map(q => '<li style="margin-bottom:8px">' + q + '</li>').join('');

/* ---------- partners ---------- */
const PARTNERS = [
  ['Condo associations and HOAs','One master-policy claim can be worth millions, and boards have a duty to recover it. We bring full building estimates, board presentations and a clean contract your attorney can review.'],
  ['Property managers','Handle storm season across your portfolio with one advocate: intake for every unit, a status dashboard and one point of contact.'],
  ['Commercial insurance brokers','Keep clients after a bad claim. We act as your clients’ claims advocate, including business interruption, and never sell insurance, so we never compete with you.'],
  ['Property insurance attorneys','We take the claims too small for litigation and hand you the ones that need it, with an evidence file ready. Two-way, no fees exchanged.'],
  ['Licensed public adjusters','Join or partner with us: our software and intake mean you carry more files with less paperwork. We’re also open to acquiring firms in launch states.'],
  ['Mortgage servicers','Your collateral gets rebuilt faster. We coordinate check endorsement and staged releases and give you clean documentation.']
];
$('#pt-cards').innerHTML = PARTNERS.map(p => '<div class="panel"><h3>' + p[0] + '</h3><p style="margin:0">' + p[1] + '</p></div>').join('');
$('#pt-form').addEventListener('submit', e => { e.preventDefault(); $('#pt-msg').textContent = 'Thanks. This is a demo, so nothing was sent.'; });

/* ---------- FAQ ---------- */
const FAQ = [
  ['How do I know you’re not a scam?','Check our license number on your state insurance department’s website; it’s shown on every page for each state we serve. We never knock on doors, never ask for money up front and never pressure you to sign. The first review is free, and you can walk away.'],
  ['Will my insurance company drop me or raise my rates if I hire you?','Hiring a licensed public adjuster is your legal right. Renewals and rates follow each insurer’s rules and your state’s law, which usually look at claims and risk, not at who helped you. We explain your state’s specific rules in your free review.'],
  ['What does it cost?','Nothing up front. Our fee is a percentage of the extra money we recover above the insurer’s offer, written in your contract and within your state’s limits. If we don’t increase your payment, you owe nothing.'],
  ['What if the insurer already paid me something?','You keep it. We charge only on what we recover beyond the first offer.'],
  ['Is a real person handling my claim?','Yes. A licensed adjuster is responsible for your claim from start to finish and signs every document. We use software, including AI, to read policies, organize photos and draft estimates faster. That’s how we keep fees low and move quickly.'],
  ['Why not just hire a lawyer?','Most claims are settled through documentation and negotiation, not lawsuits, and that’s what public adjusters do. If your claim needs a lawyer, we’ll tell you and help you find one.'],
  ['How long does it take?','You’ll have our free review within 48 hours. Settlement depends on the claim and the insurer; simple claims can take weeks, large losses several months. You’ll see every step in your portal.'],
  ['Do I still talk to my insurance company?','You can, but you don’t have to. Once you sign, we handle calls, inspections and paperwork and keep you updated.'],
  ['Can I cancel after signing?','Most states give you a short period to cancel a public adjuster contract after signing. Your contract states the exact period for your state.'],
  ['Do you work with my contractor?','You choose your own contractor. We share our estimate with them, but we never take money from contractors and never steer you to one.']
];
$('#faq-list').innerHTML = FAQ.map((f, i) => '<details' + (i === 0 ? ' open' : '') + '><summary>' + f[0] + '</summary><p>' + f[1] + '</p></details>').join('');

/* ---------- reviewer notes ---------- */
const nPanel = $('#n-panel'), nText = $('#n-text');
nText.value = store.get('co_notes', '');
$('#n-btn').addEventListener('click', () => { nPanel.classList.toggle('on'); if(nPanel.classList.contains('on')) nText.focus(); });
$('#n-close').addEventListener('click', () => nPanel.classList.remove('on'));
nText.addEventListener('input', () => store.set('co_notes', nText.value));
$('#n-copy').addEventListener('click', () => copyText('Feedback on ' + BRAND + ' concept\n\n' + nText.value, $('#n-msg')));
}
