import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const topo = require('taiwan-atlas/counties-10t.json');
const topojson = require('topojson-client');

const geo = topojson.feature(topo, topo.objects.counties);

const LON0 = 121.0;
const LAT0 = 23.62;
const COS_LAT = Math.cos((LAT0 * Math.PI) / 180);
const SCALE = 7.2;

// Normalize county names to standard Traditional Chinese matching our election dataset
const NAME_MAP = {
  '台北市': '台北市',
  '臺北市': '台北市',
  '新北市': '新北市',
  '桃園市': '桃園市',
  '台中市': '台中市',
  '臺中市': '台中市',
  '台南市': '台南市',
  '臺南市': '台南市',
  '高雄市': '高雄市',
  '基隆市': '基隆市',
  '新竹市': '新竹市',
  '新竹縣': '新竹縣',
  '苗栗縣': '苗栗縣',
  '彰化縣': '彰化縣',
  '南投縣': '南投縣',
  '雲林縣': '雲林縣',
  '嘉義市': '嘉義市',
  '嘉義縣': '嘉義縣',
  '屏東縣': '屏東縣',
  '宜蘭縣': '宜蘭縣',
  '花蓮縣': '花蓮縣',
  '台東縣': '台東縣',
  '臺東縣': '台東縣',
  '澎湖縣': '澎湖縣',
  '金門縣': '金門縣',
  '連江縣': '連江縣',
};

const ID_MAP = {
  '台北市': 'taipei',
  '新北市': 'new_taipei',
  '桃園市': 'taoyuan',
  '台中市': 'taichung',
  '台南市': 'tainan',
  '高雄市': 'kaohsiung',
  '基隆市': 'keelung',
  '新竹市': 'hsinchu_city',
  '新竹縣': 'hsinchu_county',
  '苗栗縣': 'miaoli',
  '彰化縣': 'changhua',
  '南投縣': 'nantou',
  '雲林縣': 'yunlin',
  '嘉義市': 'chiayi_city',
  '嘉義縣': 'chiayi_county',
  '屏東縣': 'pingtung',
  '宜蘭縣': 'yilan',
  '花蓮縣': 'hualien',
  '台東縣': 'taitung',
  '澎湖縣': 'penghu',
  '金門縣': 'kinmen',
  '連江縣': 'lienchiang',
};

// Offshore inset placement in Shape (sx, sy) coordinates
// Remember: when rotated -PI/2 around X, (sx, sy) -> world (sx, 0, -sy)
const OFFSHORE_CONFIG = {
  lienchiang: { cx: -9.8, cy: 8.6, mag: 3.4, radius: 1.95, trueDir: [-12.5, 14.5] },
  kinmen:     { cx: -9.8, cy: 3.6, mag: 2.7, radius: 2.05, trueDir: [-16.0, 5.9] },
  penghu:     { cx: -9.8, cy: -1.8, mag: 1.55, radius: 2.25, trueDir: [-9.4, -0.4] },
};

function projectRaw([lon, lat]) {
  return [(lon - LON0) * COS_LAT * SCALE, (lat - LAT0) * SCALE];
}

function ringArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(a) * 0.5;
}

function sqSegDist(p, p1, p2) {
  let x = p1[0], y = p1[1];
  let dx = p2[0] - x, dy = p2[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = p2[0]; y = p2[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDP(pts, sqTol) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = 0, idx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxDist) { maxDist = d; idx = i; }
    }
    if (maxDist > sqTol && idx !== -1) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push([+pts[i][0].toFixed(3), +pts[i][1].toFixed(3)]);
  }
  return out;
}

function ringCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    a += f;
    cx += (pts[j][0] + pts[i][0]) * f;
    cy += (pts[j][1] + pts[i][1]) * f;
  }
  if (Math.abs(a) < 1e-6) {
    let sx = 0, sy = 0;
    pts.forEach(p => { sx += p[0]; sy += p[1]; });
    return [sx / pts.length, sy / pts.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

const outFeatures = {};
let totalPoints = 0;

for (const feat of geo.features) {
  const rawName = feat.properties.COUNTYNAME;
  const name = NAME_MAP[rawName];
  const id = ID_MAP[name];
  if (!id) {
    console.warn('Unknown county:', rawName);
    continue;
  }

  const rawPolys = feat.geometry.type === 'Polygon'
    ? [feat.geometry.coordinates]
    : feat.geometry.coordinates;

  // Project all rings
  let projectedPolys = rawPolys.map(poly => poly.map(ring => ring.map(projectRaw)));

  const offshore = OFFSHORE_CONFIG[id];
  if (offshore) {
    // Compute area and centroid of each island polygon
    const polyInfos = projectedPolys.map(poly => {
      const area = ringArea(poly[0]);
      const c = ringCentroid(poly[0]);
      return { poly, area, c };
    }).sort((a, b) => b.area - a.area);

    const mainC = polyInfos[0].c;
    // Keep cohesive main archipelago islands
    const maxDist = id === 'lienchiang' ? 1.85 : id === 'kinmen' ? 1.9 : 2.35;
    const minOffArea = id === 'lienchiang' ? 0.001 : id === 'kinmen' ? 0.003 : 0.004;
    const kept = polyInfos.filter((info, idx) => {
      const d = Math.hypot(info.c[0] - mainC[0], info.c[1] - mainC[1]);
      return (idx === 0) || (d < maxDist && info.area > minOffArea);
    });

    // Compute exact bounding box & max radial extent from center so islands fit 100% INSIDE pedestal!
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    kept.forEach(({ poly }) => poly[0].forEach(([x, y]) => {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    let maxRad = 0.001;
    kept.forEach(({ poly }) => poly[0].forEach(([x, y]) => {
      const r = Math.hypot(x - midX, y - midY);
      if (r > maxRad) maxRad = r;
    }));

    // Auto-scale so every island sits comfortably inside 76% of the pedestal radius
    const fitMag = (offshore.radius * 0.76) / maxRad;

    projectedPolys = kept.map(({ poly }) =>
      poly.map(ring =>
        ring.map(([x, y]) => [
          offshore.cx + (x - midX) * fitMag,
          offshore.cy + (y - midY) * fitMag,
        ])
      )
    );
  }

  // Filter minor uninhabited sandbars (like Yunlin's Waisanding Sandbar) while keeping Green/Orchid Island & Xiaoliuqiu
  const tol = offshore ? 0.015 : (id === 'taipei' || id === 'keelung' || id === 'hsinchu_city' || id === 'chiayi_city' ? 0.018 : 0.032);
  const sqTol = tol * tol;
  const minArea = offshore ? 0.004 : (id === 'yunlin' ? 0.35 : 0.035);

  const cleanPolys = [];
  let maxPolyArea = 0;
  let mainCentroid = [0, 0];

  for (const poly of projectedPolys) {
    const outerArea = ringArea(poly[0]);
    if (outerArea < minArea && projectedPolys.length > 1) continue;
    const simplifiedOuter = simplifyDP(poly[0], sqTol);
    if (simplifiedOuter.length < 4) continue;
    totalPoints += simplifiedOuter.length;

    const holes = [];
    for (let h = 1; h < poly.length; h++) {
      const sh = simplifyDP(poly[h], 0.018 * 0.018);
      if (sh.length >= 4) {
        holes.push(sh);
        totalPoints += sh.length;
      }
    }

    cleanPolys.push({ outer: simplifiedOuter, holes });

    if (outerArea > maxPolyArea) {
      maxPolyArea = outerArea;
      mainCentroid = ringCentroid(simplifiedOuter);
    }
  }

  // Tuned label centroid positions to prevent crowding/overlap in 3D perspective
  const LABEL_NUDGES = {
    taipei:         [0.05, 0.25],
    new_taipei:     [0.45, -1.05],
    keelung:        [0.45, 0.15],
    taoyuan:        [-0.35, 0.15],
    hsinchu_city:   [-0.65, 0.10],
    hsinchu_county: [0.25, -0.15],
    miaoli:         [-0.05, 0.42],
    taichung:       [-0.75, -1.15],
    chiayi_city:    [-0.30, 0.05],
    chiayi_county:  [1.05, -0.15],
  };

  let labelCentroid = mainCentroid;
  if (offshore) {
    mainCentroid = [offshore.cx, offshore.cy];
    labelCentroid = [offshore.cx, offshore.cy - offshore.radius - 0.32];
  } else if (LABEL_NUDGES[id]) {
    labelCentroid = [mainCentroid[0] + LABEL_NUDGES[id][0], mainCentroid[1] + LABEL_NUDGES[id][1]];
  }

  outFeatures[id] = {
    id,
    name,
    isOffshore: !!offshore,
    pedestal: offshore ? { cx: offshore.cx, cy: offshore.cy, radius: offshore.radius } : null,
    centroid: [+mainCentroid[0].toFixed(3), +mainCentroid[1].toFixed(3)],
    labelCentroid: [+labelCentroid[0].toFixed(3), +labelCentroid[1].toFixed(3)],
    polygons: cleanPolys,
  };
}

fs.mkdirSync(path.resolve('src/data'), { recursive: true });
const outContent = `// Auto-generated from taiwan-atlas/counties-10t.json (NLSC official boundaries)\nexport const TAIWAN_GEO = ${JSON.stringify(outFeatures)};\n`;
fs.writeFileSync(path.resolve('src/data/taiwanGeo.js'), outContent, 'utf8');
console.log('Generated src/data/taiwanGeo.js:', Object.keys(outFeatures).length, 'counties,', totalPoints, 'total vertices,', (outContent.length / 1024).toFixed(1), 'KB');
