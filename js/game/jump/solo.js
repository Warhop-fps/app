/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵 한 판(연습장 혼자). 출발 자리에 칼을 든 채 세우고, 코스 규칙(course.js)으로 시계·체크포인트·낙하·완주를 판정해
 *          점프맵 HUD와 안내에 잇는다. R = 마지막 체크포인트로, E = 처음부터, 완주 뒤에는 R·E 모두 다시 달리기. 최고 기록은 이 기기에 남는다.
 */
import { normalizeCourse, createCourseRun, recordFinish, bestOf, fmtRunTime, JUMP } from './course.js';
import { createAutopilot } from './autopilot.js';
import { createJumpHud } from '../../ui/jump.js';
import { t, loc } from '../../core/i18n.js';

const NO_EVENTS = Object.freeze([]);
/** 연습장 공용 이름(run.match): 시험 도구가 경기 메서드를 감싼다. 점프맵에는 경기가 없어 모두 빈 결과다 */
const NO_MATCH = () => ({
  tick: () => NO_EVENTS, claimHit: () => NO_EVENTS, claimExplosion: () => NO_EVENTS, setLoadout: () => NO_EVENTS,
  bombIntent: () => NO_EVENTS, respawnNow: () => NO_EVENTS, state: { phase: 'live' }
});

/**
 * @param {{ ctx, world, ui, opts, info, onRestart?: () => void }} o
 *   opts = practiceOptions 결과, info = world.loadMap 결과(모드 'ffa' · 규칙 'knife'로 불러온 맵)
 * @returns 판 객체(연습장의 run) 또는 null(맵에 jump 칸이 없다)
 */
export function startJumpRun(o) {
  const { ctx, world, ui, opts, info } = o;
  const course = normalizeCourse(info.data);
  if (!course) return null;
  const me = { id: world.localId, name: (ctx.session && ctx.session.name) || t('game.practice.me') };
  const offs = [];
  const run = createCourseRun(course);
  const hud = ui && ui.el ? createJumpHud({ root: ui.el }) : null;
  const mapTitle = `${loc(info.data, 'name')} · ${t(`game.jump.diff.${course.difficulty}`)}`;
  const touch = () => !!(ctx.input && ctx.input.touchMode);
  let disposed = false, paused = false;
  let bestMs = bestOf(course.mapId);
  let result = null;                        // 완주 결과(다시 달리기 전까지 보인다)
  let pilot = null, pilotOff = null;        // 자동 주행(시험·QA용)
  let finishes = 0;

  function place(spawn) {
    world.spawnLocal({ id: me.id, name: me.name, team: null, spawn, loadout: JUMP.LOADOUT });
    if (pilot) pilot.resync(ctx.player.state.pos);
  }
  function pushHud() {
    if (!hud) return;
    hud.set({ timeMs: run.timeMs, running: run.started && !run.finished, bestMs, checkpoint: run.checkpoint + 1, total: run.total, falls: run.falls, title: mapTitle, difficulty: course.difficulty });
  }
  /** 출발 자리에서 처음부터 */
  function restart() {
    if (disposed) return;
    run.reset();
    result = null;
    if (hud) hud.finish(null);
    world.reset();
    place(run.spawnPoint());
    if (pilot) pilot.reset();
    world.setHint(t(touch() ? 'game.jump.hintTouch' : 'game.jump.hint'));
    syncTouch();
    pushHud();
  }
  /** 마지막 체크포인트로(스스로 누른 것은 낙하로 세지 않는다) */
  function toCheckpoint() {
    if (disposed || run.finished) return;
    place(run.spawnPoint());
  }
  /** 휴대폰: 설치/해체 버튼 자리를 '처음부터'로 쓴다(누르면 input:use) */
  let touchOn = false;
  function syncTouch(force) {
    const on = force === false ? false : touch();
    if (on === touchOn) return;
    touchOn = on;
    ctx.bus.emit('touch:use', { on, label: t('game.jump.touchRestart') });
  }

  function onEvent(ev) {
    switch (ev.type) {
      case 'start':
        world.setHint('');
        break;
      case 'checkpoint':
        world.sound('loot_pick');
        if (ui) ui.hud.center(t('game.jump.cpReached', { n: ev.index + 1, total: ev.total }), 1600, { sub: loc(ev, 'name') || '', tone: 'owner' });
        break;
      case 'fall':
        place(ev.spawn);
        if (ui) ui.hud.callout(t('game.jump.fell'), 'info');
        break;
      case 'finish': {
        const rec = recordFinish(course.mapId, ev.timeMs);
        bestMs = rec.bestMs;
        finishes++;
        result = { timeMs: ev.timeMs, bestMs: rec.bestMs, prevBestMs: rec.prevBestMs, newBest: rec.newBest, falls: ev.falls, parMs: course.parMs, clears: rec.clears, touch: touch() };
        world.sound(rec.newBest ? 'round_win' : 'horde_clear');
        if (hud) hud.finish(result);
        if (ui) ui.hud.banner({ icon: '🏁', title: t(rec.newBest ? 'game.jump.newBest' : 'game.jump.clear'), sub: `${loc(info.data, 'name')} · ${fmtRunTime(ev.timeMs)}`, ms: 3200 });
        break;
      }
      default: break;
    }
  }

  offs.push(ctx.onTick((dt) => {
    if (disposed || paused || !world.localAlive) return;
    const st = ctx.player.state;
    for (const ev of run.update(st.pos, st.onGround, dt * 1000)) onEvent(ev);
    pushHud();
  }, -80));
  // R = 마지막 체크포인트로, E(휴대폰 버튼) = 처음부터. 완주한 뒤에는 둘 다 다시 달리기
  offs.push(ctx.bus.on('input:reload', () => { if (disposed || paused) return; if (run.finished) restart(); else toCheckpoint(); }));
  offs.push(ctx.bus.on('input:use', (e) => { if (disposed || paused || !e || !e.down) return; restart(); }));
  offs.push(world.on('pause', (p) => { paused = !!(p && p.paused); world.setPaused(paused); }));
  offs.push(world.on('leave', () => ctx.setScreen('menu')));

  world.setPauseOptions({ leaveLabel: t('game.jump.leave'), note: t('game.jump.pauseNote') });
  world.setScoreboard(null);
  world.setControlsEnabled(true);
  world.setRound({ mode: 'ffa', phase: 'live', timeLeftMs: null });
  restart();
  if (ui) ui.hud.center(mapTitle, 2600, { sub: t('game.jump.intro', { n: run.total }), tone: 'warn' });

  /**
   * 자동 주행(시험·QA용): 코스의 route를 따라 사람과 같은 입력으로 달린다. 플레이어 틱보다 먼저 방향과 키를 넣는다.
   * 끄면 키를 놓는다. 사람이 하는 판에서는 쓰지 않는다
   */
  function autopilot(on) {
    if (pilotOff) { pilotOff(); pilotOff = null; }
    const inp = ctx.input && ctx.input.state;
    if (!on) { pilot = null; if (inp) { inp.forward = false; inp.jump = false; } return false; }
    pilot = createAutopilot(course, () => ctx.world);
    pilot.resync(ctx.player.state.pos);
    pilotOff = ctx.onTick(() => {
      if (disposed || paused || !pilot || !world.localAlive || run.finished || !inp) { if (inp && pilot) { inp.forward = false; inp.jump = false; } return; }
      const cmd = pilot.step(ctx.player.state);
      ctx.player.state.yaw = cmd.yaw;
      inp.forward = cmd.forward;
      inp.jump = cmd.jump;
    }, -120);
    return true;
  }

  return {
    opts, info, course,
    match: NO_MATCH(), bots: [],
    get mode() { return 'jump'; },
    get phase() { return 'live'; },
    get paused() { return paused; },
    /** 달리기 상태(시험·HUD용) */
    get state() { return { started: run.started, finished: run.finished, timeMs: Math.round(run.timeMs), checkpoint: run.checkpoint, total: run.total, falls: run.falls, bestMs, finishes }; },
    get result() { return result; },
    get pilotIndex() { return pilot ? pilot.index : -1; },
    restart, toCheckpoint, autopilot,
    dispose() {
      if (disposed) return;
      disposed = true;
      autopilot(false);
      offs.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
      offs.length = 0;
      syncTouch(false);
      if (hud) hud.dispose();
      world.setHint('');
      world.setScoreboard(null);
      world.setPaused(false);
      world.setPauseOptions({});
      world.setRound({ phase: null, timeLeftMs: null });
    }
  };
}
