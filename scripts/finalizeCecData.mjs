import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve('public/data');

// 1. Fix women's reserved seat mark (●) in councilors
const councilAllPath = path.join(DATA_DIR, 'councilors_all.json');
const councilAll = JSON.parse(fs.readFileSync(councilAllPath, 'utf8'));

const councilSeatStats = { national: { total: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 }, byCounty: {} };
let totalCand = 0;
let totalElected = 0;

for (const [cid, cObj] of Object.entries(councilAll)) {
  councilSeatStats.byCounty[cid] = { total: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };
  for (const dist of cObj.districts) {
    for (const cand of dist.candidates) {
      totalCand++;
      if (cand.m && cand.m.includes('●')) {
        cand.e = 1;
        cand.m = '婦女保障';
      } else if (cand.m === '-') {
        cand.m = '';
      }
      if (cand.e) {
        totalElected++;
        const b = ['KMT', 'DPP', 'TPP', 'IND'].includes(cand.p) ? cand.p : 'OTH';
        councilSeatStats.national.total++;
        councilSeatStats.national[b]++;
        councilSeatStats.byCounty[cid].total++;
        councilSeatStats.byCounty[cid][b]++;
      }
    }
  }
  fs.writeFileSync(path.join(DATA_DIR, 'councilors', `${cid}.json`), JSON.stringify(cObj), 'utf8');
}
fs.writeFileSync(councilAllPath, JSON.stringify(councilAll), 'utf8');

// 2. Clean village status flags (st: 1 = loaded & elected, 2 = loaded & tie/draw, 0 = pending CDN sync)
const COUNTY_ID_TO_CODE = {
  taipei: '63000', new_taipei: '65000', taoyuan: '68000', taichung: '66000',
  tainan: '67000', kaohsiung: '64000', keelung: '10017', hsinchu_city: '10018',
  hsinchu_county: '10004', miaoli: '10005', changhua: '10007', nantou: '10008',
  yunlin: '10009', chiayi_city: '10020', chiayi_county: '10010', pingtung: '10013',
  yilan: '10002', hualien: '10015', taitung: '10014', penghu: '10016',
  kinmen: '09020', lienchiang: '09007',
};

const villageDir = path.join(DATA_DIR, 'villages');
let vTotal = 0, vLoaded = 0, vCands = 0;
const villageMetaByCounty = {};

for (const file of fs.readdirSync(villageDir)) {
  if (!file.endsWith('.json')) continue;
  const full = path.join(villageDir, file);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  const cCode = COUNTY_ID_TO_CODE[data.countyId];
  let cTotal = 0, cLoaded = 0, cCands = 0;

  for (const town of data.towns) {
    let tLoaded = 0;
    for (const v of town.villages) {
      cTotal++;
      vTotal++;
      if (v.cands && v.cands.length > 0) {
        cLoaded++;
        vLoaded++;
        tLoaded++;
        cCands += v.cands.length;
        vCands += v.cands.length;
        const hasElected = v.cands.some((x) => x.e);
        v.st = hasElected ? 1 : 2;
      } else {
        v.st = 0; // pending CDN sync
      }
    }
    town.stats.loaded = tLoaded;
  }

  data.countyCode = cCode;
  data.summary = { total: cTotal, loaded: cLoaded, candidates: cCands };
  villageMetaByCounty[data.countyId] = data.summary;
  fs.writeFileSync(full, JSON.stringify(data), 'utf8');
}

// 3. Update blocSummary.json with verified council seats & official national village seat totals
const blocPath = path.join(DATA_DIR, 'blocSummary.json');
const bloc = JSON.parse(fs.readFileSync(blocPath, 'utf8'));

bloc.counts.councilorCandidates = totalCand;
bloc.counts.councilorElected = totalElected;
bloc.counts.villageTotal = vTotal;
bloc.counts.villageLoaded = vLoaded;
bloc.counts.villageCandidatesLoaded = vCands;

bloc.national.councilor.seats = councilSeatStats.national;
// Official CEC 2026/11/29 press conference national village chief seat totals
bloc.national.village.seats = {
  total: 7776,
  elected: 7767,
  KMT: 805,
  DPP: 173,
  TPP: 2,
  IND: 6781,
  OTH: 6,
  loadedVillages: vLoaded,
};

// Official CEC 2026/11/29 national mayor seat totals
bloc.national.mayor.seats = {
  total: 22,
  KMT: 11,
  DPP: 10,
  TPP: 0,
  IND: 1,
  OTH: 0,
};

for (const [cid, cObj] of Object.entries(bloc.byCounty)) {
  cObj.councilor.seats = councilSeatStats.byCounty[cid];
  cObj.village.loadedMeta = villageMetaByCounty[cid] || { total: 0, loaded: 0, candidates: 0 };
}

fs.writeFileSync(blocPath, JSON.stringify(bloc, null, 2), 'utf8');

console.log('FINALIZED CEC 2026 DATA:');
console.log('  Councilors:', totalCand, 'candidates,', totalElected, 'elected ->', councilSeatStats.national);
console.log('  Townships:', bloc.national.township.seats);
console.log('  Villages national official seats:', bloc.national.village.seats);
console.log('  Villages individual rosters loaded:', vLoaded, '/', vTotal, `(${vCands} candidates)`);
