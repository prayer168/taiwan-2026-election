import { COUNTIES, COUNTY_MAP, PARTY_META } from '../data/electionData.js';
import { BLOC_SUMMARY } from '../data/blocSummaryData.js';
import { fmt, partyBadge, renderCouncilsView } from './views.js';
import { escapeHtml, matchesTokens, normalizeSearchText, tokenizeQuery } from './searchUtils.js';

const BLOC_KEYS = [
  { key: 'KMT', label: '藍 · 國民黨', short: '藍', color: PARTY_META.KMT.color },
  { key: 'DPP', label: '綠 · 民進黨', short: '綠', color: PARTY_META.DPP.color },
  { key: 'TPP', label: '白 · 民眾黨', short: '白', color: PARTY_META.TPP.color },
  { key: 'IND', label: '無黨籍', short: '無', color: PARTY_META.IND.color },
  { key: 'OTH', label: '其他小黨', short: '他', color: PARTY_META.OTH.color },
];

export function renderBlocBar(pctObj, size = 'md') {
  return `
    <div class="stacked-bar ${size}">
      ${BLOC_KEYS.map((b) => {
        const w = pctObj?.[b.key] || 0;
        if (w <= 0) return '';
        return `<div class="sb-seg" style="width:${w}%;background:${b.color}" title="${b.label} ${w.toFixed(2)}%"></div>`;
      }).join('')}
    </div>
  `;
}

function seatsToPct(seatObj) {
  if (!seatObj) return { KMT: 0, DPP: 0, TPP: 0, IND: 0, OTH: 0 };
  const denom = seatObj.elected || seatObj.total || 1;
  return {
    KMT: +(((seatObj.KMT || 0) / denom) * 100).toFixed(2),
    DPP: +(((seatObj.DPP || 0) / denom) * 100).toFixed(2),
    TPP: +(((seatObj.TPP || 0) / denom) * 100).toFixed(2),
    IND: +(((seatObj.IND || 0) / denom) * 100).toFixed(2),
    OTH: +(((seatObj.OTH || 0) / denom) * 100).toFixed(2),
  };
}

// ===== 1. 藍綠白板塊總覽（四層級跨維度分析） =====
export function renderBlocOverviewView(state) {
  const mode = state.blocMode || 'votes'; // 'votes' | 'seats'
  const levelFilter = state.blocLevel || 'councilor'; // 'mayor' | 'councilor' | 'township' | 'village'
  const nat = BLOC_SUMMARY.national;

  const levels = [
    { key: 'mayor', title: '縣市長（22 席）', data: nat.mayor },
    { key: 'councilor', title: '縣市議員（919 席）', data: nat.councilor },
    { key: 'township', title: '鄉鎮市區長（204 席）', data: nat.township },
    { key: 'village', title: '村里長（7,767 選出）', data: nat.village },
  ];

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>2026 藍綠白政治板塊與得票百分比總覽</h1>
          <p class="view-subtitle">100% 依據中選會官方政黨得票與當選統計，橫向對比縣市長、縣市議員、鄉鎮市長與村里長四大層級政黨版圖</p>
        </div>
        <div class="header-actions-inline">
          <div class="seg-row compact">
            <button type="button" class="seg-btn ${mode === 'votes' ? 'active' : ''}" data-bloc-mode="votes">得票數與得票率 %</button>
            <button type="button" class="seg-btn ${mode === 'seats' ? 'active' : ''}" data-bloc-mode="seats">當選席次與占比 %</button>
          </div>
          <button type="button" class="btn-tactical primary" id="btn-open-council-3d">3D 議員藍綠白地圖 ↗</button>
        </div>
      </div>

      <div class="bloc-levels-grid">
        ${levels
          .map((lv) => {
            const isVotes = mode === 'votes';
            const pctObj = isVotes ? lv.data.votes.pct : seatsToPct(lv.data.seats);
            const totalText = isVotes
              ? `總有效票 ${fmt(lv.data.votes.totalVotes)} 票`
              : `總計 ${fmt(lv.data.seats.elected || lv.data.seats.total)} 席`;
            return `
              <article class="bloc-card">
                <div class="bc-head">
                  <h3>${lv.title}</h3>
                  <span class="bc-total">${totalText}</span>
                </div>
                ${renderBlocBar(pctObj, 'lg')}
                <div class="bc-rows">
                  ${BLOC_KEYS.map((b) => {
                    const val = isVotes ? lv.data.votes.votes[b.key] || 0 : lv.data.seats[b.key] || 0;
                    const p = pctObj[b.key] || 0;
                    if (val === 0 && b.key === 'OTH') return '';
                    return `
                      <div class="bc-row">
                        <span class="bc-lbl"><span class="tt-dot" style="background:${b.color}"></span>${b.label}</span>
                        <span class="bc-val num">${fmt(val)}${isVotes ? ' 票' : ' 席'}</span>
                        <strong class="bc-pct num" style="color:${b.color}">${p.toFixed(2)}%</strong>
                      </div>
                    `;
                  }).join('')}
                </div>
              </article>
            `;
          })
          .join('')}
      </div>

      <section class="panel-block">
        <div class="pb-head">
          <div>
            <h2>全台 22 縣市藍綠白得票率矩陣（含分裂投票觀察）</h2>
            <p class="sec-foot-note" style="margin-top:4px">比較各縣市「縣市長」與「縣市議員 / 鄉鎮長 / 村里長」的藍綠白得票百分比差異，點擊縣市立即飛鏡至 3D 地圖</p>
          </div>
          <div class="filter-pills" id="bloc-level-pills">
            ${[
              ['mayor', '縣市長得票 %'],
              ['councilor', '縣市議員得票 %'],
              ['township', '鄉鎮市區長得票 %'],
              ['village', '村里長得票 %'],
            ]
              .map(([k, lbl]) => `<button type="button" class="pill-btn ${levelFilter === k ? 'active' : ''}" data-bloc-level="${k}">${lbl}</button>`)
              .join('')}
          </div>
        </div>

        <div class="table-scroll">
          <table class="tactical-table">
            <thead>
              <tr>
                <th>縣市</th>
                <th class="num">總有效票</th>
                <th class="num" style="color:${PARTY_META.KMT.color}">藍 · 國民黨</th>
                <th class="num" style="color:${PARTY_META.DPP.color}">綠 · 民進黨</th>
                <th class="num" style="color:${PARTY_META.TPP.color}">白 · 民眾黨</th>
                <th class="num" style="color:${PARTY_META.IND.color}">無黨籍</th>
                <th class="num">其他小黨</th>
                <th>藍綠白比例分布</th>
                <th>市長 vs 議員對照</th>
              </tr>
            </thead>
            <tbody>
              ${COUNTIES.map((c) => {
                const cb = BLOC_SUMMARY.byCounty[c.id];
                const lvObj = cb?.[levelFilter]?.votes;
                const mayorTop = c.winnerParty;
                const councilPct = cb?.councilor?.votes?.pct || {};
                const councilTop = ['KMT', 'DPP', 'TPP', 'IND'].sort((a, b) => (councilPct[b] || 0) - (councilPct[a] || 0))[0];
                const isSplit = mayorTop !== councilTop && councilTop !== 'IND';

                if (!lvObj || lvObj.totalVotes === 0) {
                  return `
                    <tr class="clickable-row" data-jump-county="${c.id}">
                      <td><strong>${c.name}</strong></td>
                      <td colspan="7" class="muted">本市無鄉鎮市長選舉（直轄市或省轄市）</td>
                      <td>${partyBadge(mayorTop)} / 議員 ${partyBadge(councilTop)}</td>
                    </tr>
                  `;
                }

                const p = lvObj.pct;
                return `
                  <tr class="clickable-row" data-jump-county="${c.id}">
                    <td><strong>${c.name}</strong></td>
                    <td class="num muted">${fmt(lvObj.totalVotes)}</td>
                    <td class="num"><strong style="color:${PARTY_META.KMT.color}">${p.KMT.toFixed(1)}%</strong> <small class="muted">(${fmt(lvObj.votes.KMT)})</small></td>
                    <td class="num"><strong style="color:${PARTY_META.DPP.color}">${p.DPP.toFixed(1)}%</strong> <small class="muted">(${fmt(lvObj.votes.DPP)})</small></td>
                    <td class="num">${p.TPP > 0 ? `<strong style="color:${PARTY_META.TPP.color}">${p.TPP.toFixed(1)}%</strong>` : '<span class="muted">0.0%</span>'}</td>
                    <td class="num">${p.IND.toFixed(1)}%</td>
                    <td class="num muted">${p.OTH.toFixed(1)}%</td>
                    <td class="bar-cell">${renderBlocBar(p, 'sm')}</td>
                    <td>
                      ${
                        isSplit
                          ? `<span class="meta-chip chip-amber">分裂：市長${PARTY_META[mayorTop].short} / 議員${PARTY_META[councilTop].short}</span>`
                          : `<span class="muted">市長${PARTY_META[mayorTop].short} · 議員${PARTY_META[councilTop].short}</span>`
                      }
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}

// ===== 2. 縣市議員完整名單與得票數（1,493 名候選人 / 919 席當選） =====
export function renderCouncilorRosterView(state, allCouncilors) {
  const subView = state.councilSubView || 'roster'; // 'roster' | 'matrix'
  const selectedCounty = state.councilCounty || 'taipei';
  const selectedDist = state.councilDist || 'all';
  const partyFilter = state.councilParty || 'all';
  const electedOnly = !!state.councilElectedOnly;
  const query = (state.councilQuery || '').trim();
  const tokens = tokenizeQuery(query);
  const q = tokens.length > 0;

  if (subView === 'matrix') {
    return `
      <div class="view-container">
        <div class="subtab-strip">
          <button type="button" class="subtab-btn" data-council-sub="roster">候選人與選區完整開票（1,493 人 / 919 席）</button>
          <button type="button" class="subtab-btn active" data-council-sub="matrix">22 縣市議會席次矩陣與鄉鎮總計</button>
        </div>
      </div>
      ${renderCouncilsView()}
    `;
  }

  const natVotes = BLOC_SUMMARY.national.councilor.votes;
  const natSeats = BLOC_SUMMARY.national.councilor.seats;

  if (!allCouncilors) {
    return `
      <div class="view-container">
        <div class="loading-box">正在載入中選會全台 22 縣市 1,493 位議員候選人完整開票資料…</div>
      </div>
    `;
  }

  // Determine active counties & districts
  const restrictToDistrict = selectedCounty !== 'all' && selectedDist !== 'all';
  const countyList =
    restrictToDistrict
      ? [allCouncilors[selectedCounty]].filter(Boolean)
      : selectedCounty === 'all' || q
        ? Object.values(allCouncilors)
        : [allCouncilors[selectedCounty]].filter(Boolean);
  const activeCountyObj = selectedCounty !== 'all' ? allCouncilors[selectedCounty] : null;
  const countyBloc = selectedCounty !== 'all' ? BLOC_SUMMARY.byCounty[selectedCounty]?.councilor : BLOC_SUMMARY.national.councilor;

  const matchedDistricts = [];
  let matchedCandCount = 0;
  let matchedElectedCount = 0;

  for (const cObj of countyList) {
    for (const dist of cObj.districts) {
      if (restrictToDistrict && dist.id !== selectedDist) continue;
      const filteredCands = dist.candidates.filter((cand) => {
        if (electedOnly && !cand.e) return false;
        if (partyFilter !== 'all') {
          if (partyFilter === 'OTH') {
            if (['KMT', 'DPP', 'TPP', 'IND'].includes(cand.p)) return false;
          } else if (cand.p !== partyFilter) {
            return false;
          }
        }
        if (q) {
          const hay = normalizeSearchText(`${cObj.countyName} ${dist.label} ${(dist.areas || []).join(' ')} ${cand.name} ${cand.pl}`);
          if (!matchesTokens(hay, tokens)) return false;
        }
        return true;
      });
      if (filteredCands.length > 0) {
        matchedCandCount += filteredCands.length;
        matchedElectedCount += filteredCands.filter((x) => x.e).length;
        matchedDistricts.push({ countyId: cObj.countyId, countyName: cObj.countyName, dist, candidates: filteredCands });
      }
    }
  }

  const shownDistricts = matchedDistricts.slice(0, 60);

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>全台 22 縣市議員完整名單與得票數</h1>
          <p class="view-subtitle">收錄中選會 221 個選舉區（含平地／山地原住民）、1,493 位候選人精確得票與 919 席當選名單</p>
        </div>
        <div class="subtab-strip inline">
          <button type="button" class="subtab-btn active" data-council-sub="roster">候選人完整開票</button>
          <button type="button" class="subtab-btn" data-council-sub="matrix">22 縣市議會矩陣</button>
        </div>
      </div>

      <section class="panel-block compact-panel">
        <div class="pb-head">
          <h2>${activeCountyObj && !q ? `${activeCountyObj.countyName}議會藍綠白板塊` : '全國 919 席議員藍綠白得票與席次板塊'}</h2>
          <span class="pb-meta">總有效票 ${fmt(countyBloc.votes.totalVotes)} 票 · 應選 ${countyBloc.seats.total} 席</span>
        </div>
        ${renderBlocBar(countyBloc.votes.pct, 'md')}
        <div class="bloc-inline-stats">
          ${BLOC_KEYS.map((b) => {
            const vPct = countyBloc.votes.pct[b.key] || 0;
            const seats = countyBloc.seats[b.key] || 0;
            const sPct = ((seats / (countyBloc.seats.total || 1)) * 100).toFixed(1);
            return `
              <div class="bis-item">
                <span class="tt-dot" style="background:${b.color}"></span>
                <span class="bis-lbl">${b.label}</span>
                <strong class="num" style="color:${b.color}">${vPct.toFixed(2)}% 得票</strong>
                <span class="bis-seat num">${seats} 席 (${sPct}%)</span>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <div class="toolbar-row rwd-toolbar">
        <select id="council-county-sel" class="tactical-select" aria-label="選擇縣市">
          <option value="all" ${selectedCounty === 'all' ? 'selected' : ''}>全部 22 縣市</option>
          ${COUNTIES.map((c) => `<option value="${c.id}" ${selectedCounty === c.id ? 'selected' : ''}>${c.name}（${c.council.total} 席）</option>`).join('')}
        </select>

        ${
          activeCountyObj
            ? `<select id="council-dist-sel" class="tactical-select" aria-label="選擇選區">
                <option value="all" ${selectedDist === 'all' ? 'selected' : ''}>全部選區（${activeCountyObj.districts.length} 區）</option>
                ${activeCountyObj.districts
                  .map((d) => `<option value="${d.id}" ${selectedDist === d.id ? 'selected' : ''}>${d.label} · 應選${d.quota}</option>`)
                  .join('')}
              </select>`
            : ''
        }

        <div class="search-wrap">
          <input type="search" id="council-search" class="tactical-input" placeholder="全台即時搜尋議員姓名、選區或行政區..." value="${escapeHtml(query)}" />
        </div>

        <label class="check-pill">
          <input type="checkbox" id="council-elected-only" ${electedOnly ? 'checked' : ''} />
          <span>僅顯示當選</span>
        </label>
      </div>

      <div class="filter-pills" id="council-party-pills">
        ${[
          ['all', '全部政黨'],
          ['KMT', `藍 國民黨 (${natSeats.KMT}席)`],
          ['DPP', `綠 民進黨 (${natSeats.DPP}席)`],
          ['TPP', `白 民眾黨 (${natSeats.TPP}席)`],
          ['IND', `無黨籍 (${natSeats.IND}席)`],
          ['OTH', `小黨 (${natSeats.OTH}席)`],
        ]
          .map(([k, lbl]) => `<button type="button" class="pill-btn ${partyFilter === k ? 'active' : ''}" data-cparty="${k}">${lbl}</button>`)
          .join('')}
        <span class="match-counter">符合：<strong>${fmt(matchedCandCount)}</strong> 位候選人（當選 ${fmt(matchedElectedCount)} 席）</span>
      </div>

      <div class="roster-districts-grid">
        ${
          shownDistricts.length === 0
            ? '<div class="empty-state">查無符合條件的議員候選人</div>'
            : shownDistricts
                .map(
                  ({ countyId, countyName, dist, candidates }) => `
                  <article class="dist-card">
                    <div class="dc-head">
                      <div>
                        <span class="dc-county">${countyName}</span>
                        <h3>${dist.label}</h3>
                      </div>
                      <span class="meta-chip chip-cyan">應選 ${dist.quota} 席</span>
                    </div>
                    <div class="dc-cands">
                      ${candidates
                        .map((cand) => {
                          const cm = PARTY_META[cand.p] || PARTY_META.OTH;
                          return `
                            <div class="dc-row ${cand.e ? 'is-elected' : ''}">
                              <div class="dc-main">
                                <span class="cand-rank">${cand.no}</span>
                                <span class="dc-name">${cand.name}</span>
                                <span class="dc-gender">${cand.g}</span>
                                ${partyBadge(cand.p, cand.pl)}
                                ${cand.e ? `<span class="elected-pill" style="--pc:${cm.color}">${cand.m === '婦女保障' ? '● 婦女保障' : '◎ 當選'}</span>` : ''}
                              </div>
                              <div class="dc-nums">
                                <span class="num">${fmt(cand.v)} 票</span>
                                <strong class="num">${cand.r.toFixed(2)}%</strong>
                              </div>
                              <div class="bar-track thin">
                                <div class="bar-fill" style="width:${Math.min(100, cand.r * 2.2)}%;background:${cm.color}"></div>
                              </div>
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </article>
                `
                )
                .join('')
        }
      </div>
      ${
        matchedDistricts.length > 60
          ? `<div class="sec-foot-note" style="text-align:center">目前顯示前 60 個選區（共 ${matchedDistricts.length} 個選區），請選擇特定縣市或輸入關鍵字精準查詢。</div>`
          : ''
      }
    </div>
  `;
}

// ===== 3. 鄉鎮市長（204 區）與 村里長（7,776 村里）完整名單 =====
export function renderGrassrootsRosterView(state, townshipsData, countyVillageData, villageLoading) {
  const sub = state.grassrootsSub || 'townships'; // 'townships' | 'villages'

  if (sub === 'townships') {
    const selectedCounty = state.townCounty || 'all';
    const partyFilter = state.townParty || 'all';
    const query = (state.townQuery || '').trim();
    const tokens = tokenizeQuery(query);

    const natT = BLOC_SUMMARY.national.township;
    const countiesWithTownships = COUNTIES.filter((c) => BLOC_SUMMARY.byCounty[c.id]?.township?.seats?.total > 0);

    if (!townshipsData) {
      return `<div class="view-container"><div class="loading-box">正在載入全台 204 鄉鎮市區長完整開票名單…</div></div>`;
    }

    const filtered = townshipsData.filter((t) => {
      if (selectedCounty !== 'all' && t.countyId !== selectedCounty) return false;
      if (partyFilter !== 'all') {
        const winner = t.candidates.find((x) => x.e) || t.candidates[0];
        if (!winner) return false;
        if (partyFilter === 'OTH') {
          if (['KMT', 'DPP', 'TPP', 'IND'].includes(winner.p)) return false;
        } else if (winner.p !== partyFilter) {
          return false;
        }
      }
      if (tokens.length > 0) {
        const hay = normalizeSearchText(`${t.countyName} ${t.name} ${t.candidates.map((x) => `${x.name} ${x.pl}`).join(' ')}`);
        if (!matchesTokens(hay, tokens)) return false;
      }
      return true;
    });

    const activeBloc = selectedCounty !== 'all' ? BLOC_SUMMARY.byCounty[selectedCounty]?.township : natT;

    return `
      <div class="view-container">
        <div class="view-header">
          <div>
            <h1>全台鄉鎮市長與村里長完整名單與得票數</h1>
            <p class="view-subtitle">涵蓋 198 鄉鎮市長、6 直轄市山地原住民區長（共 204 區 / 476 人）及全台 7,776 村里長開票資料</p>
          </div>
          <div class="subtab-strip inline">
            <button type="button" class="subtab-btn active" data-grass-sub="townships">鄉鎮市區長（204 區）</button>
            <button type="button" class="subtab-btn" data-grass-sub="villages">村里長查詢（7,776 村里）</button>
          </div>
        </div>

        <section class="panel-block compact-panel">
          <div class="pb-head">
            <h2>${selectedCounty !== 'all' ? `${COUNTY_MAP[selectedCounty]?.name}鄉鎮市區長藍綠白板塊` : '全國 204 席鄉鎮市區長藍綠白板塊'}</h2>
            <span class="pb-meta">總有效票 ${fmt(activeBloc.votes.totalVotes)} 票 · 應選 ${activeBloc.seats.total} 席</span>
          </div>
          ${renderBlocBar(activeBloc.votes.pct, 'md')}
          <div class="bloc-inline-stats">
            ${BLOC_KEYS.slice(0, 4).map((b) => {
              const vPct = activeBloc.votes.pct[b.key] || 0;
              const seats = activeBloc.seats[b.key] || 0;
              const sPct = ((seats / (activeBloc.seats.total || 1)) * 100).toFixed(1);
              return `
                <div class="bis-item">
                  <span class="tt-dot" style="background:${b.color}"></span>
                  <span class="bis-lbl">${b.label}</span>
                  <strong class="num" style="color:${b.color}">${vPct.toFixed(2)}% 得票</strong>
                  <span class="bis-seat num">${seats} 席 (${sPct}%)</span>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <div class="toolbar-row rwd-toolbar">
          <select id="town-county-sel" class="tactical-select" aria-label="篩選縣市">
            <option value="all" ${selectedCounty === 'all' ? 'selected' : ''}>全部 17 縣市（204 鄉鎮市區）</option>
            ${countiesWithTownships
              .map((c) => `<option value="${c.id}" ${selectedCounty === c.id ? 'selected' : ''}>${c.name}（${BLOC_SUMMARY.byCounty[c.id].township.seats.total} 區）</option>`)
              .join('')}
          </select>

          <div class="search-wrap">
            <input type="search" id="town-search" class="tactical-input" placeholder="搜尋鄉鎮市區名（如竹北、頭份、斗六）或候選人姓名..." value="${escapeHtml(query)}" />
          </div>
        </div>

        <div class="filter-pills" id="town-party-pills">
          ${[
            ['all', `全部 (${natT.seats.total})`],
            ['IND', `無黨籍當選 (${natT.seats.IND})`],
            ['KMT', `藍 國民黨當選 (${natT.seats.KMT})`],
            ['DPP', `綠 民進黨當選 (${natT.seats.DPP})`],
          ]
            .map(([k, lbl]) => `<button type="button" class="pill-btn ${partyFilter === k ? 'active' : ''}" data-tparty="${k}">${lbl}</button>`)
            .join('')}
          <span class="match-counter">顯示 <strong>${filtered.length}</strong> 個鄉鎮市區</span>
        </div>

        <div class="county-cards-grid">
          ${
            filtered.length === 0
              ? '<div class="empty-state">查無符合條件的鄉鎮市區或候選人</div>'
              : filtered
                  .map((t) => {
                    return `
                      <article class="dist-card">
                        <div class="dc-head">
                          <div>
                            <span class="dc-county">${t.countyName}${t.isIndig ? ' · 山地原住民區' : ''}</span>
                            <h3>${t.name}</h3>
                          </div>
                          <span class="meta-chip">${t.candidates.length} 人參選</span>
                        </div>
                        <div class="dc-cands">
                          ${t.candidates
                            .map((cand) => {
                              const cm = PARTY_META[cand.p] || PARTY_META.OTH;
                              return `
                                <div class="dc-row ${cand.e ? 'is-elected' : ''}">
                                  <div class="dc-main">
                                    <span class="cand-rank">${cand.no}</span>
                                    <span class="dc-name">${cand.name}</span>
                                    <span class="dc-gender">${cand.g}</span>
                                    ${partyBadge(cand.p, cand.pl)}
                                    ${cand.e ? `<span class="elected-pill" style="--pc:${cm.color}">◎ 當選</span>` : ''}
                                  </div>
                                  <div class="dc-nums">
                                    <span class="num">${fmt(cand.v)} 票</span>
                                    <strong class="num">${cand.r.toFixed(2)}%</strong>
                                  </div>
                                  <div class="bar-track thin">
                                    <div class="bar-fill" style="width:${cand.r}%;background:${cm.color}"></div>
                                  </div>
                                </div>
                              `;
                            })
                            .join('')}
                        </div>
                      </article>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;
  }

  // ===== Sub-tab B: 村里長查詢（按縣市按需載入） =====
  const vCounty = state.villageCounty || 'taipei';
  const vTown = state.villageTown || 'all';
  const vParty = state.villageParty || 'all';
  const vQuery = (state.villageQuery || '').trim();
  const vTokens = tokenizeQuery(vQuery);

  const natV = BLOC_SUMMARY.national.village;
  const countyVBloc = BLOC_SUMMARY.byCounty[vCounty]?.village;
  const loadedMeta = countyVBloc?.loadedMeta || { total: 0, loaded: 0, candidates: 0 };

  let villagesHtml = '';
  let townOptionsHtml = '';
  let matchCount = 0;

  if (villageLoading || !countyVillageData) {
    villagesHtml = `<div class="loading-box">正在載入 ${COUNTY_MAP[vCounty]?.name || ''} 村里長開票資料…</div>`;
  } else {
    townOptionsHtml = countyVillageData.towns
      .map((t) => `<option value="${t.dCode}" ${vTown === t.dCode ? 'selected' : ''}>${t.name}（${t.villages.length} 里 · 已匯入 ${t.stats.loaded}）</option>`)
      .join('');

    const rows = [];
    for (const town of countyVillageData.towns) {
      if (vTown !== 'all' && town.dCode !== vTown) continue;
      for (const vil of town.villages) {
        if (vParty !== 'all') {
          const w = vil.cands.find((x) => x.e) || vil.cands[0];
          if (!w) continue;
          if (vParty === 'OTH') {
            if (['KMT', 'DPP', 'TPP', 'IND'].includes(w.p)) continue;
          } else if (w.p !== vParty) {
            continue;
          }
        }
        if (vTokens.length > 0) {
          const hay = normalizeSearchText(`${countyVillageData.countyName} ${town.name} ${vil.name} ${vil.cands.map((x) => `${x.name} ${x.pl}`).join(' ')}`);
          if (!matchesTokens(hay, vTokens)) continue;
        }
        rows.push({ town, vil });
      }
    }
    matchCount = rows.length;
    const shown = rows.slice(0, 90);

    if (shown.length === 0) {
      villagesHtml = '<div class="empty-state">查無符合條件的村里或候選人</div>';
    } else {
      villagesHtml = `
        <div class="village-grid">
          ${shown
            .map(({ town, vil }) => {
              const cecUrl = `https://vote.cec.gov.tw/2026-local/zh-TW/TV/${countyVillageData.countyCode}00${town.dCode}${vil.vCode}0000.html`;
              if (vil.st === 3 && vil.cands.length === 0) {
                return `
                  <article class="dist-card is-pending">
                    <div class="dc-head">
                      <div>
                        <span class="dc-county">${countyVillageData.countyName} ${town.name}</span>
                        <h3>${vil.name}</h3>
                      </div>
                      <span class="tag-alert">另行公告 / 重行選舉</span>
                    </div>
                    <p class="sec-foot-note">本村里於中選會 2026 開票系統無一般計票表（無人登記或依法重行選舉／暫停選舉）。</p>
                    <a href="${cecUrl}" target="_blank" rel="noopener noreferrer" class="btn-3d-jump" style="align-self:flex-start;text-decoration:none">查閱中選會 ${vil.name} 頁面 ↗</a>
                  </article>
                `;
              }
              if (vil.st === 0 || vil.cands.length === 0) {
                return `
                  <article class="dist-card is-pending">
                    <div class="dc-head">
                      <div>
                        <span class="dc-county">${countyVillageData.countyName} ${town.name}</span>
                        <h3>${vil.name}</h3>
                      </div>
                      <span class="meta-chip">中選會同步中</span>
                    </div>
                    <p class="sec-foot-note">本村里細部票數正由中選會 CDN 同步中，可直接開啟中選會官方計票頁查詢即時結果。</p>
                    <a href="${cecUrl}" target="_blank" rel="noopener noreferrer" class="btn-3d-jump" style="align-self:flex-start;text-decoration:none">開啟中選會 ${vil.name} 計票頁 ↗</a>
                  </article>
                `;
              }
              return `
                <article class="dist-card">
                  <div class="dc-head">
                    <div>
                      <span class="dc-county">${countyVillageData.countyName} ${town.name}</span>
                      <h3>${vil.name}</h3>
                    </div>
                    ${vil.st === 2 ? '<span class="tag-alert">同票待抽籤 / 重選</span>' : `<span class="meta-chip">${vil.cands.length} 人參選</span>`}
                  </div>
                  <div class="dc-cands">
                    ${vil.cands
                      .map((cand) => {
                        const cm = PARTY_META[cand.p] || PARTY_META.OTH;
                        return `
                          <div class="dc-row ${cand.e ? 'is-elected' : ''}">
                            <div class="dc-main">
                              <span class="cand-rank">${cand.no}</span>
                              <span class="dc-name">${cand.name}</span>
                              <span class="dc-gender">${cand.g}</span>
                              ${partyBadge(cand.p, cand.pl)}
                              ${cand.e ? `<span class="elected-pill" style="--pc:${cm.color}">◎ 當選</span>` : ''}
                            </div>
                            <div class="dc-nums">
                              <span class="num">${fmt(cand.v)} 票</span>
                              <strong class="num">${cand.r.toFixed(2)}%</strong>
                            </div>
                            <div class="bar-track thin">
                              <div class="bar-fill" style="width:${cand.r}%;background:${cm.color}"></div>
                            </div>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
        ${
          rows.length > 90
            ? `<div class="sec-foot-note" style="text-align:center;margin-top:8px">目前顯示前 90 村里（符合共 ${rows.length} 村里），請選擇「鄉鎮市區」或輸入村里／候選人姓名快速篩選。</div>`
            : ''
        }
      `;
    }
  }

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>全台村（里）長開票名單與藍綠白板塊</h1>
          <p class="view-subtitle">100% 完整收錄全台 22 縣市 ${fmt(BLOC_SUMMARY.counts.villageLoaded)} 村里開票名單（共 ${fmt(BLOC_SUMMARY.counts.villageCandidatesLoaded)} 名候選人 · 選出 ${fmt(BLOC_SUMMARY.national.village.seats.elected)} 席：無黨 ${fmt(BLOC_SUMMARY.national.village.seats.IND)}、藍 ${fmt(BLOC_SUMMARY.national.village.seats.KMT)}、綠 ${fmt(BLOC_SUMMARY.national.village.seats.DPP)}、白 ${fmt(BLOC_SUMMARY.national.village.seats.TPP)}、他 ${fmt(BLOC_SUMMARY.national.village.seats.OTH)}）</p>
        </div>
        <div class="subtab-strip inline">
          <button type="button" class="subtab-btn" data-grass-sub="townships">鄉鎮市區長（204 區）</button>
          <button type="button" class="subtab-btn active" data-grass-sub="villages">村里長查詢（${fmt(BLOC_SUMMARY.counts.villageLoaded)} 村里）</button>
        </div>
      </div>

      <section class="panel-block compact-panel">
        <div class="pb-head">
          <h2>${COUNTY_MAP[vCounty]?.name}村里長官方政黨得票板塊（中選會統計）</h2>
          <span class="pb-meta">總有效票 ${fmt(countyVBloc?.votes?.totalVotes || 0)} 票 · 細部名單已匯入 ${loadedMeta.loaded} / ${loadedMeta.total} 村里</span>
        </div>
        ${renderBlocBar(countyVBloc?.votes?.pct, 'md')}
        <div class="bloc-inline-stats">
          ${BLOC_KEYS.slice(0, 4).map((b) => {
            const p = countyVBloc?.votes?.pct?.[b.key] || 0;
            const v = countyVBloc?.votes?.votes?.[b.key] || 0;
            return `
              <div class="bis-item">
                <span class="tt-dot" style="background:${b.color}"></span>
                <span class="bis-lbl">${b.label}</span>
                <strong class="num" style="color:${b.color}">${p.toFixed(2)}%</strong>
                <span class="bis-seat num">${fmt(v)} 票</span>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <div class="toolbar-row rwd-toolbar">
        <select id="vil-county-sel" class="tactical-select" aria-label="選擇縣市">
          ${COUNTIES.map((c) => {
            const m = BLOC_SUMMARY.byCounty[c.id]?.village?.loadedMeta || { total: 0, loaded: 0 };
            return `<option value="${c.id}" ${vCounty === c.id ? 'selected' : ''}>${c.name}（已匯入 ${m.loaded}/${m.total} 村里）</option>`;
          }).join('')}
        </select>

        <select id="vil-town-sel" class="tactical-select" aria-label="選擇鄉鎮市區">
          <option value="all" ${vTown === 'all' ? 'selected' : ''}>全部鄉鎮市區</option>
          ${townOptionsHtml}
        </select>

        <div class="search-wrap">
          <input type="search" id="vil-search" class="tactical-input" placeholder="搜尋村里名稱（如莊敬里）或候選人姓名..." value="${escapeHtml(vQuery)}" />
        </div>
      </div>

      <div class="filter-pills" id="vil-party-pills">
        ${[
          ['all', '全部村里'],
          ['IND', '無黨籍當選'],
          ['KMT', '藍 國民黨當選'],
          ['DPP', '綠 民進黨當選'],
          ['TPP', '白 民眾黨當選'],
        ]
          .map(([k, lbl]) => `<button type="button" class="pill-btn ${vParty === k ? 'active' : ''}" data-vparty="${k}">${lbl}</button>`)
          .join('')}
        <span class="match-counter">本縣市符合 <strong>${fmt(matchCount)}</strong> 村里（全國總計：無黨 87.3% · 藍 10.4% · 綠 2.2%）</span>
      </div>

      ${villagesHtml}
    </div>
  `;
}
