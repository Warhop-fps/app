/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 증강 카드 그림 꾸미기. 카드 종류마다 문양(SVG)과 등급 색을 카드 요소에 입힌다(카드 화면과 연출 시험 페이지가 같이 쓴다).
 */
import { t } from '../core/i18n.js';

const SIGILS = {
  aim: '<circle r="29"/><circle r="13"/><path d="M0-42v20m0 44v20m-42-42h20m44 0h20"/><path class="solid" d="M0-8 8 0 0 8-8 0Z"/>',
  heart: '<path class="solid" d="M0 34-31 4C-54-20-18-45 0-22 18-45 54-20 31 4Z"/><path class="cut" d="M-29 0h15l7-11L3 14l8-14h18"/>',
  burst: '<path class="solid" d="M0-40 10-14 34-27 24-5 43 4 19 12 24 34 3 21-14 40-17 16-41 10-22-5-30-27-9-18Z"/><circle class="cut" r="10"/>',
  bolt: '<path class="solid" d="M8-42-33 7h25l-6 35L33-8H6Z"/><path d="m-27-32-11 16m69 34-13 16"/>',
  shield: '<path class="solid" d="m0-37 33 12v19c0 18-14 32-33 43-19-11-33-25-33-43v-19Z"/><path class="cut" d="m0-26 23 8v12c0 13-9 24-23 32-14-8-23-19-23-32v-12Z"/><path class="cut" d="M0-12v27m-10-14h20"/>'
};
const ART = { head: 'aim', hp: 'heart', power: 'burst', adrenaline: 'bolt', chain: 'burst', bunker: 'shield' };
const TIER = { common: ['I', 'COMMON'], rare: ['II', 'RARE'], epic: ['III', 'EPIC'], legend: ['IV', 'LEGENDARY'] };

function emblem(sigil) {
  return `<svg viewBox="0 0 200 200" aria-hidden="true"><g transform="translate(100 100)">
    <circle class="orbit" r="85"/><circle class="ticks" r="74"/><circle class="orbit" r="63"/>
    <path class="frame" d="M-46-58 0-79 46-58 70 0 46 58 0 79-46 58-70 0Z"/>
    <path class="cross" d="M-91 0H-77M77 0h14M0-91v14M0 77v14"/>
    <path class="flare" d="m-57-55 3 7 7 3-7 3-3 7-3-7-7-3 7-3Zm117 87 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/>
    <g class="sigil">${sigil || ''}</g></g></svg>`;
}

/** Mounts the same card faces and effects in the game and the preview. */
export function decorateAugmentCard(button, card, index, { start = null, pace = 1 } = {}) {
  const tier = Object.hasOwn(TIER, card.tier) ? card.tier : 'common';
  const [rank, label] = TIER[tier];
  const legendary = tier === 'legend';
  const epic = tier === 'epic';
  const sigil = Object.hasOwn(ART, card.family) ? SIGILS[ART[card.family]] : null;
  const slot = document.createElement('div');
  slot.className = `aug-slot ${tier}`;
  button.classList.add('card');
  button.setAttribute('aria-pressed', 'false');
  button.innerHTML = `
    <span class="lift"><span class="rotor">
      <span class="face back" aria-hidden="true">
        <span class="face-line"><span>AUGMENT // SEALED</span><span>0${index + 1}</span></span>
        <span class="art">${emblem('<path class="solid" d="M0-41 30 0 0 41-30 0Z"/><path class="cut" d="M0-19 14 0 0 19-14 0Z"/>')}</span>
        <span class="back-label">LOCKED</span>
        <span class="face-line bottom"><span>WARHOP</span><span>◆ ◆ ◆</span></span>
      </span>
      <span class="face front">
        <span class="face-line" aria-hidden="true"><span>${label} // ${rank}</span><span>0${index + 1}</span></span>
        <span class="art" aria-hidden="true">${emblem(sigil)}${sigil ? '' : '<span class="glyph"></span>'}</span>
        <span class="details"><span class="tier">◆ <span></span></span><strong class="name sk-cd-name"></strong><span class="description"></span>${card.owned ? '<span class="owned"></span>' : ''}</span>
        <span class="face-line bottom" aria-hidden="true"><span>HORDE AUGMENT</span><span class="slot-mark">[ ${index + 1} ]</span></span>
      </span>
    </span></span>`;
  button.querySelector('.tier span').textContent = card.tierName || t(`horde.tier.${tier}`);
  button.querySelector('.name').textContent = card.name;
  button.querySelector('.description').textContent = card.desc;
  if (!sigil) button.querySelector('.glyph').textContent = card.icon || '🃏';
  if (card.owned) button.querySelector('.owned').textContent = t('horde.pick.owned', { n: card.owned });
  slot.append(button);
  if (start === null) return { slot, end: 0 };

  const charge = Math.round((legendary ? 520 : 0) * pace);
  const flip = Math.round((legendary ? 780 : epic ? 550 : 440) * pace);
  const turnAt = start + charge;
  slot.style.setProperty('--start', `${start}ms`);
  slot.style.setProperty('--charge', `${charge}ms`);
  slot.style.setProperty('--flip', `${flip}ms`);
  // Match the front-facing snap (46%) and floor contact (72%) in the keyframes.
  slot.style.setProperty('--burst', `${turnAt + Math.round(flip * 0.46)}ms`);
  slot.style.setProperty('--impact', `${turnAt + Math.round(flip * 0.72)}ms`);
  slot.style.setProperty('--duration', `${charge + flip}ms`);
  slot.insertAdjacentHTML('afterbegin', `
    <span class="effects" aria-hidden="true">
      <i class="beam"></i><i class="halo"></i><i class="ring"></i><i class="ring echo"></i><i class="slash"></i>
    </span>
    <span class="floor" aria-hidden="true"><i class="shadow"></i><i class="shock"></i><i class="dust"></i></span>`);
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
  return { slot, end: turnAt + flip };
}
