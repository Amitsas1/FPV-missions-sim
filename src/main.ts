import * as THREE from 'three/webgpu';
import { DebugOverlay } from './core/debugOverlay';
import { FixedStep } from './core/fixedStep';
import { ScreenAwake, canFullscreen, isStandalone, toggleFullscreen } from './core/mobile';
import { Quality, effectiveQuality } from './core/quality';
import { type Settings, loadSettings, saveSettings } from './core/settings';
import { cloneConfig } from './flight/config';
import { Drone } from './game/drone';
import { isIOS } from './input/gamepad';
import { InputManager } from './input/inputManager';
import { CameraRig } from './render/cameraRig';
import { DroneMesh } from './render/droneMesh';
import { TownLook } from './render/townLook';
import { createRenderer, isTouchDevice } from './render/renderer';
import { HUNTS, HuntMode } from './huntMode';
import { RaceMode, TRACKS } from './raceMode';
import { CHASE_GAMES, ChaseMode } from './chaseMode';
import { PARCEL_GAMES, ParcelMode } from './parcelMode';
import { TAG_GAMES, TagMode } from './tagMode';
import { CalibrationWizard } from './ui/calibrationWizard';
import { Osd } from './ui/osd';
import { PropView } from './ui/propView';
import { SettingsPanel } from './ui/settingsPanel';
import { Sounds } from './ui/sound';
import { createTown } from './world/town/townScene';
import { AutoExposure, isInside } from './world/zones';

/** How long the game waits for the pictures and the light in the houses before it starts without them, ms. */
const ROOMS_WAIT = 15000;

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;

function showFatal(message: string): void {
  const el = document.createElement('div');
  el.className = 'fatal';
  el.textContent = message;
  ui.appendChild(el);
}

async function start(): Promise<void> {
  // ?webgl=1 forces the WebGL 2 backend so both paths can be tested.
  const ctx = await createRenderer(canvas, { forceWebGL: params.get('webgl') === '1' });

  const touchScreen = isTouchDevice();
  const config = cloneConfig();
  const settings = loadSettings();
  const look = new TownLook(new THREE.Scene(), ctx.renderer, touchScreen ? 4 : 8);
  // phones (and Low quality) draw the land with bigger triangles a little sooner
  const lowQuality = settings.quality === 'low' || (settings.quality === 'auto' && touchScreen);
  const level = createTown(look, { landDetail: lowQuality ? 0.8 : 1 });
  const exposure = new AutoExposure();
  const drone = new Drone(config);
  const respawn = (): void => {
    drone.reset(level.spawn, level.spawn.yaw);
    drone.battery.plugIn(); // back to the start: a fresh pack
    exposure.snap(isInside(level.zones, drone.state.p));
  };
  /** Back to just before where it crashed (or where it is now, if it didn't). */
  const continueHere = (): void => {
    input.resetSticks();
    drone.continueHere(level.world, level.spawn, level.spawn.yaw);
    physics.reset();
    exposure.snap(isInside(level.zones, drone.state.p));
    race.teleported(); // the race clock keeps running, but the jump doesn't fly through gates
    hunt.teleported(); // nor pop balloons
    tag.teleported(); // nor fly through rings
  };
  respawn();

  const mesh = new DroneMesh(lowQuality);
  level.scene.add(mesh.group);
  // (its shadow helps judge height in the chase view; hidden in FPV view)
  // missions (gate races, balloon hunts): picked in the settings panel
  const placed = (): void => {
    input.resetSticks();
    physics.reset();
    exposure.snap(isInside(level.zones, drone.state.p));
  };
  const sounds = new Sounds();
  const race = new RaceMode(level.scene, level.world, drone, placed);
  const hunt = new HuntMode(level.scene, drone, sounds, level.spawn, placed, level.world, (p) => isInside(level.zones, p));
  const tag = new TagMode(level.scene, level.world, [...level.zones, ...level.cellarWays], drone, config, sounds, level.spawn, placed, lowQuality);
  const parcels = new ParcelMode(level.deliveries, drone, sounds, config.quad.radius, level.spawn, placed);
  const chase = new ChaseMode(level.deliveries, drone, sounds, config.quad.radius, level.spawn, placed);
  const rig = new CameraRig();
  rig.world = level.world;
  const input = new InputManager(ui, () => void toggleFullscreen());
  const props = new PropView(ui); // under the OSD
  const osd = new Osd(ui);
  const physics = new FixedStep(config.physicsHz);
  const quality = new Quality(ctx.maxPixelRatio, ctx.setPixelRatio);
  const awake = new ScreenAwake();
  input.touch.setVisible(touchScreen);
  if (touchScreen) input.source = 'touch'; // so the first hint says "tap ARM", not a key
  input.touch.setFullscreenAvailable(canFullscreen());

  // ---- settings: apply, and re-apply on every change ----
  const applySettings = (s: Settings): void => {
    drone.mode = s.flightMode;
    drone.controller.airMode = s.airMode;
    drone.toughness = s.crashes;
    tag.setToughness(s.crashes);
    level.deliveries.setSpeed(s.deliverySpeed);
    drone.battery.drain = s.battery;
    input.gamepad.stickMode = s.stickMode;
    input.gamepad.throttleStyle = s.throttleStyle;
    input.touch.stickMode = s.stickMode;
    input.touch.setLayout({ size: s.stickSize, insetX: s.stickInsetX, insetY: s.stickInsetY });
    const q = effectiveQuality(s.quality, touchScreen);
    if (q !== quality.mode) quality.setMode(q);
    void look.setQuality(q);
    rig.uptilt = s.uptilt;
    rig.hFov = s.fov;
    rig.view = s.camera;
    rig.setAspect(window.innerWidth / window.innerHeight);
    osd.setHelpVisible(s.showHelp);
    sounds.enabled = s.sound;
    saveSettings(s);
  };
  const wizard = new CalibrationWizard(
    ui,
    () => input.gamepad.reloadProfiles(),
    () => panel.open(), // back to settings after the wizard
  );
  const panel = new SettingsPanel(ui, settings, applySettings, () => {
    panel.close();
    wizard.open();
  });
  panel.setMissionMenu({
    missions: [
      ...TRACKS.map((t) => ({ id: `race:${t.id}`, name: t.name, group: 'Gate race' })),
      ...HUNTS.map((h) => ({ id: `hunt:${h.id}`, name: h.name, group: 'Balloon hunt' })),
      ...PARCEL_GAMES.map((g) => ({ id: `parcel:${g.id}`, name: g.name, group: 'Grab the parcels' })),
      ...CHASE_GAMES.map((g) => ({ id: `chase:${g.id}`, name: g.name, group: 'Catch the delivery' })),
      ...TAG_GAMES.map((g) => ({ id: `tag:${g.id}`, name: g.name, group: 'Ring tag (bots below)' })),
    ],
    best: (id) => {
      const [kind, which] = id.split(':');
      return kind === 'race' ? race.bestText(which) : kind === 'hunt' ? hunt.bestText(which) : kind === 'parcel' ? parcels.bestText(which) : kind === 'chase' ? chase.bestText(which) : '';
    },
    current: () => (race.trackId ? `race:${race.trackId}` : hunt.level ? `hunt:${hunt.level}` : parcels.level ? `parcel:${parcels.level}` : chase.level ? `chase:${chase.level}` : tag.missionId),
    start: (id) => {
      const [kind, which] = id.split(':');
      // one mission at a time
      if (kind !== 'race') race.leave();
      if (kind !== 'hunt') hunt.leave();
      if (kind !== 'tag') tag.leave();
      if (kind !== 'parcel') parcels.leave();
      if (kind !== 'chase') chase.leave();
      if (kind === 'parcel') parcels.start(which === 'hard' ? 'hard' : 'easy');
      else if (kind === 'chase') chase.start(which === 'hard' ? 'hard' : 'easy');
      else if (kind === 'race') race.start(which).catch((err: unknown) => console.error(err));
      else if (kind === 'hunt') hunt.start(which === 'hard' ? 'hard' : 'easy').catch((err: unknown) => console.error(err));
      else
        tag
          .start({
            game: which === 'pass' ? 'pass' : 'trail',
            bots: settings.tagBots,
            level: settings.tagLevel,
            custom: { speed: settings.tagSpeed, agility: settings.tagAgility, aggression: settings.tagAggression, reaction: settings.tagReaction },
            crashes: settings.crashes,
          })
          .catch((err: unknown) => console.error(err));
    },
    leave: () => {
      race.leave();
      hunt.leave();
      tag.leave();
      parcels.leave();
      chase.leave();
      input.resetSticks();
      respawn();
      physics.reset();
    },
  });
  applySettings(settings);
  quality.apply();
  // wait for the textures (a few seconds at most on a phone)
  const loading = document.createElement('div');
  loading.className = 'loading';
  loading.textContent = 'Loading town…';
  ui.appendChild(loading);
  // (the houses too, as they are right by the start; on a very slow line they get their pictures and light in flight)
  const rooms = Promise.race([level.roomsReady, new Promise((r) => setTimeout(r, ROOMS_WAIT))]);
  await Promise.all([look.setQuality(quality.mode), level.terrain.ready(drone.state.p), rooms]);
  loading.remove();
  const view = params.get('view');
  if (view) {
    if (params.get('quality') === 'ultra') await look.setQuality('ultra');
    const { review } = await import('./render/villageReview');
    if (await review(view, level, look, ctx, ui)) return;
  }
  // A review shortcut is only available on the initial, disarmed launch pad.
  const launch = document.createElement('a');
  launch.className = 'village-review';
  launch.href = '?view=overview&stats';
  launch.textContent = 'Preview village';
  ui.append(launch);
  panel.setPhoneTip(phoneTip(touchScreen));

  // The overlay is on by default while the project is young; ?debug=0 hides it.
  const overlay = params.get('debug') === '0' ? null : new DebugOverlay(ui, ctx.backend, ctx.renderer);
  if (params.has('debug')) Object.assign(window, { fpv: { config, drone, mesh, rig, input, settings, look, renderer: ctx.renderer, level, race, hunt, tag, parcels, chase } });

  const onResize = (): void => {
    ctx.resize();
    rig.setAspect(window.innerWidth / window.innerHeight);
  };
  window.addEventListener('resize', onResize);
  onResize();

  const drawPos = new THREE.Vector3();
  const drawRot = new THREE.Quaternion();
  const prevRot = new THREE.Quaternion();
  let physicsMs = 0;
  let last = performance.now();

  ctx.renderer.setAnimationLoop((now: number) => {
    const frameMs = now - last;
    last = now;
    const dt = Math.min(frameMs / 1000, 0.1);

    const sticks = input.update(dt);
    panel.rates.setActive(input.source === 'radio' ? 'radio' : 'pad');
    for (const action of input.takeActions()) {
      if (wizard.isOpen) {
        if (action === 'settings') wizard.close();
        continue;
      }
      if (action === 'settings') panel.toggle();
      if (panel.isOpen) continue; // only the settings button works while paused
      if (action === 'continue') {
        continueHere();
      } else if (action === 'reset') {
        // on a mission: start it again; otherwise back to the start
        input.resetSticks();
        if (race.trackId) race.restart();
        else if (hunt.level) hunt.restart();
        else if (tag.active) tag.restart();
        else if (parcels.level) parcels.restart();
        else if (chase.level) chase.restart();
        else respawn();
        physics.reset();
      } else if (action === 'mode') {
        settings.flightMode = drone.mode === 'acro' ? 'angle' : 'acro';
        applySettings(settings);
      } else if (action === 'camera') {
        settings.camera = rig.view === 'fpv' ? 'chase' : 'fpv';
        applySettings(settings);
      } else if (action === 'hint') {
        hunt.askHint();
      } else if (action === 'help') {
        settings.showHelp = !settings.showHelp;
        applySettings(settings);
      }
    }

    // radio and keyboard/gamepad each have their own rates
    drone.controller.profile = input.source === 'radio' ? settings.radioRates : settings.padRates;
    if (panel.isOpen) panel.rates.update(sticks);
    wizard.update(dt, (id) => input.gamepad.profileFor(id) !== undefined);

    // paused while a dialog is open
    let alpha = 1;
    if (!panel.isOpen && !wizard.isOpen) {
      const t0 = performance.now();
      // the traffic waits for a drone sitting in its lane (not for one flying)
      const p = drone.state.p;
      const landed = Math.hypot(drone.state.v.x, drone.state.v.y, drone.state.v.z) < 0.5 && p.y - level.ground(p.x, p.z) < 0.5;
      level.droneDown?.(!drone.armed || drone.down || landed ? p : null);
      alpha = physics.advance(dt, (step) => {
        level.step?.(step);
        drone.step(step, sticks, sticks.arm, level.world);
        race.physicsStep(step);
        hunt.physicsStep(step);
        tag.physicsStep(step);
        parcels.physicsStep(step);
        chase.physicsStep(step);
      });
      // disarming after a crash (radio switch, Enter, A, ARM) also continues from the crash spot
      if (drone.wantsContinue) {
        continueHere();
        alpha = 1;
      }
      physicsMs = physicsMs * 0.95 + (performance.now() - t0) * 0.05;
    }

    // draw between the last two physics states so motion is smooth at any frame rate
    const s = drone.state;
    const pp = drone.prevP;
    drawPos.set(pp.x + (s.p.x - pp.x) * alpha, pp.y + (s.p.y - pp.y) * alpha, pp.z + (s.p.z - pp.z) * alpha);
    const pq = drone.prevQ;
    prevRot.set(pq.x, pq.y, pq.z, pq.w);
    drawRot.set(s.q.x, s.q.y, s.q.z, s.q.w);
    drawRot.slerpQuaternions(prevRot, drawRot, alpha);

    mesh.group.position.copy(drawPos);
    mesh.group.quaternion.copy(drawRot);
    mesh.group.visible = rig.view !== 'fpv';
    rig.update(drawPos, drawRot, dt);
    if (mesh.group.visible) mesh.update(s.motor, dt, drawPos.distanceTo(rig.camera.position));
    rig.fitNear(level.clearance(rig.camera.position));
    look.follow(drawPos, level.ground(drawPos.x, drawPos.z));
    // the camera brightens indoors and darkens outdoors, like a real FPV camera
    const indoors = isInside(level.zones, drawPos);
    ctx.renderer.toneMappingExposure = exposure.update(indoors, dt);

    level.update(rig.camera.position);
    rig.camera.updateMatrixWorld();
    const missionDt = panel.isOpen || wizard.isOpen ? 0 : dt;
    const hud =
      race.frame(missionDt, rig.camera, { line: settings.raceLine, ghost: settings.raceGhost, startHint: againHint(input) }) ??
      hunt.frame(missionDt, rig.camera, { againHint: againHint(input) }) ??
      tag.frame(missionDt, alpha, rig.camera, { againHint: againHint(input) }) ??
      parcels.frame(missionDt, rig.camera, { againHint: againHint(input) }) ??
      chase.frame(missionDt, rig.camera, { againHint: againHint(input) });
    look.render(rig.camera);
    props.draw(rig.view === 'fpv', s.motor, drone.armed, rig.uptilt, rig.hFov, dt);
    osd.update(drone, sticks, rig.view, armHint(input), crashHint(input));
    launch.hidden = drone.armed || drone.crashed || !settings.showHelp || panel.isOpen || wizard.isOpen || touchScreen ||
      Math.abs(drone.state.p.x - level.spawn.x) + Math.abs(drone.state.p.z - level.spawn.z) > 0.5;
    const onPad = input.source === 'gamepad' || input.source === 'radio';
    osd.setSticks(settings.showSticks && onPad ? sticks : null, settings.stickMode);
    osd.setRace(hud);
    // touch sticks step aside while a gamepad or radio is flying (buttons stay)
    input.touch.setSticksVisible(touchScreen && input.source !== 'gamepad' && input.source !== 'radio');
    input.touch.setHintVisible(hunt.hunting);
    awake.set(drone.armed);
    if (!panel.isOpen && !wizard.isOpen) quality.frame(frameMs);
    const pad = controllerStatus(input);
    osd.setControllerStatus(pad.text, pad.ok);
    panel.setStatus(pad.text);
    if (overlay) {
      overlay.extra = `physics ${physicsMs.toFixed(2)} ms (${physics.lastSteps} steps)\ninput ${input.source} · quality ${quality.mode} ${Math.round(quality.scale * 100)}%\n${indoors ? 'indoors' : 'outdoors'} · exposure ${exposure.value.toFixed(2)}`;
      overlay.frame(frameMs);
    }
  });
}

function phoneTip(touchScreen: boolean): string {
  if (isStandalone()) return '';
  if (isIOS()) return 'For fullscreen on iPhone or iPad: tap Share, then "Add to Home Screen", and open the game from its icon.';
  if (touchScreen && canFullscreen()) return 'Tap ⛶ (top right) for fullscreen in landscape. Or Chrome menu → "Add to Home screen" for an app icon.';
  return '';
}

function armHint(input: InputManager): string {
  if (input.source === 'gamepad') return 'A to arm';
  if (input.source === 'touch') return 'tap ARM';
  if (input.source === 'radio') {
    const p = input.gamepad.profileFor(input.gamepad.name);
    return p?.arm ? 'flip arm switch' : 'throttle down + yaw right to arm';
  }
  return 'Enter to arm';
}

/** How to carry on after a crash with the device in use. */
function crashHint(input: InputManager): string {
  if (input.source === 'gamepad') return 'B continue · hold B start';
  if (input.source === 'touch') return 'RESET continue · hold for start';
  if (input.source === 'radio') {
    const p = input.gamepad.profileFor(input.gamepad.name);
    return p?.arm ? 'flip arm switch to continue' : 'throttle down + yaw left to continue';
  }
  return 'R continue · Shift+R start';
}

/** How to start a mission again with the device in use. */
function againHint(input: InputManager): string {
  if (input.source === 'gamepad') return 'HOLD B TO GO AGAIN';
  if (input.source === 'touch') return 'HOLD RESET TO GO AGAIN';
  if (input.source === 'radio') return 'ESC → RESTART TO GO AGAIN';
  return 'SHIFT+R TO GO AGAIN';
}

function controllerStatus(input: InputManager): { text: string; ok: boolean } {
  const g = input.gamepad;
  switch (g.status) {
    case 'standard':
      return { text: `Controller connected${input.source === 'gamepad' ? ', flying' : ''}`, ok: true };
    case 'radio':
      return { text: `Radio connected${input.source === 'radio' ? ', flying' : ''}`, ok: true };
    case 'other':
      return { text: 'Radio found: press Esc, then "Calibrate radio"', ok: false };
    case 'blocked':
      return { text: 'This page is not allowed to use controllers', ok: false };
    default:
      return isIOS()
        ? { text: 'Xbox / PlayStation controller: press a button to connect', ok: false }
        : { text: 'Controller or radio: move a stick or press a button to connect', ok: false };
  }
}

start().catch((err: unknown) => {
  console.error(err);
  showFatal('Sorry, the 3D view could not start in this browser. Try the latest Chrome or Edge.');
});
