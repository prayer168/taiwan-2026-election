import fs from 'fs';
import path from 'path';

const BASE_URL = 'https://vote.cec.gov.tw/2026-local/zh-TW/';
const DATA_DIR = path.resolve('public/data');
const VILLAGE_DIR = path.join(DATA_DIR, 'villages');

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
    KMT: '國民黨', DPP: '民進黨', TPP: '民眾黨', IND: '無黨籍',
    NPP: '時代力量', PFP: '親民黨', LP: '勞動黨', NP: '新黨',
    TSU: '台聯黨', SDP: '社民黨',
  };
  return map[code] || (raw || '').trim() || '其他政黨';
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

function parseCandidateTable(html) {
  if (!html) return null;
  const tbodyMatch = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
  if (!tbodyMatch) return null;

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
    const mark = tds[0];
    const no = parseIntSafe(tds[1]);
    const name = tds[2];
    const gender = tds[3];
    const votes = parseIntSafe(tds[4]);
    const pct = parseFloatSafe(tds[5]);
    const rawParty = tds[6];
    const party = normalizePartyCode(rawParty);
    const isElected = mark.includes('◎') || mark.includes('●');
    candidates.push({
      no,
      name,
      g: gender,
      p: party,
      pl: shortPartyLabel(rawParty),
      v: votes,
      r: pct,
      e: isElected ? 1 : 0,
      m: mark.includes('●') ? '婦女保障' : (mark && mark !== '◎' && mark !== '-' ? mark : ''),
    });
  }
  candidates.sort((a, b) => b.v - a.v || a.no - b.no);
  return candidates;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let globalBackoffUntil = 0;
let hit307Count = 0;

async function fetchVillagePolite(url) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const now = Date.now();
    if (globalBackoffUntil > now) {
      await sleep(globalBackoffUntil - now + Math.random() * 250);
    }
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-TW,zh;q=0.9',
        },
      });
      if (res.status === 404) return { status: 404, cands: [] };
      if (res.status === 307 || res.status === 302 || res.status === 429 || res.status >= 500) {
        hit307Count++;
        const waitMs = Math.min(12000, 1200 * attempt + Math.random() * 600);
        globalBackoffUntil = Math.max(globalBackoffUntil, Date.now() + waitMs);
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) {
        await sleep(600 * attempt);
        continue;
      }
      const html = await res.text();
      if (!html.includes('<tbody>')) {
        // Occasionally CDN returns soft redirect or empty shell; retry
        await sleep(800 * attempt);
        continue;
      }
      const cands = parseCandidateTable(html);
      if (cands && cands.length > 0) return { status: 200, cands };
      return { status: 204, cands: [] };
    } catch (err) {
      await sleep(800 * attempt);
    }
  }
  return { status: 0, cands: [] };
}

function recomputeCountyStats(data) {
  let cTotal = 0, cLoaded = 0, cCands = 0, cElected = 0;
  const cSeats = { total: 0, elected: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };

  for (const town of data.towns) {
    const ts = { total: 0, elected: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0, loaded: 0 };
    for (const v of town.villages) {
      ts.total++;
      cTotal++;
      cSeats.total++;
      if (v.cands && v.cands.length > 0) {
        ts.loaded++;
        cLoaded++;
        cCands += v.cands.length;
        const winner = v.cands.find((x) => x.e === 1) || null;
        if (winner) {
          v.st = 1;
          ts.elected++;
          cElected++;
          cSeats.elected++;
          const b = ['KMT', 'DPP', 'TPP', 'IND'].includes(winner.p) ? winner.p : 'OTH';
          ts[b]++;
          cSeats[b]++;
        } else {
          v.st = 2; // tie / draw / uncontested re-election
        }
      } else if (v.st !== 3) {
        v.st = 0;
      }
    }
    town.stats = ts;
  }
  data.summary = { total: cTotal, loaded: cLoaded, candidates: cCands, elected: cElected };
  return cSeats;
}

async function processCounty(file, concurrency = 10) {
  const full = path.join(VILLAGE_DIR, file);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  const cCode = data.countyCode;

  const missing = [];
  for (const town of data.towns) {
    for (const v of town.villages) {
      if (!v.cands || v.cands.length === 0) {
        if (v.st === 3) continue; // confirmed no-race / 404
        missing.push({
          town,
          v,
          url: `${BASE_URL}TV/${cCode}00${town.dCode}${v.vCode}0000.html`,
        });
      }
    }
  }

  if (missing.length === 0) {
    const seats = recomputeCountyStats(data);
    fs.writeFileSync(full, JSON.stringify(data), 'utf8');
    console.log(`[SKIP] ${data.countyName} (${file}): already ${data.summary.loaded}/${data.summary.total}`);
    return { countyId: data.countyId, summary: data.summary, seats };
  }

  console.log(`[SYNC] ${data.countyName} (${file}): fetching ${missing.length} missing villages (concurrency=${concurrency})...`);
  let nextIdx = 0;
  let fetched = 0;
  let okCount = 0;
  let notFoundCount = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= missing.length) break;
      const item = missing[idx];
      const res = await fetchVillagePolite(item.url);
      if (res.status === 200 && res.cands.length > 0) {
        item.v.cands = res.cands;
        item.v.st = res.cands.some((x) => x.e === 1) ? 1 : 2;
        okCount++;
      } else if (res.status === 404 || res.status === 204) {
        item.v.cands = [];
        item.v.st = 3; // confirmed no candidate / deferred election on CEC
        notFoundCount++;
      }
      fetched++;
      // Polite micro-pacing to stay below HiNetCDN rate trigger
      await sleep(35 + Math.random() * 35);
      if (fetched % 100 === 0 || fetched === missing.length) {
        // Save incremental checkpoint every 100 villages
        recomputeCountyStats(data);
        fs.writeFileSync(full, JSON.stringify(data), 'utf8');
        console.log(`  -> ${data.countyName}: ${fetched}/${missing.length} (ok=${okCount}, noRace=${notFoundCount}, 307s=${hit307Count})`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, () => worker()));
  const seats = recomputeCountyStats(data);
  fs.writeFileSync(full, JSON.stringify(data), 'utf8');
  console.log(`[DONE] ${data.countyName}: loaded=${data.summary.loaded}/${data.summary.total} (cands=${data.summary.candidates})`);
  return { countyId: data.countyId, summary: data.summary, seats };
}

async function main() {
  const files = fs.readdirSync(VILLAGE_DIR).filter((f) => f.endsWith('.json')).sort();
  const countyResults = {};
  const natVillageSeats = { total: 0, elected: 0, KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0, loadedVillages: 0 };
  let totalV = 0, totalLoaded = 0, totalCands = 0;

  for (const file of files) {
    const res = await processCounty(file, 10);
    countyResults[res.countyId] = res;
    totalV += res.summary.total;
    totalLoaded += res.summary.loaded;
    totalCands += res.summary.candidates;
    natVillageSeats.total += res.seats.total;
    natVillageSeats.elected += res.seats.elected;
    natVillageSeats.KMT += res.seats.KMT;
    natVillageSeats.DPP += res.seats.DPP;
    natVillageSeats.TPP += res.seats.TPP;
    natVillageSeats.IND += res.seats.IND;
    natVillageSeats.OTH += res.seats.OTH;
    natVillageSeats.loadedVillages += res.summary.loaded;
  }

  // Update blocSummary.json with exact per-county & national village rosters
  const blocPath = path.join(DATA_DIR, 'blocSummary.json');
  const bloc = JSON.parse(fs.readFileSync(blocPath, 'utf8'));
  bloc.fetchedAt = new Date().toISOString();
  bloc.counts.villageTotal = totalV;
  bloc.counts.villageLoaded = totalLoaded;
  bloc.counts.villageCandidatesLoaded = totalCands;
  bloc.counts.villageRaces = totalV;
  bloc.counts.villageCandidates = totalCands;
  bloc.counts.villageElected = natVillageSeats.elected;
  bloc.national.village.seats = natVillageSeats;

  for (const [cid, cObj] of Object.entries(bloc.byCounty)) {
    if (countyResults[cid]) {
      cObj.village.seats = countyResults[cid].seats;
      cObj.village.loadedMeta = countyResults[cid].summary;
    }
  }

  fs.writeFileSync(blocPath, JSON.stringify(bloc, null, 2), 'utf8');
  console.log('=== ALL 22 COUNTIES SYNC FINISHED ===');
  console.log(`Villages loaded: ${totalLoaded}/${totalV} (${totalCands} candidates, ${natVillageSeats.elected} elected), total 307s: ${hit307Count}`);
  console.log('National Village Seats:', natVillageSeats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
