/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 증강 카드 등장 연출 시험 페이지의 동작. 카드 표에서 카드를 골라 ui/augment-card.js로 꾸미고 연출을 다시 돌린다.
 */
import { setLang, t } from '../js/core/i18n.js';
import { decorateAugmentCard } from '../js/ui/augment-card.js';

setLang('ko');
const { cardById } = await import('../js/game/horde/cards.js');

const PRESETS = {
  mixed: ['head2', 'hp3', 'adrenaline'],
  normal: ['hp1', 'head2', 'power3'],
  legend: ['chain', 'adrenaline', 'bunker']
};

const deck = document.querySelector('#deck');
const preset = document.querySelector('#preset');
const skip = document.querySelector('#skip');
const confirm = document.querySelector('#confirm');
const status = document.querySelector('#status');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let entries = [];
let selection = null;
let phase = 'revealing';

function makeCard(card, index, start) {
  const button = document.createElement('button');
  button.type = 'button';
  button.disabled = true;
  button.setAttribute('aria-label', '봉인된 카드');
  const { slot, end } = decorateAugmentCard(button, card, index, { start });
  const front = button.querySelector('.front');
  front.setAttribute('aria-hidden', 'true');
  const entry = { slot, button, card, front, end };
  button.addEventListener('click', () => choose(entry));
  button.querySelector('.rotor').addEventListener('animationend', (event) => {
    if (event.animationName !== 'aug-turn' || !entries.includes(entry) || phase !== 'revealing') return;
    showFace(entry);
    if (entry === entries.at(-1)) finishReveal();
  });
  return entry;
}

function showFace({ front, button, card }) {
  front.removeAttribute('aria-hidden');
  button.setAttribute('aria-label', `${t(`horde.tier.${card.tier}`)} ${card.name}. ${card.desc}`);
}

function finishReveal(skipped = false) {
  if (phase !== 'revealing') return;
  if (skipped) deck.classList.add('is-instant');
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
  deck.classList.remove('is-instant');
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
  deck.classList.add('is-instant');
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
