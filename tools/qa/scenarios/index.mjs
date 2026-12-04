/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 플레이 테스트 시나리오 목록. 순서대로 돈다. 시나리오는 { name, title, timeoutMs, run(t) } 모양이다.
 */
import firstRun from './first-run.mjs';
import menus from './menus.mjs';
import practice from './practice.mjs';
import bomb from './bomb.mjs';
import weapons from './weapons.mjs';
import damage from './damage.mjs';
import movement from './movement.mjs';
import props from './props.mjs';
import debug from './debug.mjs';
import multi from './multi.mjs';
import controls from './controls.mjs';
import multiPlay from './multi-play.mjs';
import robust from './robust.mjs';
import monkey from './monkey.mjs';
import gallery from './gallery.mjs';
import maps from './maps.mjs';
import drops from './drops.mjs';
import mobile from './mobile.mjs';
import mobileMenus from './mobile-menus.mjs';
import multikill from './multikill.mjs';
import swap from './swap.mjs';
import keys from './keys.mjs';
import movers from './movers.mjs';
import notice from './notice.mjs';
import zombie from './zombie.mjs';
import zombieCoop from './zombie-coop.mjs';
import feedback from './feedback.mjs';
import ranking from './ranking.mjs';
import admin from './admin.mjs';
import online from './online.mjs';
import weaponArt from './weapon-art.mjs';
import serverMatch from './server-match.mjs';
import crazygames from './crazygames.mjs';
import maplook from './maplook.mjs';
import mapload from './mapload.mjs';
import jump from './jump.mjs';
import lanes from './lanes.mjs';
import gameplay from './gameplay.mjs';
import characterArt from './character-art.mjs';
import spectate from './spectate.mjs';
import op from './op.mjs';
import medals from './medals.mjs';
import titles from './titles.mjs';
import invite from './invite.mjs';
import friends from './friends.mjs';
import party from './party.mjs';

export const SCENARIOS = [firstRun, menus, practice, bomb, swap, keys, movers, notice, feedback, ranking, admin, online, zombie, zombieCoop, weapons, damage, multikill, drops, mobile, mobileMenus, movement, props, debug, multi, controls, multiPlay, robust, monkey, gallery, maps, weaponArt, serverMatch, crazygames, maplook, mapload, jump, lanes, gameplay, characterArt, spectate, op, medals, titles, invite, friends, party];
