(() => {
  'use strict';

  // =========================================================
  // 1. CONSTANTS, SKINS & PERSISTENCE
  // =========================================================
  const WORLD_SIZE = 320;
  const HALF_WORLD = WORLD_SIZE / 2;

  const TANK_SKINS = {
    olive:    { hull: 0x4b5c3e, turret: 0x566947, accent: 0x34402a, req: 0 },
    desert:   { hull: 0xc2a36e, turret: 0xd1b37d, accent: 0x8f7447, req: 0 },
    arctic:   { hull: 0xd4dde3, turret: 0xbecad1, accent: 0x6f818c, req: 600 },
    midnight: { hull: 0x1d232b, turret: 0x262e38, accent: 0x39ff88, req: 1400 }
  };

  const SNIPER_SKINS = {
    ranger:  { coat: 0x3c5234, gear: 0x22291f, req: 0 },
    urban:   { coat: 0x58626b, gear: 0x1f252b, req: 0 },
    crimson: { coat: 0x7d2323, gear: 0x1c1c1c, req: 800 }
  };

  const state = {
    phase: 'menu', // menu | playing | paused | gameover
    mode: 'tank',  // tank | sniper
    scoping: false,
    score: 0,
    bestScore: Number(localStorage.getItem('sniper_tank_best') || 0),
    mission: 1,
    missionsCleared: 0,
    kills: 0,
    wave: 1,
    hp: 100,
    armor: 100,
    cannonMag: 12,
    cannonReserve: 24,
    cannonReload: 0,
    cannonCd: 0,
    sniperMag: 6,
    sniperReserve: 30,
    sniperReload: 0,
    sniperCd: 0,
    volume: 0.65,
    sens: 1.0,
    weather: 'clear',
    dayCycle: true,
    timeOfDay: 0.25,
    shake: 0,
    transitionAnim: 0,
    recoil: 0,
    tankSkin: 'olive',
    sniperSkin: 'ranger'
  };

  // =========================================================
  // 2. PROCEDURAL AUDIO ENGINE
  // =========================================================
  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.engineOsc = null;
      this.engineGain = null;
    }

    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = state.volume;
      this.master.connect(this.ctx.destination);

      // Continuous tank engine rumble
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 38;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 110;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.05;
      this.engineOsc.connect(lp);
      lp.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc.start();
    }

    setVolume(v) {
      state.volume = v;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
      }
    }

    updateEngine(speedRatio) {
      if (!this.ctx || !this.engineOsc) return;
      const freq = 36 + Math.abs(speedRatio) * 44;
      const vol = state.phase === 'playing' ? 0.04 + Math.abs(speedRatio) * 0.08 : 0.0;
      this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.08);
      this.engineGain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.08);
    }

    playNoise(duration, filterFreq, gainVal) {
      if (!this.ctx) return;
      const len = Math.floor(this.ctx.sampleRate * duration);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = filterFreq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.master);
      src.start();
    }

    playCannon() {
      this.playNoise(0.55, 420, 0.55);
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(110, this.ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(28, this.ctx.currentTime + 0.35);
      g.gain.setValueAtTime(0.45, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.38);
      o.connect(g);
      g.connect(this.master);
      o.start();
      o.stop(this.ctx.currentTime + 0.4);
    }

    playSniper() {
      this.playNoise(0.28, 1900, 0.38);
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(620, this.ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(110, this.ctx.currentTime + 0.14);
      g.gain.setValueAtTime(0.2, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.15);
      o.connect(g);
      g.connect(this.master);
      o.start();
      o.stop(this.ctx.currentTime + 0.16);
    }

    playExplosion() {
      this.playNoise(0.7, 300, 0.6);
    }

    playClick() {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(520, this.ctx.currentTime);
      g.gain.setValueAtTime(0.08, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.05);
      o.connect(g);
      g.connect(this.master);
      o.start();
      o.stop(this.ctx.currentTime + 0.05);
    }
  }
  const sfx = new AudioEngine();

  // =========================================================
  // 3. THREE.JS SCENE, LIGHTING & WEATHER
  // =========================================================
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8bb6d6);
  scene.fog = new THREE.FogExp2(0x8bb6d6, 0.0042);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 650);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.getElementById('game-root').appendChild(renderer.domElement);

  const hemiLight = new THREE.HemisphereLight(0xdff0ff, 0x3b4a33, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff4d9, 1.25);
  sunLight.position.set(80, 120, 60);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 360;
  const d = 135;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  scene.add(sunLight);

  // Weather Particles (Rain / Dust)
  let weatherParticles = null;
  function buildWeather(type) {
    state.weather = type;
    document.getElementById('hud-weather-label').textContent = type.toUpperCase();
    if (weatherParticles) {
      scene.remove(weatherParticles);
      weatherParticles.geometry.dispose();
      weatherParticles = null;
    }
    if (type === 'clear') return;

    const count = 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 140;
      pos[i * 3 + 1] = Math.random() * 60;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: type === 'rain' ? 0xaad4ff : 0xd9b37c,
      size: type === 'rain' ? 0.45 : 0.9,
      transparent: true,
      opacity: type === 'rain' ? 0.6 : 0.45
    });
    weatherParticles = new THREE.Points(geo, mat);
    scene.add(weatherParticles);
  }

  // =========================================================
  // 4. TERRAIN & ENVIRONMENT
  // =========================================================
  function getTerrainHeight(x, z) {
    const hill1 = Math.sin(x * 0.022) * Math.cos(z * 0.02) * 3.8;
    const hill2 = Math.sin(x * 0.055 + 1.2) * Math.sin(z * 0.048 + 0.5) * 1.4;
    const ridge = Math.cos(x * 0.011 - z * 0.013) * 2.2;
    // Slight river valley along x = -28
    const valley = -Math.exp(-Math.pow((x + 28) / 14, 2)) * 3.4;
    // Flatten spawn center slightly
    const centerDist = Math.hypot(x, z);
    const flatMask = Math.min(1, Math.max(0, (centerDist - 12) / 18));
    return (hill1 + hill2 + ridge + valley) * flatMask;
  }

  const obstacles = [];
  const destructibles = [];

  function buildEnvironment() {
    // Terrain mesh
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 96, 96);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = [];
    const cGrass = new THREE.Color(0x556b43);
    const cDirt = new THREE.Color(0x7d6b4c);
    const cHigh = new THREE.Color(0x6e755c);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      const isRoad = Math.abs(z) < 5.5 || Math.abs(x - 16) < 4.5;
      let col = cGrass.clone();
      if (isRoad) col.lerp(cDirt, 0.85);
      else if (y > 3.2) col.lerp(cHigh, 0.65);
      colors.push(col.r, col.g, col.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrain = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ vertexColors: true })
    );
    terrain.receiveShadow = true;
    scene.add(terrain);

    // Bridge over valley along main road (z = 0, x = -28)
    const bridgeDeck = new THREE.Mesh(
      new THREE.BoxGeometry(26, 1.0, 10),
      new THREE.MeshLambertMaterial({ color: 0x6b6f73 })
    );
    bridgeDeck.position.set(-28, 0.6, 0);
    bridgeDeck.receiveShadow = true;
    bridgeDeck.castShadow = true;
    scene.add(bridgeDeck);

    [-4.6, 4.6].forEach(zOff => {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(26, 1.1, 0.5),
        new THREE.MeshLambertMaterial({ color: 0x4b4f52 })
      );
      rail.position.set(-28, 1.5, zOff);
      scene.add(rail);
    });

    // Trees
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4f3825 });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x355930 });
    for (let i = 0; i < 65; i++) {
      const x = (Math.random() - 0.5) * (WORLD_SIZE - 40);
      const z = (Math.random() - 0.5) * (WORLD_SIZE - 40);
      if (Math.hypot(x, z) < 20 || Math.abs(z) < 9 || Math.abs(x - 16) < 8) continue;
      const y = getTerrainHeight(x, z);
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 3.2, 6), trunkMat);
      trunk.position.y = 1.6;
      trunk.castShadow = true;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(2.6, 6.2, 7), leafMat);
      crown.position.y = 5.4;
      crown.castShadow = true;
      tree.add(trunk, crown);
      tree.position.set(x, y, z);
      scene.add(tree);
      obstacles.push({ x, z, r: 1.5 });
    }

    // Rocks & Trench Berms
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x6f706c });
    for (let i = 0; i < 36; i++) {
      const x = (Math.random() - 0.5) * (WORLD_SIZE - 35);
      const z = (Math.random() - 0.5) * (WORLD_SIZE - 35);
      if (Math.hypot(x, z) < 20 || Math.abs(z) < 8) continue;
      const y = getTerrainHeight(x, z);
      const s = 1.4 + Math.random() * 2.2;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat);
      rock.scale.set(1.2, 0.72, 1);
      rock.position.set(x, y + s * 0.35, z);
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
      obstacles.push({ x, z, r: s * 1.1 });
    }

    // Destroyed Buildings / Outposts (Destructible cover!)
    const wallCoords = [
      [34, -30], [-65, -45], [58, 42], [-58, 55], [0, -78], [75, -10]
    ];
    wallCoords.forEach(([bx, bz]) => {
      const by = getTerrainHeight(bx, bz);
      const mat = new THREE.MeshLambertMaterial({ color: 0x857f73 });
      for (let w = 0; w < 2; w++) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(9, 4.5, 1.4), mat);
        wall.position.set(bx + w * 4.5 - 2.2, by + 2.25, bz + w * 5.2 - 2.5);
        wall.rotation.y = w * (Math.PI / 2);
        wall.castShadow = true;
        wall.receiveShadow = true;
        wall.userData = { hp: 60, maxHp: 60, radius: 4.5, destructible: true };
        scene.add(wall);
        destructibles.push(wall);
      }
    });
  }

  // =========================================================
  // 5. PLAYER TANK & VISIBLE SNIPER MODEL
  // =========================================================
  const player = {
    group: new THREE.Group(),
    hull: null,
    turretPivot: new THREE.Group(),
    gunPivot: new THREE.Group(),
    barrelMesh: null,
    sniperGroup: new THREE.Group(),
    sniperTorso: null,
    sniperRifle: null,
    treadMeshes: [],
    pos: new THREE.Vector3(0, 0, 0),
    heading: 0,
    speed: 0,
    turretYaw: 0,
    gunPitch: 0,
    sniperYaw: 0,
    sniperPitch: 0,
    radius: 3.1
  };

  function buildPlayerTank() {
    const tSkin = TANK_SKINS[state.tankSkin];
    const sSkin = SNIPER_SKINS[state.sniperSkin];

    while (player.group.children.length) player.group.remove(player.group.children[0]);
    while (player.turretPivot.children.length) player.turretPivot.remove(player.turretPivot.children[0]);
    while (player.gunPivot.children.length) player.gunPivot.remove(player.gunPivot.children[0]);
    while (player.sniperGroup.children.length) player.sniperGroup.remove(player.sniperGroup.children[0]);
    player.treadMeshes = [];

    const hullMat = new THREE.MeshStandardMaterial({ color: tSkin.hull, roughness: 0.72, metalness: 0.25 });
    const turretMat = new THREE.MeshStandardMaterial({ color: tSkin.turret, roughness: 0.65, metalness: 0.3 });
    const accentMat = new THREE.MeshStandardMaterial({ color: tSkin.accent, roughness: 0.8 });
    const trackMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.92 });

    // Main Hull
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.35, 6.2), hullMat);
    hull.position.y = 1.25;
    hull.castShadow = true;
    hull.receiveShadow = true;
    player.hull = hull;
    player.group.add(hull);

    // Sloped Front Glacis
    const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.75, 1.6), accentMat);
    glacis.position.set(0, 1.2, 3.2);
    glacis.rotation.x = 0.45;
    glacis.castShadow = true;
    player.group.add(glacis);

    // Tracks + Road Wheels
    [-2.05, 2.05].forEach(xSide => {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.05, 6.4), trackMat);
      track.position.set(xSide, 0.65, 0);
      track.castShadow = true;
      player.group.add(track);
      for (let z = -2.4; z <= 2.4; z += 1.2) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.92, 10), accentMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(xSide, 0.46, z);
        player.group.add(wheel);
        player.treadMeshes.push(wheel);
      }
    });

    // Turret
    player.turretPivot.position.set(0, 1.95, -0.2);
    const turret = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.05, 3.4), turretMat);
    turret.position.y = 0.52;
    turret.castShadow = true;
    player.turretPivot.add(turret);

    // Hatch
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.25, 12), accentMat);
    hatch.position.set(0.45, 1.12, -0.2);
    player.turretPivot.add(hatch);

    // Main Cannon Barrel
    player.gunPivot.position.set(0, 0.58, 1.6);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 5.2, 10), accentMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 2.6);
    barrel.castShadow = true;
    player.barrelMesh = barrel;
    player.gunPivot.add(barrel);

    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.62), trackMat);
    muzzleBrake.position.set(0, 0, 5.1);
    player.gunPivot.add(muzzleBrake);
    player.turretPivot.add(player.gunPivot);

    // Visible Sniper Perched on Top of Turret
    const coatMat = new THREE.MeshStandardMaterial({ color: sSkin.coat, roughness: 0.85 });
    const gearMat = new THREE.MeshStandardMaterial({ color: sSkin.gear, roughness: 0.6 });
    player.sniperGroup.position.set(0.45, 1.25, -0.2);

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.55), gearMat);
    legs.position.y = 0.22;
    player.sniperGroup.add(legs);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.85, 0.4), coatMat);
    torso.position.y = 0.82;
    torso.castShadow = true;
    player.sniperTorso = torso;
    player.sniperGroup.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), coatMat);
    head.position.set(0, 1.4, 0);
    player.sniperGroup.add(head);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), gearMat);
    helmet.position.set(0, 1.44, 0);
    player.sniperGroup.add(helmet);

    // Long Scoped Sniper Rifle
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 1.85), gearMat);
    rifle.position.set(0.22, 1.0, 0.85);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 8), trackMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0.22, 1.13, 0.55);
    player.sniperRifle = rifle;
    player.sniperGroup.add(rifle, scope);

    player.turretPivot.add(player.sniperGroup);
    player.group.add(player.turretPivot);
    scene.add(player.group);
  }

  // =========================================================
  // 6. PROJECTILES, PARTICLES & EFFECTS
  // =========================================================
  const projectiles = [];
  const particles = [];

  function spawnParticles(pos, colorHex, count, speed, life = 0.55, size = 0.35) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(size, size, size),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 })
      );
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * speed,
        Math.random() * speed * 0.9,
        (Math.random() - 0.5) * speed
      );
      scene.add(mesh);
      particles.push({ mesh, vel, life, maxLife: life });
    }
  }

  function spawnTracer(start, end, colorHex = 0xfff0aa) {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    scene.add(line);
    particles.push({ mesh: line, vel: new THREE.Vector3(), life: 0.14, maxLife: 0.14, isLine: true });
  }

  function createExplosion(pos, radius = 9) {
    sfx.playExplosion();
    spawnParticles(pos, 0xff7711, 20, 18, 0.65, 0.75);
    spawnParticles(pos, 0x333333, 12, 10, 1.0, 1.05);
    spawnParticles(pos, 0xffdd55, 8, 22, 0.35, 0.35);

    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.4, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff9922, transparent: true, opacity: 0.85 })
    );
    flash.position.copy(pos);
    scene.add(flash);
    particles.push({ mesh: flash, vel: new THREE.Vector3(), life: 0.25, maxLife: 0.25, expand: true });
  }

  function showBanner(msg) {
    const el = document.getElementById('status-banner');
    el.textContent = msg;
    el.style.opacity = 1;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = 0; }, 2200);
  }

  function triggerHitmarker(kill = false) {
    const hm = document.getElementById('hitmarker');
    hm.style.opacity = 1;
    hm.querySelectorAll('span').forEach(s => { s.style.background = kill ? '#ff4a4a' : '#ffffff'; });
    clearTimeout(hm._t);
    hm._t = setTimeout(() => { hm.style.opacity = 0; }, 120);
  }

  // =========================================================
  // 7. ENEMIES & MISSION PROGRESSION
  // =========================================================
  const enemies = [];

  function spawnEnemy(type, x, z) {
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    let hp = 40, speed = 0, radius = 2.0, fireInterval = 2.6, points = 120, range = 95;

    if (type === 'tank') {
      hp = 120; speed = 5.5; radius = 3.2; fireInterval = 3.0; points = 320; range = 110;
      const body = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.3, 5.4), new THREE.MeshStandardMaterial({ color: 0x6e3630 }));
      body.position.y = 1.1; body.castShadow = true;
      const tur = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.95, 2.8), new THREE.MeshStandardMaterial({ color: 0x522622 }));
      tur.position.y = 2.1;
      const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x222222 }));
      brl.rotation.x = Math.PI / 2; brl.position.set(0, 2.1, 2.5);
      group.add(body, tur, brl);
    } else if (type === 'vehicle') {
      hp = 65; speed = 9.5; radius = 2.4; fireInterval = 1.8; points = 200; range = 88;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.4, 4.0), new THREE.MeshStandardMaterial({ color: 0x805d38 }));
      body.position.y = 0.9; body.castShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 1.8), new THREE.MeshStandardMaterial({ color: 0x4a3822 }));
      cab.position.set(0, 1.8, -0.3);
      group.add(body, cab);
    } else if (type === 'infantry') {
      hp = 24; speed = 3.8; radius = 1.0; fireInterval = 2.2; points = 100; range = 68;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.15, 0.45), new THREE.MeshStandardMaterial({ color: 0x9c3b3b }));
      body.position.y = 0.85; body.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), new THREE.MeshStandardMaterial({ color: 0xd9b596 }));
      head.position.y = 1.68;
      group.add(body, head);
    } else if (type === 'sniper') {
      hp = 20; speed = 0; radius = 1.1; fireInterval = 3.4; points = 180; range = 145;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.25, 0.5), new THREE.MeshStandardMaterial({ color: 0x402a2a }));
      body.position.y = 0.9; body.castShadow = true;
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff3b3b }));
      glint.position.set(0, 1.8, 0.45);
      group.add(body, glint);
    } else if (type === 'bunker') {
      hp = 220; speed = 0; radius = 5.2; fireInterval = 3.8; points = 450; range = 120;
      const base = new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.0, 8.5), new THREE.MeshLambertMaterial({ color: 0x5c534c }));
      base.position.y = 2.0; base.castShadow = true;
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.2, 5.5, 0.2), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      flag.position.set(0, 5.2, 0);
      const banner = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 0.15), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
      banner.position.set(1.3, 7.2, 0);
      group.add(base, flag, banner);
    }

    group.position.set(x, y, z);
    scene.add(group);

    enemies.push({
      type, group, hp, maxHp: hp, speed, radius, points, range,
      fireCd: 1.5 + Math.random() * fireInterval,
      fireInterval,
      alerted: false,
      patrolOrigin: new THREE.Vector3(x, y, z),
      patrolAngle: Math.random() * Math.PI * 2
    });
  }

  function clearEnemies() {
    while (enemies.length) {
      scene.remove(enemies.pop().group);
    }
  }

  function startMission(num) {
    state.mission = num;
    state.wave = num;
    clearEnemies();

    const objEl = document.getElementById('hud-objective');
    document.getElementById('hud-mission-num').textContent = String(num).padStart(2, '0');
    document.getElementById('hud-wave').textContent = num;

    if (num === 1) {
      objEl.textContent = 'CLEAR SNIPERS & INFANTRY PATROL';
      spawnEnemy('sniper', 45, -55);
      spawnEnemy('sniper', -48, -60);
      spawnEnemy('infantry', 22, -36);
      spawnEnemy('infantry', 14, -42);
      spawnEnemy('infantry', -24, -40);
      spawnEnemy('vehicle', 52, -18);
    } else if (num === 2) {
      objEl.textContent = 'DESTROY ENEMY ARMORED COLUMN';
      spawnEnemy('tank', 60, -50);
      spawnEnemy('tank', -62, 30);
      spawnEnemy('vehicle', 25, -75);
      spawnEnemy('vehicle', -40, -70);
      spawnEnemy('sniper', 72, 18);
      spawnEnemy('infantry', 10, 58);
    } else {
      objEl.textContent = 'BREACH COMMAND BUNKERS & DEFEND';
      spawnEnemy('bunker', 78, -68);
      spawnEnemy('bunker', -78, -68);
      const extraTanks = Math.min(4, num - 1);
      for (let i = 0; i < extraTanks; i++) {
        const a = (Math.PI * 2 * i) / extraTanks;
        spawnEnemy('tank', Math.cos(a) * 85, Math.sin(a) * 85);
      }
      spawnEnemy('sniper', 0, -98);
      spawnEnemy('vehicle', 55, 65);
    }

    // Top up ammo slightly each mission
    state.cannonReserve = Math.min(36, state.cannonReserve + 12);
    state.sniperReserve = Math.min(48, state.sniperReserve + 12);
    showBanner(`MISSION ${num} STARTED`);
  }

  // =========================================================
  // 8. INPUT, CONTROLS & MODE SWITCHING
  // =========================================================
  const keys = {};
  let pointerLocked = false;
  let lastMouseX = 0, lastMouseY = 0;

  window.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (state.phase !== 'playing') {
      if ((e.code === 'Escape' || e.code === 'KeyP') && state.phase === 'paused') {
        resumeGame();
      }
      return;
    }
    if (e.code === 'KeyE') toggleMode();
    if (e.code === 'KeyR') triggerReload();
    if (e.code === 'Escape' || e.code === 'KeyP') pauseGame();
  });

  window.addEventListener('keyup', e => {
    keys[e.code] = false;
  });

  renderer.domElement.addEventListener('click', () => {
    if (state.phase === 'playing' && !pointerLocked && renderer.domElement.requestPointerLock) {
      renderer.domElement.requestPointerLock();
    }
  });

  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === renderer.domElement;
  });

  window.addEventListener('mousemove', e => {
    if (state.phase !== 'playing') return;
    let dx = 0, dy = 0;
    if (pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (lastMouseX || lastMouseY) {
      dx = e.clientX - lastMouseX;
      dy = e.clientY - lastMouseY;
    }
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;

    const sensFactor = (state.scoping ? 0.00095 : 0.0026) * state.sens;
    if (state.mode === 'tank') {
      player.turretYaw -= dx * sensFactor;
      player.gunPitch = Math.max(-0.18, Math.min(0.45, player.gunPitch - dy * sensFactor));
    } else {
      player.sniperYaw -= dx * sensFactor;
      player.sniperPitch = Math.max(-0.45, Math.min(0.62, player.sniperPitch - dy * sensFactor));
    }
  });

  window.addEventListener('mousedown', e => {
    if (state.phase !== 'playing') return;
    if (e.button === 0) {
      if (state.mode === 'tank') fireCannon();
      else fireSniper();
    } else if (e.button === 2 && state.mode === 'sniper') {
      state.scoping = true;
      document.getElementById('scope-overlay').classList.add('active');
    }
  });

  window.addEventListener('mouseup', e => {
    if (e.button === 2) {
      state.scoping = false;
      document.getElementById('scope-overlay').classList.remove('active');
    }
  });

  window.addEventListener('contextmenu', e => e.preventDefault());

  function toggleMode() {
    sfx.playClick();
    state.scoping = false;
    document.getElementById('scope-overlay').classList.remove('active');
    state.mode = state.mode === 'tank' ? 'sniper' : 'tank';
    state.transitionAnim = 1.0;

    if (state.mode === 'sniper') {
      player.sniperYaw = player.turretYaw;
      player.sniperPitch = player.gunPitch * 0.5;
    }

    const flash = document.getElementById('transition-flash');
    flash.style.opacity = 1;
    setTimeout(() => { flash.style.opacity = 0; }, 140);

    const badge = document.getElementById('hud-mode-badge');
    badge.textContent = state.mode === 'tank' ? 'TANK MODE' : 'SNIPER MODE';
    badge.className = state.mode === 'tank' ? 'mode-tank' : 'mode-sniper';

    const ch = document.getElementById('crosshair');
    ch.className = state.mode === 'tank' ? 'tank-crosshair' : 'sniper-crosshair';
  }

  function triggerReload() {
    if (state.mode === 'tank') {
      if (state.cannonReload <= 0 && state.cannonMag < 12 && state.cannonReserve > 0) {
        state.cannonReload = 1.8;
        showBanner('RELOADING CANNON...');
      }
    } else {
      if (state.sniperReload <= 0 && state.sniperMag < 6 && state.sniperReserve > 0) {
        state.sniperReload = 1.35;
        showBanner('RELOADING SNIPER...');
      }
    }
  }

  // =========================================================
  // 9. WEAPONS & COMBAT
  // =========================================================
  function fireCannon() {
    if (state.cannonCd > 0 || state.cannonReload > 0) return;
    if (state.cannonMag <= 0) { triggerReload(); return; }

    state.cannonMag--;
    state.cannonCd = 1.15;
    state.recoil = 1.0;
    state.shake = Math.max(state.shake, 0.9);
    sfx.playCannon();

    const dir = new THREE.Vector3(0, 0, 1);
    const euler = new THREE.Euler(-player.gunPitch, player.heading + player.turretYaw, 0, 'YXZ');
    dir.applyEuler(euler).normalize();

    const muzzlePos = new THREE.Vector3();
    player.barrelMesh.getWorldPosition(muzzlePos);
    muzzlePos.addScaledVector(dir, 2.8);
    spawnParticles(muzzlePos, 0xffaa33, 8, 10, 0.22, 0.45);

    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd154 })
    );
    shell.position.copy(muzzlePos);
    scene.add(shell);

    projectiles.push({
      mesh: shell,
      vel: dir.multiplyScalar(135),
      fromPlayer: true,
      isShell: true,
      damage: 110,
      life: 4.0
    });
  }

  function fireSniper() {
    if (state.sniperCd > 0 || state.sniperReload > 0) return;
    if (state.sniperMag <= 0) { triggerReload(); return; }

    state.sniperMag--;
    state.sniperCd = 0.62;
    state.shake = Math.max(state.shake, 0.28);
    sfx.playSniper();

    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);

    const start = new THREE.Vector3();
    player.sniperRifle.getWorldPosition(start);

    const targets = enemies.map(e => e.group);
    const hits = ray.intersectObjects(targets, true);
    let endPoint = ray.ray.origin.clone().addScaledVector(ray.ray.direction, 220);

    if (hits.length > 0) {
      const hitObj = hits[0].object;
      endPoint = hits[0].point;
      let enemy = enemies.find(e => e.group === hitObj || e.group.children.includes(hitObj));
      if (enemy) {
        const isLight = enemy.type === 'infantry' || enemy.type === 'sniper';
        const dmg = isLight ? 75 : 32;
        damageEnemy(enemy, dmg, endPoint);
      }
      spawnParticles(endPoint, 0xffdd88, 6, 8, 0.25, 0.2);
    } else {
      spawnParticles(endPoint, 0xaaaaaa, 4, 5, 0.2, 0.2);
    }
    spawnTracer(start, endPoint, 0xffe484);
  }

  function damageEnemy(enemy, amount, hitPos) {
    enemy.hp -= amount;
    enemy.alerted = true;
    const killed = enemy.hp <= 0;
    triggerHitmarker(killed);

    if (killed) {
      createExplosion(enemy.group.position, enemy.type === 'bunker' ? 14 : 8);
      scene.remove(enemy.group);
      const idx = enemies.indexOf(enemy);
      if (idx !== -1) enemies.splice(idx, 1);

      state.score += enemy.points;
      state.kills++;
      if (state.score > state.bestScore) {
        state.bestScore = state.score;
        localStorage.setItem('sniper_tank_best', state.bestScore);
      }
      showBanner(`${enemy.type.toUpperCase()} DESTROYED +${enemy.points}`);

      if (enemies.length === 0) {
        state.missionsCleared++;
        setTimeout(() => {
          if (state.phase === 'playing') startMission(state.mission + 1);
        }, 1200);
      }
    } else if (hitPos) {
      spawnParticles(hitPos, 0xffaa33, 4, 7, 0.25, 0.25);
    }
  }

  function applyPlayerDamage(amount) {
    if (state.phase !== 'playing') return;
    const flash = document.getElementById('damage-flash');
    flash.style.opacity = 1;
    setTimeout(() => { flash.style.opacity = 0; }, 160);
    state.shake = Math.max(state.shake, 0.65);

    if (state.armor > 0) {
      const absorbed = Math.min(state.armor, amount * 0.7);
      state.armor = Math.max(0, state.armor - absorbed);
      state.hp = Math.max(0, state.hp - (amount - absorbed));
    } else {
      state.hp = Math.max(0, state.hp - amount);
    }

    if (state.hp <= 0) {
      endGame();
    }
  }

  // =========================================================
  // 10. SIMULATION UPDATE LOOP
  // =========================================================
  const clock = new THREE.Clock();

  function update(dt) {
    if (state.phase !== 'playing') {
      // Gentle menu orbit camera
      if (state.phase === 'menu') {
        const t = performance.now() * 0.00025;
        camera.position.set(Math.sin(t) * 16, 6.5, Math.cos(t) * 16);
        camera.lookAt(0, 2.2, 0);
      }
      return;
    }

    // Day/Night Cycle
    if (state.dayCycle) {
      state.timeOfDay = (state.timeOfDay + dt * 0.004) % 1;
      const sunAngle = state.timeOfDay * Math.PI * 2;
      const elev = Math.sin(sunAngle);
      sunLight.position.set(Math.cos(sunAngle) * 120, Math.max(12, elev * 140), 70);
      const dayAmt = Math.max(0, elev);
      const skyColor = new THREE.Color(0x0c1424).lerp(new THREE.Color(0x8bb6d6), dayAmt);
      if (elev > -0.1 && elev < 0.25) skyColor.lerp(new THREE.Color(0xd9804c), 0.35);
      scene.background = skyColor;
      scene.fog.color.copy(skyColor);
      sunLight.intensity = 0.25 + dayAmt * 1.1;
      hemiLight.intensity = 0.3 + dayAmt * 0.65;
      document.getElementById('hud-time-label').textContent =
        elev > 0.25 ? 'DAY' : (elev > -0.1 ? 'DUSK' : 'NIGHT');
    }

    // Weather animation
    if (weatherParticles) {
      const pAttr = weatherParticles.geometry.attributes.position;
      for (let i = 0; i < pAttr.count; i++) {
        let y = pAttr.getY(i) - (state.weather === 'rain' ? 42 : 4) * dt;
        let x = pAttr.getX(i) + (state.weather === 'dust' ? 14 : 0) * dt;
        if (y < -4) y = 55;
        if (x > 70) x = -70;
        pAttr.setY(i, y);
        pAttr.setX(i, x);
      }
      pAttr.needsUpdate = true;
      weatherParticles.position.set(player.pos.x, player.pos.y, player.pos.z);
    }

    // Reload timers & cooldowns
    if (state.cannonCd > 0) state.cannonCd -= dt;
    if (state.sniperCd > 0) state.sniperCd -= dt;
    if (state.cannonReload > 0) {
      state.cannonReload -= dt;
      if (state.cannonReload <= 0) {
        const take = Math.min(12 - state.cannonMag, state.cannonReserve);
        state.cannonMag += take;
        state.cannonReserve -= take;
      }
    }
    if (state.sniperReload > 0) {
      state.sniperReload -= dt;
      if (state.sniperReload <= 0) {
        const take = Math.min(6 - state.sniperMag, state.sniperReserve);
        state.sniperMag += take;
        state.sniperReserve -= take;
      }
    }

    // Tank movement (keeps moving or braking in both modes!)
    const accel = 18;
    const maxFwd = 22;
    const maxRev = -11;
    const braking = !!keys['Space'];

    if (braking) {
      player.speed *= Math.max(0, 1 - dt * 5.2);
    } else if (keys['KeyW']) {
      player.speed = Math.min(maxFwd, player.speed + accel * dt);
    } else if (keys['KeyS']) {
      player.speed = Math.max(maxRev, player.speed - accel * dt);
    } else {
      player.speed *= Math.max(0, 1 - dt * 1.9);
    }

    if (keys['KeyA']) player.heading += 1.25 * dt;
    if (keys['KeyD']) player.heading -= 1.25 * dt;

    const fwdX = Math.sin(player.heading);
    const fwdZ = Math.cos(player.heading);
    let nextX = player.pos.x + fwdX * player.speed * dt;
    let nextZ = player.pos.z + fwdZ * player.speed * dt;

    // World bounds clamp
    const bound = HALF_WORLD - 12;
    nextX = Math.max(-bound, Math.min(bound, nextX));
    nextZ = Math.max(-bound, Math.min(bound, nextZ));

    // Obstacle collisions
    let blocked = false;
    for (const ob of obstacles) {
      if (Math.hypot(nextX - ob.x, nextZ - ob.z) < ob.r + player.radius) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      player.pos.x = nextX;
      player.pos.z = nextZ;
    } else {
      player.speed *= -0.25;
    }

    const groundY = getTerrainHeight(player.pos.x, player.pos.z);
    player.pos.y = groundY;
    player.group.position.copy(player.pos);
    player.group.rotation.y = player.heading;

    // Animated wheels/tracks
    player.treadMeshes.forEach(w => { w.rotation.x += player.speed * dt * 1.4; });

    // Turret & Barrel rotation
    player.turretPivot.rotation.y = player.turretYaw;
    player.gunPivot.rotation.x = -player.gunPitch;

    // Recoil spring
    state.recoil = Math.max(0, state.recoil - dt * 3.8);
    player.barrelMesh.position.z = 2.6 - state.recoil * 0.75;

    // Sniper visible animation
    state.transitionAnim = Math.max(0, state.transitionAnim - dt * 4.5);
    player.sniperGroup.rotation.y = (state.mode === 'sniper' ? player.sniperYaw - player.turretYaw : 0);
    player.sniperTorso.rotation.x = state.mode === 'sniper' ? 0.14 : -0.05;
    player.sniperRifle.rotation.x = state.mode === 'sniper' ? -player.sniperPitch : 0.28;

    // Camera positioning
    const targetFov = (state.mode === 'sniper' && state.scoping) ? 16 : (state.mode === 'sniper' ? 48 : 62);
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 14);
    camera.updateProjectionMatrix();

    state.shake = Math.max(0, state.shake - dt * 3.2);
    const shakeX = (Math.random() - 0.5) * state.shake * 0.45;
    const shakeY = (Math.random() - 0.5) * state.shake * 0.45;

    if (state.mode === 'tank') {
      const camYaw = player.heading + player.turretYaw;
      const desiredPos = new THREE.Vector3(
        player.pos.x - Math.sin(camYaw) * 14 + shakeX,
        player.pos.y + 7.2 + shakeY,
        player.pos.z - Math.cos(camYaw) * 14
      );
      camera.position.lerp(desiredPos, Math.min(1, dt * 11));
      const lookAt = new THREE.Vector3(
        player.pos.x + Math.sin(camYaw) * 28,
        player.pos.y + 2.5 + player.gunPitch * 18,
        player.pos.z + Math.cos(camYaw) * 28
      );
      camera.lookAt(lookAt);
    } else {
      const sWorld = new THREE.Vector3();
      player.sniperGroup.getWorldPosition(sWorld);
      const aimYaw = player.heading + player.sniperYaw;
      const camOffset = state.scoping ? 0.2 : -1.8;
      camera.position.set(
        sWorld.x + Math.sin(aimYaw) * camOffset + shakeX,
        sWorld.y + 1.55 + shakeY,
        sWorld.z + Math.cos(aimYaw) * camOffset
      );
      const lookAt = new THREE.Vector3(
        camera.position.x + Math.sin(aimYaw) * 60,
        camera.position.y + Math.sin(player.sniperPitch) * 60,
        camera.position.z + Math.cos(aimYaw) * 60
      );
      camera.lookAt(lookAt);

      // Update rangefinder
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hits = ray.intersectObjects(enemies.map(e => e.group), true);
      document.getElementById('scope-range').textContent =
        hits.length ? `RNG: ${Math.round(hits[0].distance)} m` : 'RNG: --- m';
    }

    // Update Projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.life -= dt;
      if (p.isShell) p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);

      const gY = getTerrainHeight(p.mesh.position.x, p.mesh.position.z);
      let hit = p.mesh.position.y <= gY || p.life <= 0;

      if (p.fromPlayer) {
        for (const enemy of enemies) {
          if (p.mesh.position.distanceTo(enemy.group.position.clone().add(new THREE.Vector3(0, 1.5, 0))) < enemy.radius + 1.2) {
            hit = true;
            damageEnemy(enemy, p.damage, p.mesh.position);
            break;
          }
        }
        // Splash damage on destructibles
        if (hit && p.isShell) {
          createExplosion(p.mesh.position, 10);
          for (const enemy of [...enemies]) {
            const dist = p.mesh.position.distanceTo(enemy.group.position);
            if (dist < 11) {
              damageEnemy(enemy, Math.round((1 - dist / 11) * 75), null);
            }
          }
          for (let dIdx = destructibles.length - 1; dIdx >= 0; dIdx--) {
            const w = destructibles[dIdx];
            if (p.mesh.position.distanceTo(w.position) < 9.5) {
              w.userData.hp -= 50;
              if (w.userData.hp <= 0) {
                spawnParticles(w.position, 0x857f73, 12, 12, 0.7, 0.8);
                scene.remove(w);
                destructibles.splice(dIdx, 1);
              }
            }
          }
        }
      } else {
        if (p.mesh.position.distanceTo(player.pos.clone().add(new THREE.Vector3(0, 1.4, 0))) < player.radius) {
          hit = true;
          applyPlayerDamage(p.damage);
        }
      }

      if (hit) {
        scene.remove(p.mesh);
        projectiles.splice(i, 1);
      }
    }

    // Update Enemy AI
    for (const enemy of enemies) {
      const toPlayer = player.pos.clone().sub(enemy.group.position);
      const dist = toPlayer.length();
      if (dist < enemy.range) enemy.alerted = true;

      if (enemy.speed > 0) {
        if (enemy.alerted && dist > 32) {
          const dir = toPlayer.clone().normalize();
          enemy.group.position.x += dir.x * enemy.speed * dt;
          enemy.group.position.z += dir.z * enemy.speed * dt;
          enemy.group.rotation.y = Math.atan2(dir.x, dir.z);
        } else {
          enemy.patrolAngle += dt * 0.4;
          const tx = enemy.patrolOrigin.x + Math.cos(enemy.patrolAngle) * 18;
          const tz = enemy.patrolOrigin.z + Math.sin(enemy.patrolAngle) * 18;
          const dx = tx - enemy.group.position.x;
          const dz = tz - enemy.group.position.z;
          const len = Math.hypot(dx, dz) || 1;
          enemy.group.position.x += (dx / len) * (enemy.speed * 0.6) * dt;
          enemy.group.position.z += (dz / len) * (enemy.speed * 0.6) * dt;
          enemy.group.rotation.y = Math.atan2(dx, dz);
        }
        enemy.group.position.y = getTerrainHeight(enemy.group.position.x, enemy.group.position.z);
      } else {
        enemy.group.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
      }

      // Enemy firing
      if (enemy.alerted && dist < enemy.range) {
        enemy.fireCd -= dt;
        if (enemy.fireCd <= 0) {
          enemy.fireCd = enemy.fireInterval * (0.85 + Math.random() * 0.35);
          const start = enemy.group.position.clone().add(new THREE.Vector3(0, 2.0, 0));
          const aim = player.pos.clone().add(new THREE.Vector3(0, 1.4, 0)).sub(start).normalize();
          const eShell = new THREE.Mesh(
            new THREE.SphereGeometry(0.24, 6, 6),
            new THREE.MeshBasicMaterial({ color: 0xff4a4a })
          );
          eShell.position.copy(start);
          scene.add(eShell);
          projectiles.push({
            mesh: eShell,
            vel: aim.multiplyScalar(enemy.type === 'sniper' ? 120 : 62),
            fromPlayer: false,
            isShell: false,
            damage: enemy.type === 'tank' ? 16 : (enemy.type === 'sniper' ? 14 : 7),
            life: 3.5
          });
          spawnParticles(start, 0xff5533, 3, 5, 0.2, 0.25);
        }
      }
    }

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        scene.remove(pt.mesh);
        particles.splice(i, 1);
        continue;
      }
      if (!pt.isLine) {
        pt.mesh.position.addScaledVector(pt.vel, dt);
        pt.vel.y -= 14 * dt;
      }
      if (pt.expand) {
        const s = 1 + (1 - pt.life / pt.maxLife) * 3.2;
        pt.mesh.scale.set(s, s, s);
      }
      pt.mesh.material.opacity = pt.life / pt.maxLife;
    }

    sfx.updateEngine(player.speed / maxFwd);
    updateHUD();
    drawMinimap();
  }

  // =========================================================
  // 11. HUD & MINIMAP
  // =========================================================
  function updateHUD() {
    document.getElementById('bar-hp').style.width = `${state.hp}%`;
    document.getElementById('txt-hp').textContent = Math.round(state.hp);
    document.getElementById('bar-armor').style.width = `${state.armor}%`;
    document.getElementById('txt-armor').textContent = Math.round(state.armor);
    document.getElementById('hud-speed').textContent = Math.abs(Math.round(player.speed * 2.8));
    document.getElementById('hud-brake').textContent = keys['Space'] ? 'BRAKE' : 'DRIVE';
    document.getElementById('hud-score').textContent = state.score;
    document.getElementById('hud-enemies-left').textContent = enemies.length;
    document.getElementById('hud-cannon-ammo').textContent = state.cannonMag;
    document.getElementById('hud-sniper-ammo').textContent = state.sniperMag;
    document.querySelector('#hud-cannon-ammo + small').textContent = `/${state.cannonReserve}`;
    document.querySelector('#hud-sniper-ammo + small').textContent = `/${state.sniperReserve}`;

    const cPct = state.cannonReload > 0 ? (1 - state.cannonReload / 1.8) * 100 : (1 - state.cannonCd / 1.15) * 100;
    const sPct = state.sniperReload > 0 ? (1 - state.sniperReload / 1.35) * 100 : (1 - state.sniperCd / 0.62) * 100;
    document.getElementById('bar-cannon-cd').style.width = `${Math.max(0, Math.min(100, cPct))}%`;
    document.getElementById('bar-sniper-cd').style.width = `${Math.max(0, Math.min(100, sPct))}%`;
  }

  const mmCanvas = document.getElementById('minimap');
  const mmCtx = mmCanvas.getContext('2d');

  function drawMinimap() {
    mmCtx.clearRect(0, 0, 144, 144);
    mmCtx.strokeStyle = 'rgba(144, 224, 111, 0.25)';
    mmCtx.beginPath();
    mmCtx.arc(72, 72, 34, 0, Math.PI * 2);
    mmCtx.arc(72, 72, 68, 0, Math.PI * 2);
    mmCtx.moveTo(72, 0); mmCtx.lineTo(72, 144);
    mmCtx.moveTo(0, 72); mmCtx.lineTo(144, 72);
    mmCtx.stroke();

    const scale = 68 / 120;
    for (const enemy of enemies) {
      const dx = enemy.group.position.x - player.pos.x;
      const dz = enemy.group.position.z - player.pos.z;
      const yaw = player.heading + (state.mode === 'sniper' ? player.sniperYaw : player.turretYaw);
      const rx = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * scale;
      const rz = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * scale;
      if (Math.hypot(rx, rz) < 67) {
        mmCtx.fillStyle = enemy.type === 'bunker' ? '#ff9922' : '#ff4040';
        mmCtx.beginPath();
        mmCtx.arc(72 - rx, 72 - rz, enemy.type === 'bunker' ? 4.5 : 3, 0, Math.PI * 2);
        mmCtx.fill();
      }
    }

    // Player chevron
    mmCtx.fillStyle = '#90e06f';
    mmCtx.beginPath();
    mmCtx.moveTo(72, 66);
    mmCtx.lineTo(67, 77);
    mmCtx.lineTo(77, 77);
    mmCtx.closePath();
    mmCtx.fill();
  }

  // =========================================================
  // 12. MENUS, SETTINGS & BOOTSTRAP
  // =========================================================
  function syncUnlocks() {
    document.getElementById('menu-best-score').textContent = state.bestScore;
    ['tank-skin-select', 'sniper-skin-select'].forEach(id => {
      const sel = document.getElementById(id);
      Array.from(sel.options).forEach(opt => {
        const req = Number(opt.dataset.req || 0);
        opt.disabled = state.bestScore < req;
      });
    });
  }

  function startGame() {
    sfx.init();
    state.tankSkin = document.getElementById('tank-skin-select').value;
    state.sniperSkin = document.getElementById('sniper-skin-select').value;
    buildPlayerTank();

    state.phase = 'playing';
    state.mode = 'tank';
    state.scoping = false;
    state.score = 0;
    state.kills = 0;
    state.missionsCleared = 0;
    state.hp = 100;
    state.armor = 100;
    state.cannonMag = 12;
    state.cannonReserve = 24;
    state.sniperMag = 6;
    state.sniperReserve = 30;
    player.pos.set(0, getTerrainHeight(0, 0), 0);
    player.heading = 0;
    player.speed = 0;
    player.turretYaw = 0;
    player.gunPitch = 0;

    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('pause-overlay').classList.add('hidden');
    document.getElementById('gameover-overlay').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('hud-mode-badge').textContent = 'TANK MODE';
    document.getElementById('hud-mode-badge').className = 'mode-tank';
    document.getElementById('scope-overlay').classList.remove('active');

    startMission(1);
    if (renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
  }

  function pauseGame() {
    state.phase = 'paused';
    state.scoping = false;
    document.getElementById('scope-overlay').classList.remove('active');
    document.getElementById('pause-overlay').classList.remove('hidden');
    if (document.exitPointerLock) document.exitPointerLock();
  }

  function resumeGame() {
    state.phase = 'playing';
    document.getElementById('pause-overlay').classList.add('hidden');
    if (renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
  }

  function endGame() {
    state.phase = 'gameover';
    state.scoping = false;
    document.getElementById('scope-overlay').classList.remove('active');
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('gameover-overlay').classList.remove('hidden');
    document.getElementById('go-score').textContent = state.score;
    document.getElementById('go-best').textContent = state.bestScore;
    document.getElementById('go-missions').textContent = state.missionsCleared;
    document.getElementById('go-kills').textContent = state.kills;
    if (document.exitPointerLock) document.exitPointerLock();
    syncUnlocks();
  }

  // UI Bindings
  let prevOverlay = 'menu';
  document.getElementById('btn-play').addEventListener('click', startGame);
  document.getElementById('btn-resume').addEventListener('click', resumeGame);
  document.getElementById('btn-restart').addEventListener('click', startGame);
  document.getElementById('btn-go-retry').addEventListener('click', startGame);

  document.getElementById('btn-main-menu').addEventListener('click', () => {
    state.phase = 'menu';
    document.getElementById('pause-overlay').classList.add('hidden');
    document.getElementById('hud').classList.add('hidden');
    document.getElementById('menu-overlay').classList.remove('hidden');
    syncUnlocks();
  });

  document.getElementById('btn-go-menu').addEventListener('click', () => {
    state.phase = 'menu';
    document.getElementById('gameover-overlay').classList.add('hidden');
    document.getElementById('menu-overlay').classList.remove('hidden');
    syncUnlocks();
  });

  document.getElementById('btn-open-settings').addEventListener('click', () => {
    prevOverlay = 'menu';
    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('settings-overlay').classList.remove('hidden');
  });

  document.getElementById('btn-pause-settings').addEventListener('click', () => {
    prevOverlay = 'pause';
    document.getElementById('pause-overlay').classList.add('hidden');
    document.getElementById('settings-overlay').classList.remove('hidden');
  });

  document.getElementById('btn-close-settings').addEventListener('click', () => {
    document.getElementById('settings-overlay').classList.add('hidden');
    document.getElementById(prevOverlay === 'pause' ? 'pause-overlay' : 'menu-overlay').classList.remove('hidden');
  });

  document.getElementById('set-volume').addEventListener('input', e => sfx.setVolume(Number(e.target.value)));
  document.getElementById('set-sens').addEventListener('input', e => { state.sens = Number(e.target.value); });
  document.getElementById('set-weather').addEventListener('change', e => buildWeather(e.target.value));
  document.getElementById('set-cycle').addEventListener('change', e => { state.dayCycle = e.target.checked; });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Initial World Setup
  buildEnvironment();
  buildPlayerTank();
  syncUnlocks();

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    update(dt);
    renderer.render(scene, camera);
  }
  animate();
})();
