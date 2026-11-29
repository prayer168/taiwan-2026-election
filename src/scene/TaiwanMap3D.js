import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TAIWAN_GEO } from '../data/taiwanGeo.js';
import { COUNTIES, COUNTY_MAP, PARTY_META } from '../data/electionData.js';
import { BLOC_SUMMARY } from '../data/blocSummaryData.js';

const CAMERA_PRESETS = {
  all:     { pos: [2.2, 23.5, 22.8], target: [-1.4, 0.5, -0.4] },
  six:     { pos: [3.2, 21.0, 20.5], target: [-0.2, 0.5, -0.8] },
  north:   { pos: [5.5, 11.2, 4.2],  target: [2.1, 1.0, -8.8] },
  central: { pos: [-1.8, 12.8, 10.5], target: [-1.6, 0.9, -2.1] },
  south:   { pos: [-2.8, 13.0, 14.5], target: [-2.8, 0.8, 4.5] },
  east:    { pos: [12.5, 13.2, 8.2],  target: [1.8, 0.7, 0.5] },
  islands: { pos: [-11.5, 14.5, 13.5], target: [-9.8, 0.5, -3.2] },
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Color ramp for turnout (38.6% -> 72.14%)
function getTurnoutColor(turnout) {
  const t = clamp((turnout - 38) / (73 - 38), 0, 1);
  const c = new THREE.Color();
  if (t < 0.45) {
    c.lerpColors(new THREE.Color('#164e63'), new THREE.Color('#06b6d4'), t / 0.45);
  } else if (t < 0.78) {
    c.lerpColors(new THREE.Color('#06b6d4'), new THREE.Color('#f59e0b'), (t - 0.45) / 0.33);
  } else {
    c.lerpColors(new THREE.Color('#f59e0b'), new THREE.Color('#f43f5e'), (t - 0.78) / 0.22);
  }
  return c;
}

// Color ramp for Referendum Case 22 agreePct (55% -> 84%)
function getReferendumColor(agreePct) {
  const t = clamp((agreePct - 55) / (84 - 55), 0, 1);
  const c = new THREE.Color();
  if (t < 0.45) {
    c.lerpColors(new THREE.Color('#0ea5e9'), new THREE.Color('#14b8a6'), t / 0.45);
  } else if (t < 0.75) {
    c.lerpColors(new THREE.Color('#14b8a6'), new THREE.Color('#f59e0b'), (t - 0.45) / 0.30);
  } else {
    c.lerpColors(new THREE.Color('#f59e0b'), new THREE.Color('#fb7185'), (t - 0.75) / 0.25);
  }
  return c;
}

function createOceanTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Deep tactical night-ocean radial bathymetry gradient
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.04, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, '#0d1d34');
  grad.addColorStop(0.38, '#091526');
  grad.addColorStop(0.72, '#060e1b');
  grad.addColorStop(1, '#040812');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric nautical range circles
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.075)';
  ctx.lineWidth = 1;
  [0.14, 0.24, 0.34, 0.44].forEach((r) => {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Subtle compass tick marks on outer ring
  const outerR = size * 0.44;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const len = deg % 30 === 0 ? 12 : deg % 15 === 0 ? 7 : 3;
    ctx.beginPath();
    ctx.moveTo(size / 2 + Math.cos(rad) * outerR, size / 2 + Math.sin(rad) * outerR);
    ctx.lineTo(size / 2 + Math.cos(rad) * (outerR - len), size / 2 + Math.sin(rad) * (outerR - len));
    ctx.stroke();
  }

  // Subtle crosshair latitude/longitude lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 8; i++) {
    const pos = (size / 8) * i;
    ctx.beginPath(); ctx.moveTo(pos, 0); ctx.lineTo(pos, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, pos); ctx.lineTo(size, pos); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

export class TaiwanMap3D {
  constructor(container, labelContainer, callbacks = {}) {
    this.container = container;
    this.labelContainer = labelContainer;
    this.callbacks = callbacks;

    this.layerMode = 'party';     // 'party' | 'flip' | 'turnout' | 'referendum'
    this.heightMetric = 'votes';  // 'votes' | 'margin' | 'uniform'
    this.compareYear = '2026';    // '2026' | '2022'
    this.showLabels = true;
    this.showTowers = true;
    this.autoRotate = false;

    this.selectedId = null;
    this.hoveredId = null;

    this.countyNodes = {};        // id -> { group, meshes, edges, material, edgeMaterial, targetH, currentH, targetColor, targetEmissive, ... }
    this.pickableMeshes = [];
    this.labelElements = {};
    this.beaconNodes = [];
    this.towerGroup = new THREE.Group();
    this.towerLabels = [];

    this.flyAnim = null;
    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-99, -99);
    this.pointerDownPos = { x: 0, y: 0 };
    this.lastScreenPos = { x: 0, y: 0 };
    this.disposed = false;

    this._initScene();
    this._buildEnvironment();
    this._buildCounties();
    this._buildBeacons();
    this._buildLabels();
    this._bindEvents();
    this.updateVisualTargets(true);
    this._animate();
  }

  _initScene() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#050a14');
    this.scene.fog = new THREE.FogExp2('#050a14', 0.0115);

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 220);
    const isPortrait = w / h < 0.85;
    const p = isPortrait
      ? { pos: [-1.2, 34.5, 34.5], target: [-2.2, 0.5, -0.4] }
      : CAMERA_PRESETS.all;
    this.camera.position.set(...p.pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...p.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.068;
    this.controls.minDistance = 7.5;
    this.controls.maxDistance = 48;
    this.controls.maxPolarAngle = Math.PI * 0.455;
    this.controls.minPolarAngle = 0.14;
    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      // Cancel fly animation as soon as user interacts manually
      this.flyAnim = null;
    });

    // Studio + Tactical Three-Point Lighting
    const hemi = new THREE.HemisphereLight('#7dd3fc', '#0b1324', 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#f0f9ff', 1.55);
    keyLight.position.set(16, 28, 18);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 75;
    const d = 22;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.72);
    rimLight.position.set(-18, 14, -14);
    this.scene.add(rimLight);

    const warmFill = new THREE.DirectionalLight('#fbbf24', 0.25);
    warmFill.position.set(12, 8, -20);
    this.scene.add(warmFill);

    this.focusLight = new THREE.PointLight('#38bdf8', 0, 14, 1.6);
    this.focusLight.position.set(0, 5, 0);
    this.scene.add(this.focusLight);

    this.scene.add(this.towerGroup);
  }

  _buildEnvironment() {
    // Ocean tactical plane
    const oceanGeo = new THREE.CircleGeometry(68, 96);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshStandardMaterial({
      map: createOceanTexture(),
      roughness: 0.74,
      metalness: 0.28,
    });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.set(-1.5, -0.06, 0);
    ocean.receiveShadow = true;
    this.scene.add(ocean);

    // Subtle animated outer radar sweep ring
    const sweepGeo = new THREE.RingGeometry(15.6, 15.72, 96, 1, 0, Math.PI * 0.45);
    sweepGeo.rotateX(-Math.PI / 2);
    const sweepMat = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.radarSweep = new THREE.Mesh(sweepGeo, sweepMat);
    this.radarSweep.position.set(-1.5, -0.01, 0);
    this.scene.add(this.radarSweep);

    // Subtle ambient floating telemetry particles around periphery
    const partCount = 140;
    const positions = new Float32Array(partCount * 3);
    for (let i = 0; i < partCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 11 + Math.random() * 24;
      positions[i * 3] = Math.cos(ang) * rad - 1.5;
      positions[i * 3 + 1] = 0.4 + Math.random() * 8.5;
      positions[i * 3 + 2] = Math.sin(ang) * rad;
    }
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const partMat = new THREE.PointsMaterial({
      color: '#38bdf8',
      size: 0.11,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.particles = new THREE.Points(partGeo, partMat);
    this.scene.add(this.particles);

    // Offshore island tactical pedestals (Lienchiang, Kinmen, Penghu)
    const offshoreIds = ['lienchiang', 'kinmen', 'penghu'];
    offshoreIds.forEach((id) => {
      const geoInfo = TAIWAN_GEO[id];
      if (!geoInfo || !geoInfo.pedestal) return;
      const { cx, cy, radius } = geoInfo.pedestal;
      const wz = -cy;

      // Dark metallic tactical base disk
      const baseGeo = new THREE.CylinderGeometry(radius, radius + 0.14, 0.14, 36);
      const baseMat = new THREE.MeshStandardMaterial({
        color: '#0c1829',
        roughness: 0.45,
        metalness: 0.6,
        emissive: '#082f49',
        emissiveIntensity: 0.28,
      });
      const baseMesh = new THREE.Mesh(baseGeo, baseMat);
      baseMesh.position.set(cx, -0.04, wz);
      baseMesh.receiveShadow = true;
      this.scene.add(baseMesh);

      // Luminous perimeter rim ring
      const ringGeo = new THREE.RingGeometry(radius - 0.04, radius + 0.03, 48);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(cx, 0.035, wz);
      this.scene.add(ring);

      // Subtle dashed line toward Taiwan Strait / main island reference
      const linePts = [
        new THREE.Vector3(cx + radius + 0.08, 0.05, wz),
        new THREE.Vector3(cx + radius + 2.2, 0.05, wz),
      ];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      const lineMat = new THREE.LineDashedMaterial({
        color: '#38bdf8',
        dashSize: 0.22,
        gapSize: 0.16,
        transparent: true,
        opacity: 0.3,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.computeLineDistances();
      this.scene.add(line);
    });
  }

  _buildCounties() {
    const extrudeSettings = {
      depth: 1.0,
      bevelEnabled: true,
      bevelThickness: 0.032,
      bevelSize: 0.022,
      bevelSegments: 2,
      curveSegments: 1,
    };

    for (const county of COUNTIES) {
      const geoData = TAIWAN_GEO[county.id];
      if (!geoData) continue;

      const group = new THREE.Group();
      group.name = `county_${county.id}`;

      const partyColor = new THREE.Color(PARTY_META[county.winnerParty].color);
      const material = new THREE.MeshStandardMaterial({
        color: partyColor.clone(),
        emissive: partyColor.clone(),
        emissiveIntensity: 0.22,
        roughness: 0.36,
        metalness: 0.26,
      });

      const edgeMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color('#bae6fd'),
        transparent: true,
        opacity: 0.45,
      });

      const meshes = [];
      const edges = [];

      for (const poly of geoData.polygons) {
        const shape = new THREE.Shape();
        poly.outer.forEach(([x, y], idx) => {
          if (idx === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        });
        shape.closePath();

        if (poly.holes && poly.holes.length) {
          for (const holeRing of poly.holes) {
            const holePath = new THREE.Path();
            holeRing.forEach(([x, y], idx) => {
              if (idx === 0) holePath.moveTo(x, y);
              else holePath.lineTo(x, y);
            });
            holePath.closePath();
            shape.holes.push(holePath);
          }
        }

        const geom = new THREE.ExtrudeGeometry(shape, extrudeSettings);
        geom.rotateX(-Math.PI / 2);
        // Shift slightly so bottom sits flush on ocean plane
        geom.translate(0, 0.032, 0);

        const mesh = new THREE.Mesh(geom, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { countyId: county.id };
        group.add(mesh);
        meshes.push(mesh);
        this.pickableMeshes.push(mesh);

        // Crisp top border contour line
        const borderPts = poly.outer.map(([x, y]) => new THREE.Vector3(x, 1.07, -y));
        const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts);
        const borderLine = new THREE.LineLoop(borderGeo, edgeMaterial);
        group.add(borderLine);
        edges.push(borderLine);
      }

      this.scene.add(group);

      const worldCentroid = new THREE.Vector3(geoData.centroid[0], 0, -geoData.centroid[1]);
      const lc = geoData.labelCentroid || geoData.centroid;
      const worldLabelPos = new THREE.Vector3(lc[0], 0, -lc[1]);
      this.countyNodes[county.id] = {
        id: county.id,
        county,
        geoData,
        group,
        meshes,
        edges,
        material,
        edgeMaterial,
        worldCentroid,
        worldLabelPos,
        currentH: 0.2,
        targetH: 1.0,
        targetColor: partyColor.clone(),
        targetEmissive: partyColor.clone(),
        targetEmissiveIntensity: 0.22,
        targetEdgeColor: new THREE.Color('#bae6fd'),
        targetEdgeOpacity: 0.45,
        currentLift: 0,
        targetLift: 0,
      };
    }
  }

  _buildBeacons() {
    // Recount alert pulsing radar rings on Yunlin & Hualien
    COUNTIES.filter((c) => c.recount).forEach((county) => {
      const node = this.countyNodes[county.id];
      if (!node) return;
      const ringGroup = new THREE.Group();
      const rings = [];
      for (let i = 0; i < 2; i++) {
        const geo = new THREE.RingGeometry(0.45, 0.56, 36);
        geo.rotateX(-Math.PI / 2);
        const mat = new THREE.MeshBasicMaterial({
          color: '#f59e0b',
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData = { phase: i * 0.5 };
        ringGroup.add(mesh);
        rings.push(mesh);
      }
      // Center vertical alert pin
      const pinGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.4, 8);
      const pinMat = new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.8 });
      const pin = new THREE.Mesh(pinGeo, pinMat);
      pin.position.y = 0.7;
      ringGroup.add(pin);

      this.scene.add(ringGroup);
      this.beaconNodes.push({ id: county.id, group: ringGroup, rings });
    });
  }

  _buildLabels() {
    this.labelContainer.innerHTML = '';
    for (const county of COUNTIES) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'map-label-pill';
      el.dataset.countyId = county.id;
      el.innerHTML = `<span class="lbl-dot"></span><span class="lbl-name">${county.name}</span>${county.recount ? '<span class="lbl-flag">驗票</span>' : ''}`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectCounty(county.id, true);
      });
      el.addEventListener('mouseenter', () => {
        this._setHovered(county.id);
      });
      el.addEventListener('mouseleave', () => {
        this._setHovered(null);
      });
      this.labelContainer.appendChild(el);
      this.labelElements[county.id] = el;
    }
  }

  _clearTowers() {
    while (this.towerGroup.children.length > 0) {
      const obj = this.towerGroup.children.pop();
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    }
    this.towerLabels.forEach((el) => el.remove());
    this.towerLabels = [];
  }

  _rebuildTowers() {
    this._clearTowers();
    if (!this.showTowers || !this.selectedId) return;

    const node = this.countyNodes[this.selectedId];
    if (!node) return;

    const c = node.county;
    let items = [];
    const bloc = BLOC_SUMMARY.byCounty[this.selectedId];
    if (this.layerMode === 'referendum') {
      items = [
        { label: '同意', pct: c.referendum22.agreePct, color: '#f59e0b' },
        { label: '不同意', pct: c.referendum22.disagreePct, color: '#38bdf8' },
      ];
    } else if (this.layerMode === 'council_bloc' && bloc?.councilor?.votes) {
      const p = bloc.councilor.votes.pct;
      items = [
        { label: '藍 國民黨', pct: p.KMT || 0, color: PARTY_META.KMT.color },
        { label: '綠 民進黨', pct: p.DPP || 0, color: PARTY_META.DPP.color },
        { label: '白 民眾黨', pct: p.TPP || 0, color: PARTY_META.TPP.color },
        { label: '無黨籍', pct: p.IND || 0, color: PARTY_META.IND.color },
      ].filter((x) => x.pct > 0);
    } else if (this.layerMode === 'grassroots' && bloc?.village?.votes) {
      const src = bloc.township?.votes?.totalVotes > 0 ? bloc.township.votes.pct : bloc.village.votes.pct;
      items = [
        { label: '藍 國民黨', pct: src.KMT || 0, color: PARTY_META.KMT.color },
        { label: '綠 民進黨', pct: src.DPP || 0, color: PARTY_META.DPP.color },
        { label: '無黨籍', pct: src.IND || 0, color: PARTY_META.IND.color },
      ].filter((x) => x.pct > 0);
    } else {
      items = c.candidates.slice(0, 3).map((cand) => ({
        label: cand.name.length > 4 ? cand.name.slice(0, 4) + '…' : cand.name,
        pct: cand.pct,
        color: (PARTY_META[cand.party] || PARTY_META.OTH).color,
      }));
    }

    const spacing = 0.96;
    const startX = -((items.length - 1) * spacing) / 2;

    items.forEach((item, idx) => {
      const h = Math.max(0.45, (item.pct / 100) * 4.4);
      const geo = new THREE.CylinderGeometry(0.15, 0.2, h, 16);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(item.color),
        emissive: new THREE.Color(item.color),
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.35,
        transparent: true,
        opacity: 0.92,
      });
      const pillar = new THREE.Mesh(geo, mat);
      const ox = startX + idx * spacing;
      pillar.position.set(ox, h / 2, 0);
      pillar.castShadow = true;
      this.towerGroup.add(pillar);

      // Glowing cap ring
      const capGeo = new THREE.RingGeometry(0.15, 0.24, 16);
      capGeo.rotateX(-Math.PI / 2);
      const capMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(ox, h + 0.02, 0);
      this.towerGroup.add(cap);

      // Stagger callout height when top 2 candidates are neck-and-neck so pills never overlap
      const stagger = idx === 1 && Math.abs(items[0].pct - item.pct) < 8 ? 0.65 : 0;

      // HTML callout tag above pillar
      const tag = document.createElement('div');
      tag.className = 'tower-callout';
      tag.style.setProperty('--tc', item.color);
      tag.innerHTML = `<span class="tc-name">${item.label}</span><span class="tc-pct">${item.pct.toFixed(1)}%</span>`;
      tag.dataset.ox = ox;
      tag.dataset.topY = h + 0.32 + stagger;
      this.labelContainer.appendChild(tag);
      this.towerLabels.push(tag);
    });
  }

  setLayerMode(mode) {
    this.layerMode = mode;
    this.updateVisualTargets();
    this._rebuildTowers();
  }

  setHeightMetric(metric) {
    this.heightMetric = metric;
    this.updateVisualTargets();
  }

  setCompareYear(year) {
    this.compareYear = year;
    this.updateVisualTargets();
  }

  setShowLabels(show) {
    this.showLabels = show;
    this.labelContainer.classList.toggle('labels-hidden', !show);
  }

  setShowTowers(show) {
    this.showTowers = show;
    this._rebuildTowers();
  }

  setAutoRotate(enabled) {
    this.autoRotate = enabled;
    this.controls.autoRotate = enabled;
  }

  setPaused(paused) {
    this.paused = paused;
    if (!paused) {
      this.clock.getDelta();
    }
  }

  flyToPreset(presetName) {
    const isPortrait = this.camera.aspect < 0.85;
    const p =
      presetName === 'all' && isPortrait
        ? { pos: [-1.2, 34.5, 34.5], target: [-2.2, 0.5, -0.4] }
        : CAMERA_PRESETS[presetName] || CAMERA_PRESETS.all;
    this._startFly(new THREE.Vector3(...p.pos), new THREE.Vector3(...p.target));
    if (presetName === 'all') {
      this.selectCounty(null, false);
    }
  }

  selectCounty(id, shouldFly = true) {
    this.selectedId = id;
    this.updateVisualTargets();
    this._rebuildTowers();

    Object.entries(this.labelElements).forEach(([cid, el]) => {
      el.classList.toggle('is-selected', cid === id);
    });

    if (id && shouldFly && this.countyNodes[id]) {
      const node = this.countyNodes[id];
      const c = node.worldCentroid;
      const dist = node.geoData.isOffshore ? 7.6 : (['taipei', 'keelung', 'hsinchu_city', 'chiayi_city'].includes(id) ? 8.2 : 11.4);
      const targetPos = new THREE.Vector3(c.x + dist * 0.22, dist * 0.88, c.z + dist * 0.92);
      const targetLook = new THREE.Vector3(c.x, Math.max(0.8, node.targetH * 0.55), c.z);
      this._startFly(targetPos, targetLook);
    }

    if (this.callbacks.onSelect) {
      this.callbacks.onSelect(id ? COUNTY_MAP[id] : null);
    }
  }

  _startFly(toPos, toTarget) {
    this.flyAnim = {
      fromPos: this.camera.position.clone(),
      toPos,
      fromTarget: this.controls.target.clone(),
      toTarget,
      progress: 0,
      duration: 0.75,
    };
  }

  updateVisualTargets(instant = false) {
    const maxVotes = Math.max(...COUNTIES.map((c) => c.totalValidVotes));

    for (const id of Object.keys(this.countyNodes)) {
      const node = this.countyNodes[id];
      const c = node.county;
      const isSelected = id === this.selectedId;
      const isHovered = id === this.hoveredId;

      let baseColor;
      let height = 1.0;
      let emissiveIntensity = 0.24;
      let edgeColor = new THREE.Color('#bae6fd');
      let edgeOpacity = 0.42;

      if (this.layerMode === 'party') {
        const pm = PARTY_META[c.winnerParty];
        baseColor = new THREE.Color(pm.color);
        if (this.heightMetric === 'votes') {
          const norm = Math.sqrt(c.totalValidVotes / maxVotes);
          height = 0.42 + norm * 2.85;
        } else if (this.heightMetric === 'margin') {
          height = 0.4 + clamp(c.leadPct / 36, 0, 1) * 2.8;
        } else {
          height = 0.78;
        }
        if (c.recount) {
          edgeColor = new THREE.Color('#fbbf24');
          edgeOpacity = 0.95;
        }
      } else if (this.layerMode === 'flip') {
        const activeParty = this.compareYear === '2022' ? c.party2022 : c.winnerParty;
        const pm = PARTY_META[activeParty] || PARTY_META.IND;
        baseColor = new THREE.Color(pm.color);
        if (c.flipped) {
          height = this.compareYear === '2026' ? 2.55 : 1.55;
          emissiveIntensity = 0.42;
          edgeColor = new THREE.Color('#fde047');
          edgeOpacity = 0.95;
        } else {
          // Slightly muted retained counties so flips pop cleanly
          baseColor.lerp(new THREE.Color('#1e293b'), 0.48);
          height = 0.55;
          emissiveIntensity = 0.1;
          edgeOpacity = 0.25;
        }
      } else if (this.layerMode === 'council_bloc') {
        const cb = BLOC_SUMMARY.byCounty[id]?.councilor?.votes;
        const pct = cb?.pct || { KMT: 0, DPP: 0, TPP: 0, IND: 0 };
        // Determine leading vote bloc in councilor election
        const ranked = ['KMT', 'DPP', 'TPP', 'IND'].sort((a, b) => (pct[b] || 0) - (pct[a] || 0));
        const topParty = ranked[0];
        baseColor = new THREE.Color((PARTY_META[topParty] || PARTY_META.IND).color);
        const topPct = pct[topParty] || 30;
        height = 0.45 + clamp((topPct - 15) / 55, 0, 1) * 2.9;
        emissiveIntensity = 0.28;
        if ((pct.TPP || 0) >= 6) {
          // Highlight strong TPP councilor vote share (>=6%) with crisp cyan edge
          edgeColor = new THREE.Color('#2dd4bf');
          edgeOpacity = 0.92;
        }
      } else if (this.layerMode === 'grassroots') {
        const gb = BLOC_SUMMARY.byCounty[id];
        const tVotes = gb?.township?.votes;
        const vVotes = gb?.village?.votes;
        // For counties with township mayors, show leading township party; for 6 municipalities / cities, show village party-affiliated vs independent intensity
        if (tVotes && tVotes.totalVotes > 0) {
          const p = tVotes.pct;
          const ranked = ['KMT', 'DPP', 'IND'].sort((a, b) => (p[b] || 0) - (p[a] || 0));
          baseColor = new THREE.Color((PARTY_META[ranked[0]] || PARTY_META.IND).color);
          height = 0.5 + clamp((p[ranked[0]] || 30) / 85, 0, 1) * 2.6;
        } else {
          const vp = vVotes?.pct || { KMT: 0, DPP: 0, IND: 100 };
          const partisan = (vp.KMT || 0) + (vp.DPP || 0) + (vp.TPP || 0);
          if (partisan >= 20) {
            baseColor = new THREE.Color((vp.KMT || 0) >= (vp.DPP || 0) ? PARTY_META.KMT.color : PARTY_META.DPP.color);
          } else {
            baseColor = new THREE.Color(PARTY_META.IND.color);
          }
          height = 0.5 + clamp(partisan / 60, 0.1, 1) * 2.5;
        }
        emissiveIntensity = 0.26;
      } else if (this.layerMode === 'turnout') {
        baseColor = getTurnoutColor(c.turnout);
        const t = clamp((c.turnout - 38) / (73 - 38), 0, 1);
        height = 0.35 + t * 3.05;
        emissiveIntensity = 0.28 + t * 0.22;
      } else if (this.layerMode === 'referendum') {
        baseColor = getReferendumColor(c.referendum22.agreePct);
        const t = clamp((c.referendum22.agreePct - 55) / (84 - 55), 0, 1);
        height = 0.45 + t * 3.05;
        emissiveIntensity = 0.26 + t * 0.22;
      }

      // Highlight selected / hovered
      let lift = 0;
      if (isSelected) {
        emissiveIntensity = Math.max(emissiveIntensity, 0.58);
        edgeColor = new THREE.Color('#ffffff');
        edgeOpacity = 1.0;
        lift = 0.24;
      } else if (isHovered) {
        emissiveIntensity = Math.max(emissiveIntensity, 0.46);
        edgeColor = new THREE.Color('#67e8f9');
        edgeOpacity = 0.92;
        lift = 0.14;
      }

      node.targetH = height;
      node.targetColor.copy(baseColor);
      node.targetEmissive.copy(baseColor);
      node.targetEmissiveIntensity = emissiveIntensity;
      node.targetEdgeColor.copy(edgeColor);
      node.targetEdgeOpacity = edgeOpacity;
      node.targetLift = lift;

      if (instant) {
        node.currentH = height;
        node.group.scale.y = height;
        node.material.color.copy(baseColor);
        node.material.emissive.copy(baseColor);
        node.material.emissiveIntensity = emissiveIntensity;
      }

      // Sync dot color on 2D projected label
      const lbl = this.labelElements[id];
      if (lbl) {
        const dot = lbl.querySelector('.lbl-dot');
        if (dot) dot.style.backgroundColor = `#${baseColor.getHexString()}`;
        lbl.classList.toggle('is-flipped', this.layerMode === 'flip' && c.flipped);
      }
    }
  }

  _setHovered(id, screenPos = null) {
    if (this.hoveredId === id) {
      if (id && screenPos && this.callbacks.onHover) {
        this.callbacks.onHover(COUNTY_MAP[id], screenPos);
      }
      return;
    }
    this.hoveredId = id;
    this.renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
    this.updateVisualTargets();
    Object.entries(this.labelElements).forEach(([cid, el]) => {
      el.classList.toggle('is-hovered', cid === id);
    });
    if (this.callbacks.onHover) {
      this.callbacks.onHover(id ? COUNTY_MAP[id] : null, screenPos);
    }
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    this._onPointerMove = (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.lastScreenPos = { x: e.clientX - rect.left, y: e.clientY - rect.top };

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
      if (hits.length > 0) {
        const cid = hits[0].object.userData.countyId;
        this._setHovered(cid, this.lastScreenPos);
      } else {
        this._setHovered(null);
      }
    };

    this._onPointerDown = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    this._onPointerUp = (e) => {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > 6) return; // Dragged camera, not a click

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
      if (hits.length > 0) {
        const cid = hits[0].object.userData.countyId;
        this.selectCounty(cid, true);
      }
    };

    this._onResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    dom.addEventListener('pointermove', this._onPointerMove);
    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('resize', this._onResize);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this._onResize());
      this.resizeObserver.observe(this.container);
    }
  }

  _updateProjectedLabels(w, h) {
    const tmp = new THREE.Vector3();
    const camDist = this.camera.position.distanceTo(this.controls.target);

    for (const id of Object.keys(this.countyNodes)) {
      const node = this.countyNodes[id];
      const el = this.labelElements[id];
      if (!el) continue;

      const topY = node.geoData.isOffshore ? 0.14 : node.currentH + node.currentLift + 0.18;
      tmp.set(node.worldLabelPos.x, topY, node.worldLabelPos.z);
      tmp.project(this.camera);

      if (tmp.z > 1) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        continue;
      }

      const sx = (tmp.x * 0.5 + 0.5) * w;
      const sy = (-tmp.y * 0.5 + 0.5) * h;

      // Keep small dense northern cities clean when zoomed very far out unless hovered/selected
      const isDense = ['keelung', 'hsinchu_city', 'chiayi_city'].includes(id);
      const hideDense = isDense && camDist > 34 && id !== this.selectedId && id !== this.hoveredId;

      el.style.transform = `translate(-50%, -50%) translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      el.style.opacity = hideDense ? '0.35' : '1';
      el.style.pointerEvents = this.showLabels ? 'auto' : 'none';
    }

    // Update 3D candidate tower callouts
    if (this.selectedId && this.towerLabels.length && this.countyNodes[this.selectedId]) {
      const node = this.countyNodes[this.selectedId];
      const baseTop = node.currentH + node.currentLift + 0.12;
      this.towerGroup.position.set(node.worldCentroid.x, baseTop, node.worldCentroid.z);

      for (const tag of this.towerLabels) {
        const ox = parseFloat(tag.dataset.ox);
        const topY = parseFloat(tag.dataset.topY);
        tmp.set(node.worldCentroid.x + ox, baseTop + topY, node.worldCentroid.z);
        tmp.project(this.camera);
        if (tmp.z > 1) {
          tag.style.opacity = '0';
          continue;
        }
        const sx = (tmp.x * 0.5 + 0.5) * w;
        const sy = (-tmp.y * 0.5 + 0.5) * h;
        tag.style.transform = `translate(-50%, -100%) translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
        tag.style.opacity = '1';
      }
    }
  }

  _animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this._animate());
    if (this.paused) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;
    const smooth = 1 - Math.exp(-8.5 * dt);

    // Camera fly-to interpolation
    if (this.flyAnim) {
      this.flyAnim.progress += dt / this.flyAnim.duration;
      const t = clamp(this.flyAnim.progress, 0, 1);
      // Smooth easeOutCubic
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.flyAnim.fromPos, this.flyAnim.toPos, ease);
      this.controls.target.lerpVectors(this.flyAnim.fromTarget, this.flyAnim.toTarget, ease);
      if (t >= 1) this.flyAnim = null;
    }

    // Radar sweep & ambient particles
    if (this.radarSweep) this.radarSweep.rotation.y = elapsed * 0.14;
    if (this.particles) this.particles.rotation.y = elapsed * 0.015;

    // Smoothly interpolate all 22 counties
    for (const id of Object.keys(this.countyNodes)) {
      const node = this.countyNodes[id];
      node.currentH = lerp(node.currentH, node.targetH, smooth);
      node.currentLift = lerp(node.currentLift, node.targetLift, smooth);
      node.group.scale.y = node.currentH;
      node.group.position.y = node.currentLift;

      node.material.color.lerp(node.targetColor, smooth);
      node.material.emissive.lerp(node.targetEmissive, smooth);
      node.material.emissiveIntensity = lerp(node.material.emissiveIntensity, node.targetEmissiveIntensity, smooth);
      node.edgeMaterial.color.lerp(node.targetEdgeColor, smooth);
      node.edgeMaterial.opacity = lerp(node.edgeMaterial.opacity, node.targetEdgeOpacity, smooth);
    }

    // Focus point light tracks active county
    const focusId = this.hoveredId || this.selectedId;
    if (focusId && this.countyNodes[focusId]) {
      const fn = this.countyNodes[focusId];
      this.focusLight.position.lerp(
        new THREE.Vector3(fn.worldCentroid.x, fn.currentH + 3.2, fn.worldCentroid.z),
        smooth
      );
      this.focusLight.color.lerp(fn.targetColor, smooth);
      this.focusLight.intensity = lerp(this.focusLight.intensity, 5.5, smooth);
    } else {
      this.focusLight.intensity = lerp(this.focusLight.intensity, 0, smooth);
    }

    // Recount radar beacons animation (Yunlin & Hualien)
    const showBeacons = this.layerMode === 'party' || this.layerMode === 'flip';
    for (const b of this.beaconNodes) {
      const node = this.countyNodes[b.id];
      b.group.visible = showBeacons;
      if (!showBeacons || !node) continue;
      b.group.position.set(node.worldCentroid.x, node.currentH + node.currentLift + 0.12, node.worldCentroid.z);
      b.rings.forEach((r) => {
        const cycle = (elapsed * 0.55 + r.userData.phase) % 1;
        const sc = 0.65 + cycle * 2.1;
        r.scale.set(sc, sc, 1);
        r.material.opacity = (1 - cycle) * 0.85;
      });
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this._updateProjectedLabels(w, h);
  }

  dispose() {
    this.disposed = true;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this._onPointerMove);
    dom.removeEventListener('pointerdown', this._onPointerDown);
    dom.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('resize', this._onResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
