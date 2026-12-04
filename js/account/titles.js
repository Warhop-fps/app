/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 칭호와 훈장 목록(요청 2026-12-03). 훈장은 전적(stats)으로 저절로 열리거나 운영자가 주는(honors) 기념 표식이고,
 *          훈장마다 칭호가 하나씩 딸려 온다. 장착한 칭호 하나가 게임 화면에서 이름 앞에 '[칭호] 닉네임'으로 붙고,
 *          특별 칭호는 작은 보조 효과(예: 좀비에게 주는 피해 +10%)를 낸다. 훈장 관리·목록은 무기고의 훈장 탭이 보여 준다.
 *          three.js·DOM에 의존하지 않아 방장 시뮬레이션·게임 서버·node 시험이 그대로 쓴다. 기획은 docs/TITLES.md.
 */

/** 네트워크로 오가는 칭호 id의 최대 길이. 받는 쪽은 이 목록에 있는 id만 글자로 바꾼다(남이 보낸 글자를 그대로 보이지 않는다) */
export const TITLE_ID_MAX = 24;
/** 무기고에서 내 대표 훈장으로 걸어 둘 수 있는 개수 */
export const SHOWCASE_MAX = 3;
/** 운영자가 줄 수 있는 특별 훈장 목록(honors) 최대 길이 */
export const HONORS_MAX = 16;

/** 훈장 무리(무기고 훈장 탭의 구역 순서) */
export const MEDAL_GROUPS = Object.freeze([
  { id: 'special', label: '특별 훈장', labelEn: 'Special' },
  { id: 'battle', label: '전투', labelEn: 'Combat' },
  { id: 'zombie', label: '좀비 물량 막기', labelEn: 'Horde' },
  { id: 'service', label: '복무', labelEn: 'Service' }
]);

/** 등급: 테두리 색(무기고)과 정렬에 쓴다. special은 운영자가 주는 것 */
export const MEDAL_TIERS = Object.freeze(['bronze', 'silver', 'gold', 'special']);

const m = (o) => Object.freeze({ special: false, effect: null, ...o, img: `assets/medals/${o.id}.webp` });

/**
 * 훈장 표. stat/need: 전적(STAT_KEYS)이 need 이상이면 열린다. grant: 'admin'이면 운영자만 준다(fps_players.honors).
 * title/titleEn: 딸린 칭호(게임 화면의 [ ] 안 글자, 한글 8자 안). effect: 칭호를 장착했을 때만 켜지는 보조 효과
 *   zombieDmg = 좀비 물량 막기에서 내가 주는 모든 피해(총·칼·수류탄) +비율. 카드의 '모든 피해'(perks.dmg)에 더한다
 */
export const MEDALS = Object.freeze([
  // ── 특별(운영자가 준다) ──
  m({
    id: 'endless120', group: 'special', tier: 'special', grant: 'admin', special: true,
    name: '백이십 번째 밤', nameEn: 'The 120th Night',
    title: '불멸의 생존자', titleEn: 'Undying',
    desc: '좀비 물량 막기에서 두 시간을 버텨 120 스테이지를 돌파한 단 한 사람에게 준 훈장이다.',
    descEn: 'Awarded to the one survivor who held out for two hours and broke through stage 120 in Horde.',
    effect: Object.freeze({ zombieDmg: 0.1 }),
    effectText: '칭호 장착 중 좀비에게 주는 피해 +10%', effectTextEn: 'While equipped: +10% damage to zombies'
  }),
  // ── 전투 ──
  m({ id: 'recruit', group: 'battle', tier: 'bronze', stat: 'matches', need: 1, name: '신병 훈장', nameEn: 'Recruit Medal', title: '신병', titleEn: 'Recruit', desc: '첫 경기를 끝까지 치렀다.', descEn: 'Finished your first match.' }),
  m({ id: 'veteran', group: 'battle', tier: 'silver', stat: 'matches', need: 100, name: '백전 훈장', nameEn: 'Hundred Battles', title: '백전노장', titleEn: 'Veteran', desc: '경기 100판을 치렀다.', descEn: 'Played 100 matches.' }),
  m({ id: 'fighter', group: 'battle', tier: 'bronze', stat: 'kills', need: 100, name: '전투 훈장', nameEn: 'Combat Medal', title: '전투원', titleEn: 'Fighter', desc: '사람 적을 100명 쓰러뜨렸다.', descEn: 'Took down 100 enemy players.' }),
  m({ id: 'elite', group: 'battle', tier: 'silver', stat: 'kills', need: 1000, name: '정예 훈장', nameEn: 'Elite Medal', title: '정예 요원', titleEn: 'Elite', desc: '사람 적을 1,000명 쓰러뜨렸다.', descEn: 'Took down 1,000 enemy players.' }),
  m({ id: 'hero', group: 'battle', tier: 'gold', stat: 'kills', need: 5000, name: '영웅 훈장', nameEn: 'Hero Medal', title: '전쟁 영웅', titleEn: 'War Hero', desc: '사람 적을 5,000명 쓰러뜨렸다.', descEn: 'Took down 5,000 enemy players.' }),
  m({ id: 'headhunter', group: 'battle', tier: 'silver', stat: 'headshots', need: 100, name: '조준 훈장', nameEn: 'Marksman Medal', title: '헤드헌터', titleEn: 'Headhunter', desc: '헤드샷 100번.', descEn: '100 headshots.' }),
  m({ id: 'oneshot', group: 'battle', tier: 'gold', stat: 'headshots', need: 1000, name: '일발 훈장', nameEn: 'One-Shot Medal', title: '한 발의 미학', titleEn: 'One Shot', desc: '헤드샷 1,000번.', descEn: '1,000 headshots.' }),
  m({ id: 'victor', group: 'battle', tier: 'bronze', stat: 'wins', need: 10, name: '승리 훈장', nameEn: 'Victory Medal', title: '승리의 맛', titleEn: 'Victor', desc: '경기에서 10번 이겼다.', descEn: 'Won 10 matches.' }),
  m({ id: 'general', group: 'battle', tier: 'gold', stat: 'wins', need: 100, name: '백승 훈장', nameEn: 'Hundred Wins', title: '백승 장군', titleEn: 'Warlord', desc: '경기에서 100번 이겼다.', descEn: 'Won 100 matches.' }),
  m({ id: 'blade', group: 'battle', tier: 'bronze', stat: 'knifeKills', need: 25, name: '백병 훈장', nameEn: 'Blade Medal', title: '칼잡이', titleEn: 'Blade', desc: '칼로 25명을 쓰러뜨렸다.', descEn: 'Took down 25 players with a blade.' }),
  // ── 좀비 물량 막기 ──
  m({ id: 'zhunter', group: 'zombie', tier: 'bronze', stat: 'zombieKills', need: 1000, name: '사냥 훈장', nameEn: 'Hunter Medal', title: '좀비 사냥꾼', titleEn: 'Zombie Hunter', desc: '좀비를 1,000마리 잡았다.', descEn: 'Killed 1,000 zombies.' }),
  m({ id: 'zslayer', group: 'zombie', tier: 'silver', stat: 'zombieKills', need: 10000, name: '학살 훈장', nameEn: 'Slayer Medal', title: '좀비 학살자', titleEn: 'Zombie Slayer', desc: '좀비를 10,000마리 잡았다.', descEn: 'Killed 10,000 zombies.' }),
  m({ id: 'survivor', group: 'zombie', tier: 'bronze', stat: 'zombieBest', need: 20, name: '생존 훈장', nameEn: 'Survivor Medal', title: '생존자', titleEn: 'Survivor', desc: '20 스테이지에 닿았다.', descEn: 'Reached stage 20.' }),
  m({ id: 'lastline', group: 'zombie', tier: 'silver', stat: 'zombieBest', need: 50, name: '방어선 훈장', nameEn: 'Last Line Medal', title: '최후의 방어선', titleEn: 'Last Line', desc: '50 스테이지에 닿았다.', descEn: 'Reached stage 50.' }),
  m({ id: 'bastion', group: 'zombie', tier: 'gold', stat: 'zombieBest', need: 80, name: '방벽 훈장', nameEn: 'Bastion Medal', title: '불굴의 방벽', titleEn: 'Bastion', desc: '80 스테이지에 닿았다.', descEn: 'Reached stage 80.' }),
  m({ id: 'nightshift', group: 'zombie', tier: 'bronze', stat: 'zombieRuns', need: 50, name: '야간 근무 훈장', nameEn: 'Night Shift Medal', title: '야간 근무자', titleEn: 'Night Shift', desc: '좀비 물량 막기를 50판 했다.', descEn: 'Played 50 Horde runs.' }),
  // ── 복무(플레이 시간) ──
  m({ id: 'regular', group: 'service', tier: 'silver', stat: 'secondsPlayed', need: 36000, name: '근속 훈장', nameEn: 'Service Medal', title: '단골', titleEn: 'Regular', desc: '경기에서 10시간을 보냈다.', descEn: 'Spent 10 hours in matches.' }),
  m({ id: 'landlord', group: 'service', tier: 'gold', stat: 'secondsPlayed', need: 180000, name: '장기 근속 훈장', nameEn: 'Long Service Medal', title: '터줏대감', titleEn: 'Old Guard', desc: '경기에서 50시간을 보냈다.', descEn: 'Spent 50 hours in matches.' })
]);

const BY_ID = new Map(MEDALS.map((x) => [x.id, x]));
export const MEDAL_IDS = Object.freeze(MEDALS.map((x) => x.id));
/** 운영자만 줄 수 있는 훈장 id */
export const GRANT_IDS = Object.freeze(MEDALS.filter((x) => x.grant === 'admin').map((x) => x.id));

/** id → 훈장 | null */
export function medalById(id) {
  return typeof id === 'string' ? BY_ID.get(id) || null : null;
}

/** 운영자가 준 목록(서버 honors)을 정리: 아는 특별 훈장 id만, 중복 없이, 표 순서대로 */
export function normalizeHonors(raw) {
  const have = new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
  return GRANT_IDS.filter((id) => have.has(id)).slice(0, HONORS_MAX);
}

/** 이 훈장이 열렸는가. stats = 프로필 전적, honors = 운영자가 준 id 목록 */
export function isUnlocked(medal, stats, honors) {
  const x = typeof medal === 'string' ? medalById(medal) : medal;
  if (!x) return false;
  if (x.grant === 'admin') return Array.isArray(honors) && honors.includes(x.id);
  const n = Number(stats && stats[x.stat]);
  return Number.isFinite(n) && n >= x.need;
}

/** 열린 훈장 id 목록(표 순서) */
export function unlockedMedals(stats, honors) {
  return MEDALS.filter((x) => isUnlocked(x, stats, honors)).map((x) => x.id);
}

/**
 * 훈장마다 진행 상황: { medal, unlocked, have, need, frac }. 운영자 훈장은 have/need가 없고 frac은 0 또는 1.
 * 무기고 훈장 탭이 목록을 그릴 때 쓴다
 */
export function medalProgress(stats, honors) {
  return MEDALS.map((x) => {
    const unlocked = isUnlocked(x, stats, honors);
    if (x.grant === 'admin') return { medal: x, unlocked, have: null, need: null, frac: unlocked ? 1 : 0 };
    const have = Math.max(0, Math.floor(Number(stats && stats[x.stat]) || 0));
    return { medal: x, unlocked, have: Math.min(have, x.need), need: x.need, frac: Math.min(1, have / x.need) };
  });
}

/** 칭호 id(= 훈장 id) 정리: 모르는 값이면 '' (칭호 없음) */
export function normalizeTitleId(id) {
  return typeof id === 'string' && id.length <= TITLE_ID_MAX && BY_ID.has(id) ? id : '';
}

/** 장착할 수 있는 칭호인가(열린 훈장의 칭호만) */
export function canEquipTitle(id, stats, honors) {
  return id === '' || (normalizeTitleId(id) !== '' && isUnlocked(id, stats, honors));
}

/** 대표 훈장(무기고에 걸어 둔 것) 정리: 열린 훈장만, 중복 없이 SHOWCASE_MAX개까지 */
export function normalizeShowcase(raw, stats, honors) {
  const out = [];
  for (const id of Array.isArray(raw) ? raw : []) {
    if (out.length >= SHOWCASE_MAX) break;
    if (typeof id === 'string' && !out.includes(id) && isUnlocked(id, stats, honors)) out.push(id);
  }
  return out;
}

/** 칭호 글자(언어: 0 한국어, 1 영어). 모르는 id면 '' */
export function titleText(id, en = false) {
  const x = medalById(id);
  return x ? (en ? x.titleEn : x.title) : '';
}

/** 이름에 칭호를 붙인 화면 글자: '[칭호] 이름'. 칭호가 없으면 이름 그대로 */
export function withTitle(name, id, en = false) {
  const t = titleText(id, en);
  return t ? `[${t}] ${name}` : String(name ?? '');
}

/** 칭호의 보조 효과(장착했을 때만). 없으면 빈 객체. 값은 늘 표에 적은 값이라 남이 보낸 숫자를 믿지 않는다 */
export function titleEffect(id) {
  const x = medalById(id);
  return x && x.effect ? x.effect : {};
}

/** 좀비 물량 막기에서 이 칭호가 더하는 '모든 피해' 비율(0이면 없음) */
export function titleZombieDmg(id) {
  const v = titleEffect(id).zombieDmg;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** 계정(createAccount 결과)에 장착한 칭호 id. 계정이 없거나 칭호가 없으면 '' (세션·연습장·혼자 하는 좀비가 같이 쓴다) */
export function equippedTitle(account) {
  const lo = account && account.profile && account.profile.loadout;
  return normalizeTitleId(lo && lo.title);
}
