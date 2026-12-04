/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 화면 글자의 한국어·영어 전환. t(key, vars)로 표의 글자를, loc(obj, 'name')으로 데이터의 짝 칸(name/nameEn)을 읽는다.
 *          three.js에 의존하지 않아 node 시험에서도 불러올 수 있다.
 */
/**
 * 사용법
 *   import { t, loc, getLang } from '../core/i18n.js';
 *   t('menu.deploy')                    // '출격' | 'Deploy'
 *   t('hud.killedBy', { name: 'Kim' })  // 표의 '{name}' 자리를 채운다
 *   t('hud.pressReload')                // 표의 '{key_reload}'는 지금 키 배치의 키 이름('R')으로 채운다
 *   loc(weapon, 'name')                 // 영어면 weapon.nameEn, 없거나 한국어면 weapon.name
 *
 * 표: js/core/lang/<영역>.js 가 `export default { 'key': ['한국어', 'English'], ... }`를 내보낸다.
 *   글자를 더할 때는 해당 영역 표에 한 줄을 넣는다. 새 영역 파일을 만들면 아래 TABLES에 한 줄 더한다.
 *   키는 '영역.이름' 모양이고, 두 말의 {자리} 이름이 같아야 한다(tests/i18n.test.mjs가 확인).
 *
 * 언어: 설정 'lang'('ko' | 'en' | '' = 자동). 자동이면 브라우저 첫 언어가 한국어일 때만 한국어, 나머지는 영어.
 *   CrazyGames 안에서는 SDK의 systemInfo.locale을 브라우저 언어 대신 쓴다(adoptLocale, main.js 부팅. 없으면 영어).
 *   SDK는 모듈을 다 불러온 뒤에 준비되므로, 불러올 때 만든 글자(터치 단추 등)는 지난번 SDK 언어(처음이면 영어)다.
 *   모듈을 불러오는 순간 저장된 설정을 읽어 언어를 정하므로, 다른 모듈이 불러올 때 만든 글자도 맞는 언어다.
 *   언어를 바꾸면 페이지를 다시 연다(ui/settings.js). 이미 그린 화면을 모두 다시 그리지 않기 위해서다.
 */
import { SETTINGS_KEY } from './settings.js';
import { actionKey } from './keybinds.js';
import { BRAND } from './brand.js';
import { currentPortal } from '../platform/detect.js';
import common from './lang/common.js';
import menu from './lang/menu.js';
import room from './lang/room.js';
import results from './lang/results.js';
import shop from './lang/shop.js';
import account from './lang/account.js';
import settings from './lang/settings.js';
import hud from './lang/hud.js';
import game from './lang/game.js';
import horde from './lang/horde.js';
import net from './lang/net.js';
import engine from './lang/engine.js';
import portal from './lang/portal.js';
import weapons from './lang/weapons.js';
import maps from './lang/maps.js';
import codex from './lang/codex.js';
import ranking from './lang/ranking.js';
import friends from './lang/friends.js';

export const LANGS = Object.freeze(['ko', 'en']);

/** 영역별 표. 같은 키가 두 영역에 있으면 뒤의 것이 이긴다(시험이 중복을 막는다) */
export const TABLES = Object.freeze({ common, menu, room, results, shop, account, settings, hud, game, horde, net, engine, portal, weapons, maps, codex, ranking, friends });

const STRINGS = Object.assign({}, ...Object.values(TABLES));

/**
 * 저장된 값과 브라우저 언어로 쓸 언어를 고른다.
 * @param {{saved?:string, languages?:string[]}} o saved = 설정 'lang', languages = navigator.languages
 * @returns {'ko'|'en'}
 */
export function detectLang({ saved, languages } = {}) {
  if (saved === 'ko' || saved === 'en') return saved;
  const first = (Array.isArray(languages) ? languages : []).find((l) => typeof l === 'string' && l) || '';
  return /^ko\b/i.test(first) ? 'ko' : 'en';
}

function savedLang() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return raw && typeof raw.lang === 'string' ? raw.lang : '';
  } catch (e) { return ''; }
}

function browserLanguages() {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages && navigator.languages.length ? [...navigator.languages] : [navigator.language];
}

/** 포털에서 SDK locale로 정한 언어를 기억하는 곳(설정의 'lang'과 따로: 사용자가 고른 것이 아니다) */
export const PORTAL_LANG_KEY = 'skalafps.portal.lang';
function storedPortalLang() {
  try { const v = localStorage.getItem(PORTAL_LANG_KEY); return v === 'ko' || v === 'en' ? v : ''; } catch (e) { return ''; }
}

/**
 * 모듈을 불러오는 순간의 언어. 포털(CrazyGames)에서는 SDK가 준비되기 전이라 브라우저 언어 대신
 * 지난번 SDK locale로 정한 언어, 처음이면 영어로 시작한다(문서: locale이 없으면 영어). 부팅 중 adoptLocale이 바로잡는다
 */
function initialLang() {
  const saved = savedLang();
  if (saved === 'ko' || saved === 'en') return saved;
  if (currentPortal()) return storedPortalLang() || 'en';
  return detectLang({ languages: browserLanguages() });
}

let lang = typeof localStorage === 'undefined' ? 'ko' : initialLang();

/** 지금 언어 */
export const getLang = () => lang;
export const isEnglish = () => lang === 'en';

/** 언어를 바꾼다(시험·페이지 시작용). 이미 그린 화면은 바뀌지 않는다 */
export function setLang(next) {
  lang = next === 'en' ? 'en' : 'ko';
  applyDocumentLang();
  return lang;
}

/**
 * 포털 SDK가 알려 준 언어(user.systemInfo.locale, 예: 'en-US')를 따른다. 설정에서 직접 고른 언어가 있으면 그것이 앞선다.
 * 부팅 중 화면을 그리기 전에 부른다(platform.init 뒤). 바뀐 언어를 돌려준다
 * @param {string} locale
 */
export function adoptLocale(locale) {
  if (typeof locale !== 'string' || !locale) return lang;
  const saved = typeof localStorage === 'undefined' ? '' : savedLang();
  if (saved === 'ko' || saved === 'en') return lang;
  const next = detectLang({ languages: [locale] });
  try { localStorage.setItem(PORTAL_LANG_KEY, next); } catch (e) { /* 저장소 없음 */ }
  return setLang(next);
}

const warned = new Set();
/**
 * {자리}를 채운다. {key_동작}(예: {key_interact})은 vars에 없으면 지금 키 배치의 키 이름으로 채운다(core/keybinds.js).
 * 그래서 키 이름이 든 안내 글자는 사용자가 키를 바꾸면 다음에 그릴 때 저절로 바뀐다
 */
const fill = (text, vars) => (vars || text.includes('{key_') ? text.replace(/\{(\w+)\}/g, (m, k) => {
  const v = vars ? vars[k] : undefined;
  if (v !== undefined && v !== null) return String(v);
  if (k.startsWith('key_')) return actionKey(k.slice(4)) || m;
  return m;
}) : text);

/**
 * 표의 글자. 없는 키는 키 그대로 돌려주고 콘솔에 한 번 알린다.
 * @param {string} key
 * @param {Object<string,*>} [vars] {자리} 값
 */
export function t(key, vars) {
  const pair = STRINGS[key];
  if (!pair) {
    if (!warned.has(key)) { warned.add(key); console.warn('[i18n] missing key', key); }
    return key;
  }
  return fill(pair[lang === 'en' ? 1 : 0], vars);
}

/** 키가 표에 있는가 */
export const hasKey = (key) => Object.prototype.hasOwnProperty.call(STRINGS, key);

/**
 * 데이터의 짝 칸을 읽는다. 영어면 obj[field + 'En'], 없으면 obj[field].
 * @param {object} obj 무기·맵·이모트 같은 데이터
 * @param {string} field 한국어 칸 이름('name', 'desc' …)
 */
export function loc(obj, field) {
  if (!obj) return '';
  if (lang === 'en') {
    const en = obj[field + 'En'];
    if (en !== undefined && en !== null && en !== '') return en;
  }
  return obj[field];
}

/** 숫자를 언어에 맞게 묶는다(1,234) */
export const fmtNum = (n) => Number(n || 0).toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR');

/** <html lang>과 문서 제목(브랜드 이름)을 지금 언어로 맞춘다 */
export function applyDocumentLang() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.title = loc(BRAND, 'name');
}
