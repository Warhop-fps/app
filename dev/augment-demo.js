import { setLang, t } from '../js/core/i18n.js';

setLang('ko');
const { cardById } = await import('../js/game/horde/cards.js');

const PRESETS = {
  mixed: ['head2', 'hp3', 'adrenaline'],
  normal: ['hp1', 'head2', 'power3'],
  legend: ['chain', 'adrenaline', 'bunker']
};

const SIGILS = {
  aim: '<circle r="29"/><circle r="13"/><path d="M0-42v20m0 44v20m-42-42h20m44 0h20"/><path class="solid" d="M0-8 8 0 0 8-8 0Z"/>',
  heart: '<path class="solid" d="M0 34-31 4C-54-20-18-45 0-22 18-45 54-20 31 4Z"/><path class="cut" d="M-29 0h15l7-11L3 14l8-14h18"/>',
  burst: '<path class="solid" d="M0-40 10-14 34-27 24-5 43 4 19 12 24 34 3 21-14 40-17 16-41 10-22-5-30-27-9-18Z"/><circle class="cut" r="10"/>',
  bolt: '<path class="solid" d="M8-42-33 7h25l-6 35L33-8H6Z"/><path d="m-27-32-11 16m69 34-13 16"/>',
  shield: '<path class="solid" d="m0-37 33 12v19c0 18-14 32-33 43-19-11-33-25-33-43v-19Z"/><path class="cut" d="m0-26 23 8v12c0 13-9 24-23 32-14-8-23-19-23-32v-12Z"/><path class="cut" d="M0-12v27m-10-14h20"/>'
};
const ART = { head: 'aim', hp: 'heart', power: 'burst', adrenaline: 'bolt', chain: 'burst', bunker: 'shield' };
const TIER = { common: ['I', 'COMMON'], rare: ['II', 'RARE'], epic: ['III', 'EPIC'], legend: ['IV', 'LEGENDARY'] };

const deck = document.querySelector('#deck');
const preset = document.querySelector('#preset');
const skip = document.querySelector('#skip');
const confirm = document.querySelector('#confirm');
const status = document.querySelector('#status');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let entries = [];
let selection = null;
let phase = 'revealing';

function emblem(sigil) {
  return `<svg viewBox="0 0 200 200" aria-hidden="true"><g transform="translate(100 100)">
    <circle class="orbit" r="85"/><circle class="ticks" r="74"/><circle class="orbit" r="63"/>
    <path class="frame" d="M-46-58 0-79 46-58 70 0 46 58 0 79-46 58-70 0Z"/>
    <path class="cross" d="M-91 0H-77M77 0h14M0-91v14M0 77v14"/>
    <path class="flare" d="m-57-55 3 7 7 3-7 3-3 7-3-7-7-3 7-3Zm117 87 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/>
    <g class="sigil">${sigil}</g></g></svg>`;
}

function makeCard(card, index, start) {
  const [rank, label] = TIER[card.tier];
  const legendary = card.tier === 'legend';
  const epic = card.tier === 'epic';
  const charge = legendary ? 520 : 0;
  const flip = legendary ? 780 : epic ? 550 : 440;
  const turnAt = start + charge;
  const slot = document.createElement('div');
  slot.className = `slot ${card.tier}`;
  slot.style.setProperty('--start', `${start}ms`);
  slot.style.setProperty('--charge', `${charge}ms`);
  slot.style.setProperty('--flip', `${flip}ms`);
  // Match the front-facing snap (46%) and floor contact (72%) in the keyframes.
  slot.style.setProperty('--burst', `${turnAt + Math.round(flip * 0.46)}ms`);
  slot.style.setProperty('--impact', `${turnAt + Math.round(flip * 0.72)}ms`);
  slot.style.setProperty('--duration', `${charge + flip}ms`);
  slot.innerHTML = `
    <span class="effects" aria-hidden="true">
      <i class="beam"></i><i class="halo"></i><i class="ring"></i><i class="ring echo"></i><i class="slash"></i>
    </span>
    <span class="floor" aria-hidden="true"><i class="shadow"></i><i class="shock"></i><i class="dust"></i></span>
    <button class="card" type="button" disabled aria-pressed="false">
      <span class="lift"><span class="rotor">
        <span class="face back" aria-hidden="true">
          <span class="face-line"><span>AUGMENT // SEALED</span><span>0${index + 1}</span></span>
          <span class="art">${emblem('<path class="solid" d="M0-41 30 0 0 41-30 0Z"/><path class="cut" d="M0-19 14 0 0 19-14 0Z"/>')}</span>
          <span class="back-label">보급 봉인</span>
          <span class="face-line bottom"><span>WARHOP LAB</span><span>◆ ◆ ◆</span></span>
        </span>
        <span class="face front" aria-hidden="true">
          <span class="face-line"><span>${label} // ${rank}</span><span>0${index + 1}</span></span>
          <span class="art">${emblem(SIGILS[ART[card.family]])}</span>
          <span class="details"><span class="tier">◆ <span></span></span><strong class="name"></strong><span class="description"></span></span>
          <span class="face-line bottom"><span>HORDE AUGMENT</span><span class="slot-mark">[ ${index + 1} ]</span></span>
        </span>
      </span></span>
    </button>`;
  const button = slot.querySelector('.card');
  button.setAttribute('aria-label', '봉인된 카드');
  slot.querySelector('.tier span').textContent = t(`horde.tier.${card.tier}`);
  slot.querySelector('.name').textContent = card.name;
  slot.querySelector('.description').textContent = card.desc;
  const effects = slot.querySelector('.effects');
  const count = legendary ? 30 : epic ? 16 : 8;
  for (let i = 0; i < count; i++) {
    const spark = document.createElement('i');
    spark.className = 'spark';
    const angle = (i * 360 / count) - 90;
    const distance = (legendary ? 104 : epic ? 78 : 55) + (i * 23) % (legendary ? 100 : 50);
    spark.style.setProperty('--angle', `${angle}deg`);
    spark.style.setProperty('--distance', `${distance}px`);
    spark.style.setProperty('--lag', `${(i * 17) % 110}ms`);
    spark.style.setProperty('--life', `${460 + (i * 37) % 420}ms`);
    effects.append(spark);
  }
  const entry = { slot, button, card, end: start + charge + flip };
  button.addEventListener('click', () => choose(entry));
  slot.querySelector('.rotor').addEventListener('animationend', (event) => {
    if (event.animationName !== 'turn' || !entries.includes(entry) || phase !== 'revealing') return;
    showFace(entry);
    if (entry === entries.at(-1)) finishReveal();
  });
  return entry;
}

function showFace({ slot, button, card }) {
  slot.querySelector('.front').removeAttribute('aria-hidden');
  button.setAttribute('aria-label', `${t(`horde.tier.${card.tier}`)} ${card.name}. ${card.desc}`);
}

function finishReveal(skipped = false) {
  if (phase !== 'revealing') return;
  if (skipped) deck.classList.add('instant');
  phase = 'ready';
  for (const entry of entries) {
    showFace(entry);
    entry.button.disabled = false;
  }
  if (document.activeElement === skip) entries[0].button.focus({ preventScroll: true });
  skip.disabled = true;
  status.textContent = '카드 한 장을 선택한 뒤 확정하세요. (숫자 키 1–3)';
}

function reveal() {
  phase = 'revealing';
  selection = null;
  confirm.disabled = true;
  deck.classList.remove('instant');
  status.textContent = '왼쪽부터 카드를 공개합니다.';
  let start = 180;
  entries = PRESETS[preset.value].map((id, i) => {
    const entry = makeCard(cardById(id), i, start);
    start = entry.end + 80;
    return entry;
  });
  deck.replaceChildren(...entries.map(({ slot }) => slot));
  skip.disabled = false;
  if (motion.matches) finishReveal(true);
}

function choose(entry) {
  if (phase !== 'ready') return;
  selection = entry;
  for (const { button } of entries) button.setAttribute('aria-pressed', String(button === entry.button));
  confirm.disabled = false;
  status.textContent = `선택: ${entry.card.name}`;
}

confirm.addEventListener('click', () => {
  if (phase !== 'ready' || !selection) return;
  phase = 'confirmed';
  deck.classList.add('instant');
  for (const entry of entries) entry.button.disabled = true;
  confirm.disabled = true;
  selection.slot.classList.add('confirmed');
  status.textContent = `${selection.card.name} 증강을 확정했습니다. (테스트)`;
});

preset.addEventListener('change', reveal);
document.querySelector('#replay').addEventListener('click', reveal);
skip.addEventListener('click', () => finishReveal(true));
motion.addEventListener('change', () => { if (motion.matches) finishReveal(true); });
document.addEventListener('keydown', (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.target === preset || !/^[1-3]$/.test(event.key) || phase !== 'ready') return;
  const entry = entries[Number(event.key) - 1];
  choose(entry);
  entry.button.focus({ preventScroll: true });
});

reveal();
