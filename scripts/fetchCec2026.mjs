import fs from 'fs';
import path from 'path';

const BASE_URL = 'https://vote.cec.gov.tw/2026-local/zh-TW/';
const TREE_URL = 'https://vote.cec.gov.tw/2026-local/assets/def/tree-compiled.2026-local.min.json';
const OUT_DIR = path.resolve('public/data');

const COUNTY_CODE_TO_ID = {
  '63000': { id: 'taipei', name: '台北市' },
  '65000': { id: 'new_taipei', name: '新北市' },
  '68000': { id: 'taoyuan', name: '桃園市' },
  '66000': { id: 'taichung', name: '台中市' },
  '67000': { id: 'tainan', name: '台南市' },
  '64000': { id: 'kaohsiung', name: '高雄市' },
  '10017': { id: 'keelung', name: '基隆市' },
  '10018': { id: 'hsinchu_city', name: '新竹市' },
  '10004': { id: 'hsinchu_county', name: '新竹縣' },
  '10005': { id: 'miaoli', name: '苗栗縣' },
  '10007': { id: 'changhua', name: '彰化縣' },
  '10008': { id: 'nantou', name: '南投縣' },
  '10009': { id: 'yunlin', name: '雲林縣' },
  '10020': { id: 'chiayi_city', name: '嘉義市' },
  '10010': { id: 'chiayi_county', name: '嘉義縣' },
  '10013': { id: 'pingtung', name: '屏東縣' },
  '10002': { id: 'yilan', name: '宜蘭縣' },
  '10015': { id: 'hualien', name: '花蓮縣' },
  '10014': { id: 'taitung', name: '台東縣' },
  '10016': { id: 'penghu', name: '澎湖縣' },
  '09020': { id: 'kinmen', name: '金門縣' },
  '09007': { id: 'lienchiang', name: '連江縣' },
};

function normalizePartyCode(raw) {
  const s = (raw || '').trim();
  if (s.includes('中國國民黨') || s === '國民黨') return 'KMT';
  if (s.includes('民主進步黨') || s === '民進黨') return 'DPP';
  if (s.includes('台灣民眾黨') || s.includes('民眾黨')) return 'TPP';
  if (s.includes('無黨籍') || s === '' || s === '無') return 'IND';
  if (s.includes('時代力量')) return 'NPP';
  if (s.includes('親民黨')) return 'PFP';
  if (s.includes('勞動黨')) return 'LP';
  if (s.includes('新黨')) return 'NP';
  if (s.includes('台灣團結聯盟') || s.includes('台聯')) return 'TSU';
  if (s.includes('社會民主黨')) return 'SDP';
  return 'OTH';
}

function shortPartyLabel(raw) {
  const code = normalizePartyCode(raw);
  const map = {
    KMT: '國民黨',
    DPP: '民進黨',
    TPP: '民眾黨',
    IND: '無黨籍',
    NPP: '時代力量',
    PFP: '親民黨',
    LP: '勞動黨',
    NP: '新黨',
    TSU: '台聯黨',
    SDP: '社民黨',
  };
  return map[code] || raw.trim() || '其他政黨';
}

async function fetchText(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 250 * attempt));
    }
  }
  return null;
}

async function runPool(items, concurrency, fn, progressLabel = '') {
  const results = new Array(items.length);
  let nextIdx = 0;
  let done = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
      done++;
      if (progressLabel && (done % 500 === 0 || done === items.length)) {
        process.stdout.write(`\r[${progressLabel}] ${done}/${items.length}`);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  if (progressLabel) process.stdout.write('\n');
  return results;
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseIntSafe(str) {
  const n = parseInt(String(str || '0').replace(/,/g, '').trim(), 10);
  return Number.isNaN(n) ? 0 : n;
}

function parseFloatSafe(str) {
  const n = parseFloat(String(str || '0').replace(/%/g, '').trim());
  return Number.isNaN(n) ? 0 : n;
}

// Parse candidate vote table (T1/T2/T3/TD/TV)
function parseCandidateTable(html) {
  if (!html) return null;
  const quotaMatch = html.match(/應選人數:\s*(\d+)/);
  const quota = quotaMatch ? parseInt(quotaMatch[1], 10) : 1;

  const tbodyMatch = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
  if (!tbodyMatch) return { quota, candidates: [] };

  const candidates = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = trRegex.exec(tbodyMatch[1])) !== null) {
    const tds = [];
    const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/g;
    let tm;
    while ((tm = tdRegex.exec(m[1])) !== null) {
      tds.push(stripTags(tm[1]));
    }
    if (tds.length < 7) continue;
    // ['註記', '號次', '姓名', '性別', '得票數', '得票率%', '推薦之政黨']
    const mark = tds[0];
    const no = parseIntSafe(tds[1]);
    const name = tds[2];
    const gender = tds[3];
    const votes = parseIntSafe(tds[4]);
    const pct = parseFloatSafe(tds[5]);
    const rawParty = tds[6];
    const party = normalizePartyCode(rawParty);
    candidates.push({
      no,
      name,
      g: gender,
      p: party,
      pl: shortPartyLabel(rawParty),
      v: votes,
      r: pct,
      e: mark.includes('◎') ? 1 : 0,
      m: mark && mark !== '◎' ? mark : '',
    });
  }
  // Sort by votes desc
  candidates.sort((a, b) => b.v - a.v || a.no - b.no);
  return { quota, candidates };
}

// Parse party vote summary table (PC/PT/PD/PV)
function parsePartyTable(html) {
  if (!html) return null;
  const tbodyMatch = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
  if (!tbodyMatch) return [];

  const rows = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = trRegex.exec(tbodyMatch[1])) !== null) {
    const tds = [];
    const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/g;
    let tm;
    while ((tm = tdRegex.exec(m[1])) !== null) {
      tds.push(stripTags(tm[1]));
    }
    if (tds.length < 4) continue;
    // ['政黨編號', '政黨名稱', '得票數', '得票率%']
    const rawName = tds[1];
    rows.push({
      party: normalizePartyCode(rawName),
      rawName,
      votes: parseIntSafe(tds[2]),
      pct: parseFloatSafe(tds[3]),
    });
  }
  return rows;
}

function aggregateBlocFromPartyRows(rows) {
  const buckets = { KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };
  let total = 0;
  for (const r of rows || []) {
    const b = ['KMT', 'DPP', 'TPP', 'IND'].includes(r.party) ? r.party : 'OTH';
    buckets[b] += r.votes;
    total += r.votes;
  }
  const pct = {};
  for (const k of Object.keys(buckets)) {
    pct[k] = total > 0 ? +((buckets[k] / total) * 100).toFixed(2) : 0;
  }
  return { totalVotes: total, votes: buckets, pct };
}

async function main() {
  console.log('Fetching official CEC 2026 tree...');
  const tree = JSON.parse(await fetchText(TREE_URL));

  fs.mkdirSync(path.join(OUT_DIR, 'councilors'), { recursive: true });
  fs.mkdirSync(path.join(OUT_DIR, 'villages'), { recursive: true });

  const countyNodes = tree._AREAROOT.next.map((key) => {
    const node = tree[key];
    const code = node.serial.c;
    const mapped = COUNTY_CODE_TO_ID[code];
    return { key, code, id: mapped.id, name: mapped.name, rawZh: node.zh, node };
  });

  // ===== 1. FETCH OFFICIAL PARTY VOTE TABLES (PC, PT, PD, PV) =====
  console.log('Fetching official party vote summary tables (PC/PT/PD/PV)...');
  const partyJobs = [];
  for (const prefix of ['PC', 'PT', 'PD', 'PV']) {
    partyJobs.push({ prefix, scope: 'national', code: '00000' });
    for (const c of countyNodes) {
      partyJobs.push({ prefix, scope: c.id, code: c.code });
    }
  }

  const partyData = { PC: {}, PT: {}, PD: {}, PV: {} };
  await runPool(partyJobs, 25, async (job) => {
    const url = `${BASE_URL}${job.prefix}/${job.code}000000000000.html`;
    const html = await fetchText(url);
    if (html) {
      partyData[job.prefix][job.scope] = aggregateBlocFromPartyRows(parsePartyTable(html));
    }
  }, 'PartyTables');

  // ===== 2. FETCH ALL 22 COUNTIES' COUNCILORS (T1/T2/T3) =====
  const councilorJobs = [];
  for (const c of countyNodes) {
    const ov = (c.node.overrides || []).find((o) => o.conditions?.ancestors?.includes('qbd0'));
    const distKeys = ov?.mutations?.next || [];
    for (const dk of distKeys) {
      const dn = tree[dk];
      // Array node types:
      // [3, num, yCode, [areaKeys...]] -> T1 general constituency
      // [4, num, yCode, 'rbd0'|'sbd0', [areaKeys...]] -> T2 lowland / T3 highland indigenous
      let prefix = 'T1';
      let distNo = 0;
      let yCode = '01';
      let typeTag = '';
      let areaKeys = [];
      if (Array.isArray(dn)) {
        if (dn[0] === 3) {
          distNo = dn[1];
          yCode = dn[2];
          areaKeys = dn[3] || [];
        } else if (dn[0] === 4) {
          distNo = dn[1];
          yCode = dn[2];
          prefix = dn[3] === 'rbd0' ? 'T2' : 'T3';
          typeTag = dn[3] === 'rbd0' ? '平地原住民' : '山地原住民';
          areaKeys = dn[4] || [];
        }
      }
      const areaNames = areaKeys
        .map((ak) => {
          const an = tree[ak];
          return Array.isArray(an) ? an[2] : an?.zh || '';
        })
        .filter(Boolean);

      councilorJobs.push({
        countyId: c.id,
        countyName: c.name,
        countyCode: c.code,
        prefix,
        distNo,
        yCode,
        typeTag,
        areaNames,
        url: `${BASE_URL}${prefix}/${c.code}${yCode}0000000000.html`,
      });
    }
  }

  console.log(`Fetching ${councilorJobs.length} councilor constituencies across 22 counties...`);
  const councilorResults = await runPool(councilorJobs, 30, async (job) => {
    const html = await fetchText(job.url);
    const parsed = parseCandidateTable(html);
    return { ...job, ...parsed };
  }, 'Councilors');

  const councilorsByCounty = {};
  const councilSeatStats = { national: { total: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 }, byCounty: {} };
  let totalCouncilorCands = 0;
  let totalCouncilorElected = 0;

  for (const res of councilorResults) {
    if (!councilorsByCounty[res.countyId]) {
      councilorsByCounty[res.countyId] = { countyId: res.countyId, countyName: res.countyName, districts: [] };
      councilSeatStats.byCounty[res.countyId] = { total: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };
    }
    const label = res.typeTag
      ? `第${res.distNo}選區（${res.typeTag}）`
      : `第${res.distNo}選區${res.areaNames.length ? `（${res.areaNames.join('、')}）` : ''}`;

    councilorsByCounty[res.countyId].districts.push({
      id: `${res.countyId}_d${res.distNo}`,
      no: res.distNo,
      label,
      type: res.typeTag || '區域',
      areas: res.areaNames,
      quota: res.quota,
      candidates: res.candidates || [],
    });

    for (const cand of res.candidates || []) {
      totalCouncilorCands++;
      if (cand.e) {
        totalCouncilorElected++;
        const b = ['KMT', 'DPP', 'TPP', 'IND'].includes(cand.p) ? cand.p : 'OTH';
        councilSeatStats.national.total++;
        councilSeatStats.national[b]++;
        councilSeatStats.byCounty[res.countyId].total++;
        councilSeatStats.byCounty[res.countyId][b]++;
      }
    }
  }

  // Write per-county councilors JSON + compact all-councilors bundle
  for (const [cid, data] of Object.entries(councilorsByCounty)) {
    data.districts.sort((a, b) => a.no - b.no);
    fs.writeFileSync(path.join(OUT_DIR, 'councilors', `${cid}.json`), JSON.stringify(data), 'utf8');
  }
  fs.writeFileSync(path.join(OUT_DIR, 'councilors_all.json'), JSON.stringify(councilorsByCounty), 'utf8');
  console.log(`Councilors saved: ${totalCouncilorCands} candidates, ${totalCouncilorElected} elected.`);

  // ===== 3. FETCH ALL 204 TOWNSHIP MAYORS & INDIGENOUS DISTRICT CHIEFS (TD) =====
  const excludedTdCounties = new Set(tree.Hfd0?.next?.exclude || []);
  const townshipJobs = [];

  for (const c of countyNodes) {
    if (excludedTdCounties.has(c.key)) continue;
    const tdOv = (c.node.overrides || []).find((o) => o.conditions?.ancestors?.includes('Gfd0'));
    let areaKeys = c.node.next || [];
    if (tdOv?.mutations?.next?.select) {
      areaKeys = tdOv.mutations.next.select;
    }
    for (const ak of areaKeys) {
      const an = tree[ak];
      if (!Array.isArray(an)) continue;
      // [1, dCode, zhName, enName, [villageKeys...]]
      const dCode = an[1];
      const dName = an[2];
      townshipJobs.push({
        countyId: c.id,
        countyName: c.name,
        countyCode: c.code,
        dCode,
        name: dName,
        isIndigenousDistrict: ['new_taipei', 'taoyuan', 'taichung', 'kaohsiung'].includes(c.id),
        url: `${BASE_URL}TD/${c.code}00${dCode}0000000.html`,
      });
    }
  }

  console.log(`Fetching ${townshipJobs.length} township/indigenous district mayor races...`);
  const townshipResults = await runPool(townshipJobs, 30, async (job) => {
    const html = await fetchText(job.url);
    const parsed = parseCandidateTable(html);
    return { ...job, ...parsed };
  }, 'Townships');

  const townshipsList = [];
  const townshipSeatStats = { national: { total: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 }, byCounty: {} };
  let totalTownshipCands = 0;

  for (const res of townshipResults) {
    if (!townshipSeatStats.byCounty[res.countyId]) {
      townshipSeatStats.byCounty[res.countyId] = { total: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };
    }
    const cands = res.candidates || [];
    totalTownshipCands += cands.length;
    const winner = cands.find((x) => x.e) || cands[0] || null;
    if (winner) {
      const b = ['KMT', 'DPP', 'TPP', 'IND'].includes(winner.p) ? winner.p : 'OTH';
      townshipSeatStats.national.total++;
      townshipSeatStats.national[b]++;
      townshipSeatStats.byCounty[res.countyId].total++;
      townshipSeatStats.byCounty[res.countyId][b]++;
    }
    townshipsList.push({
      countyId: res.countyId,
      countyName: res.countyName,
      dCode: res.dCode,
      name: res.name,
      isIndig: res.isIndigenousDistrict ? 1 : 0,
      candidates: cands,
    });
  }

  fs.writeFileSync(path.join(OUT_DIR, 'townships.json'), JSON.stringify(townshipsList), 'utf8');
  console.log(`Townships saved: ${townshipsList.length} races, ${totalTownshipCands} candidates.`);

  // ===== 4. FETCH ALL 7,776 VILLAGE / BOROUGH CHIEFS (TV) =====
  const villageJobs = [];
  for (const c of countyNodes) {
    for (const ak of c.node.next || []) {
      const an = tree[ak];
      if (!Array.isArray(an)) continue;
      const dCode = an[1];
      const dName = an[2];
      const vKeys = an[4] || [];
      for (const vk of vKeys) {
        const vn = tree[vk];
        if (!Array.isArray(vn)) continue;
        // [2, vCode, zhName, enName]
        const vCode = vn[1];
        const vName = vn[2];
        villageJobs.push({
          countyId: c.id,
          countyName: c.name,
          countyCode: c.code,
          dCode,
          dName,
          vCode,
          vName,
          url: `${BASE_URL}TV/${c.code}00${dCode}${vCode}0000.html`,
        });
      }
    }
  }

  console.log(`Fetching ${villageJobs.length} village/borough chief races across all 22 counties...`);
  const villageResults = await runPool(villageJobs, 50, async (job) => {
    const html = await fetchText(job.url);
    const parsed = parseCandidateTable(html);
    return { ...job, ...parsed };
  }, 'Villages');

  const villagesByCounty = {};
  const villageSeatStats = { national: { total: 0, elected: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 }, byCounty: {} };
  let totalVillageCands = 0;

  for (const res of villageResults) {
    if (!villagesByCounty[res.countyId]) {
      villagesByCounty[res.countyId] = {
        countyId: res.countyId,
        countyName: res.countyName,
        towns: {},
      };
      villageSeatStats.byCounty[res.countyId] = { total: 0, elected: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };
    }
    const cObj = villagesByCounty[res.countyId];
    if (!cObj.towns[res.dCode]) {
      cObj.towns[res.dCode] = {
        dCode: res.dCode,
        name: res.dName,
        stats: { total: 0, elected: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 },
        villages: [],
      };
    }

    const cands = res.candidates || [];
    totalVillageCands += cands.length;
    const winner = cands.find((x) => x.e) || null;
    const status = winner ? 'elected' : (cands.length >= 2 && cands[0].v === cands[1].v ? 'tie' : 'reelect');

    cObj.towns[res.dCode].stats.total++;
    villageSeatStats.national.total++;
    villageSeatStats.byCounty[res.countyId].total++;

    if (winner) {
      const b = ['KMT', 'DPP', 'TPP', 'IND'].includes(winner.p) ? winner.p : 'OTH';
      cObj.towns[res.dCode].stats.elected++;
      cObj.towns[res.dCode].stats[b]++;
      villageSeatStats.national.elected++;
      villageSeatStats.national[b]++;
      villageSeatStats.byCounty[res.countyId].elected++;
      villageSeatStats.byCounty[res.countyId][b]++;
    }

    cObj.towns[res.dCode].villages.push({
      vCode: res.vCode,
      name: res.vName,
      st: status === 'elected' ? 1 : status === 'tie' ? 2 : 3,
      cands,
    });
  }

  for (const [cid, data] of Object.entries(villagesByCounty)) {
    const townsArr = Object.values(data.towns).sort((a, b) => a.dCode.localeCompare(b.dCode));
    const payload = { countyId: cid, countyName: data.countyName, towns: townsArr };
    fs.writeFileSync(path.join(OUT_DIR, 'villages', `${cid}.json`), JSON.stringify(payload), 'utf8');
  }
  console.log(`Villages saved: ${villageResults.length} villages, ${totalVillageCands} candidates, ${villageSeatStats.national.elected} elected.`);

  // ===== 5. SAVE UNIFIED BLOC SUMMARY (BLUE/GREEN/WHITE/IND ACROSS ALL 4 LEVELS) =====
  const blocSummary = {
    source: '中央選舉委員會 115 年地方公職人員選舉計票資訊查詢網站 (vote.cec.gov.tw)',
    fetchedAt: new Date().toISOString(),
    counts: {
      councilorConstituencies: councilorResults.length,
      councilorCandidates: totalCouncilorCands,
      councilorElected: totalCouncilorElected,
      townshipRaces: townshipsList.length,
      townshipCandidates: totalTownshipCands,
      villageRaces: villageResults.length,
      villageCandidates: totalVillageCands,
      villageElected: villageSeatStats.national.elected,
    },
    national: {
      mayor: { votes: partyData.PC.national },
      councilor: { votes: partyData.PT.national, seats: councilSeatStats.national },
      township: { votes: partyData.PD.national, seats: townshipSeatStats.national },
      village: { votes: partyData.PV.national, seats: villageSeatStats.national },
    },
    byCounty: {},
  };

  for (const c of countyNodes) {
    blocSummary.byCounty[c.id] = {
      id: c.id,
      name: c.name,
      mayor: { votes: partyData.PC[c.id] || null },
      councilor: { votes: partyData.PT[c.id] || null, seats: councilSeatStats.byCounty[c.id] || null },
      township: { votes: partyData.PD[c.id] || null, seats: townshipSeatStats.byCounty[c.id] || null },
      village: { votes: partyData.PV[c.id] || null, seats: villageSeatStats.byCounty[c.id] || null },
    };
  }

  fs.writeFileSync(path.join(OUT_DIR, 'blocSummary.json'), JSON.stringify(blocSummary, null, 2), 'utf8');
  console.log('Saved public/data/blocSummary.json');
  console.log('National Council Seats:', councilSeatStats.national);
  console.log('National Township Seats:', townshipSeatStats.national);
  console.log('National Village Seats:', villageSeatStats.national);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
