import { COUNTIES, COUNTY_MAP, NATIONAL_SUMMARY, PARTY_META } from '../data/electionData.js';
import { BLOC_SUMMARY } from '../data/blocSummaryData.js';
import { escapeHtml, matchesTokens, normalizeSearchText, tokenizeQuery } from './searchUtils.js';

export function fmt(n) {
  return Number(n).toLocaleString('zh-TW');
}

export function partyBadge(partyCode, customLabel = null) {
  const m = PARTY_META[partyCode] || PARTY_META.OTH;
  const label = customLabel || m.short;
  return `<span class="party-badge" style="--pc:${m.color}">${label}</span>`;
}

export function renderHoverTooltip(county, layerMode, compareYear) {
  const pm = PARTY_META[county.winnerParty];
  const top2 = county.candidates.slice(0, 2);
  const bloc = BLOC_SUMMARY.byCounty[county.id];

  let modeLine = '';
  if (layerMode === 'turnout') {
    modeLine = `<div class="tt-highlight"><span>投票率</span><strong>${county.turnout.toFixed(2)}%</strong></div>`;
  } else if (layerMode === 'referendum') {
    const r = county.referendum22;
    modeLine = `<div class="tt-highlight"><span>公投同意率</span><strong style="color:#f59e0b">${r.agreePct.toFixed(2)}%</strong><span>(${fmt(r.agree)} vs ${fmt(r.disagree)})</span></div>`;
  } else if (layerMode === 'flip') {
    const p22 = PARTY_META[county.party2022]?.short || county.party2022;
    const p26 = pm.short;
    modeLine = `<div class="tt-highlight"><span>${compareYear === '2022' ? '2022 結果' : '2022 → 2026'}</span><strong>${county.flipped ? `${p22} → ${p26} 翻轉` : county.flipLabel}</strong></div>`;
  } else if (layerMode === 'council_bloc' && bloc?.councilor?.votes) {
    const p = bloc.councilor.votes.pct;
    modeLine = `<div class="tt-highlight"><span>議員藍綠白</span><strong>藍 ${p.KMT.toFixed(1)}% · 綠 ${p.DPP.toFixed(1)}% · 白 ${p.TPP.toFixed(1)}%</strong></div>`;
  } else if (layerMode === 'grassroots' && bloc?.village?.votes) {
    const tv = bloc.township?.votes;
    if (tv && tv.totalVotes > 0) {
      modeLine = `<div class="tt-highlight"><span>鄉鎮長得票</span><strong>藍 ${tv.pct.KMT.toFixed(1)}% · 綠 ${tv.pct.DPP.toFixed(1)}% · 無 ${tv.pct.IND.toFixed(1)}%</strong></div>`;
    } else {
      const vp = bloc.village.votes.pct;
      modeLine = `<div class="tt-highlight"><span>村里長得票</span><strong>無 ${vp.IND.toFixed(1)}% · 藍 ${vp.KMT.toFixed(1)}% · 綠 ${vp.DPP.toFixed(1)}%</strong></div>`;
    }
  }

  return `
    <div class="tt-header">
      <div>
        <span class="tt-name">${county.name}</span>
        <span class="tt-region">${county.region}</span>
      </div>
      ${county.recount ? '<span class="tag-alert">千分之三驗票</span>' : partyBadge(county.winnerParty)}
    </div>
    ${modeLine}
    <div class="tt-cands">
      ${top2
        .map((c) => {
          const cm = PARTY_META[c.party] || PARTY_META.OTH;
          return `
            <div class="tt-cand-row">
              <span class="tt-dot" style="background:${cm.color}"></span>
              <span class="tt-cname">${c.name}${c.elected ? (c.tentative ? ' (暫領先)' : ' ◎') : ''}</span>
              <span class="tt-cvotes">${fmt(c.votes)}</span>
              <span class="tt-cpct">${c.pct.toFixed(2)}%</span>
            </div>
          `;
        })
        .join('')}
    </div>
    <div class="tt-footer">
      <span>投票率 ${county.turnout.toFixed(2)}%</span>
      <span>票差 ${fmt(county.leadVotes)} 票 (${county.leadPct.toFixed(2)}%)</span>
    </div>
  `;
}

export function renderCountyInspector(county) {
  const pm = PARTY_META[county.winnerParty];
  const p22 = PARTY_META[county.party2022] || PARTY_META.IND;
  const council = county.council;
  const majorityNeed = Math.floor(council.total / 2) + 1;
  const ref = county.referendum22;

  const councilPartyOrder = ['KMT', 'DPP', 'TPP', 'NPP', 'LP', 'PFP', 'NP', 'TSU', 'SDP', 'IND'];
  const activeCouncilParties = councilPartyOrder
    .filter((p) => (council.seats[p] || 0) > 0 || (council.seats2022[p] || 0) > 0)
    .map((p) => {
      const s26 = council.seats[p] || 0;
      const s22 = council.seats2022[p] || 0;
      return { party: p, s26, s22, delta: s26 - s22 };
    })
    .filter((x) => x.s26 > 0);

  return `
    <div class="insp-header">
      <div>
        <div class="insp-title-row">
          <h2>${county.name}</h2>
          <span class="insp-eng">${county.eng}</span>
        </div>
        <div class="insp-tags">
          <span class="meta-chip">${county.region}</span>
          ${county.reElected ? '<span class="meta-chip chip-cyan">連任成功</span>' : ''}
          ${county.flipped ? '<span class="meta-chip chip-amber">政黨輪替</span>' : ''}
          ${county.femaleWinner ? '<span class="meta-chip">女性首長</span>' : ''}
          ${county.recount ? '<span class="meta-chip chip-danger">千分之三驗票</span>' : ''}
        </div>
      </div>
      <button type="button" class="icon-btn" id="btn-close-inspector" aria-label="關閉面板">✕</button>
    </div>

    <div class="insp-body">
      ${
        county.recount
          ? `<div class="alert-box">
              <strong>法定驗票門檻警示</strong>
              <p>${county.recountNote}</p>
            </div>`
          : ''
      }

      <section class="insp-section">
        <div class="sec-head">
          <h3>2026 縣市長開票結果</h3>
          <span class="sec-meta">投票率 <strong>${county.turnout.toFixed(2)}%</strong></span>
        </div>

        <div class="kpi-mini-grid">
          <div class="kpi-mini">
            <span class="km-label">${county.recount ? '得票最高' : '當選人'}</span>
            <strong class="km-val" style="color:${pm.color}">${county.winner.name}</strong>
            <span class="km-sub">${pm.short} · ${county.winner.pct.toFixed(2)}%</span>
          </div>
          <div class="kpi-mini">
            <span class="km-label">領先差距</span>
            <strong class="km-val">${fmt(county.leadVotes)} 票</strong>
            <span class="km-sub">+${county.leadPct.toFixed(2)} 個百分點</span>
          </div>
          <div class="kpi-mini">
            <span class="km-label">2022 上屆</span>
            <strong class="km-val" style="color:${p22.color}">${county.mayor2022}</strong>
            <span class="km-sub">${p22.short}</span>
          </div>
        </div>

        <div class="cand-list">
          ${county.candidates
            .map((cand, idx) => {
              const cm = PARTY_META[cand.party] || PARTY_META.OTH;
              return `
                <div class="cand-row ${cand.elected ? 'is-winner' : ''}">
                  <div class="cand-top">
                    <div class="cand-ident">
                      <span class="cand-rank">${idx + 1}</span>
                      <span class="cand-name">${cand.name}</span>
                      ${cand.elected ? `<span class="elected-pill" style="--pc:${cm.color}">${cand.tentative ? '暫領先' : '◎ 當選'}</span>` : ''}
                      <span class="cand-party-text">${cand.partyLabel}</span>
                    </div>
                    <div class="cand-nums">
                      <span class="cand-votes">${fmt(cand.votes)}</span>
                      <strong class="cand-pct">${cand.pct.toFixed(2)}%</strong>
                    </div>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="width:${cand.pct}%;background:${cm.color}"></div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="sec-foot-note">有效票合計 ${fmt(county.totalValidVotes)} 票 · ${county.flipLabel}</div>
      </section>

      <section class="insp-section">
        <div class="sec-head">
          <h3>2026 縣市議會席次（應選 ${council.total} 席）</h3>
          <span class="sec-meta">${
            council.majorityParty
              ? `<span style="color:${PARTY_META[council.majorityParty].color}">${PARTY_META[council.majorityParty].short}單獨過半</span>`
              : `無黨過半（過半 ${majorityNeed} 席）`
          }</span>
        </div>

        <div class="stacked-bar" title="議會席次比例">
          ${activeCouncilParties
            .map((x) => {
              const w = (x.s26 / council.total) * 100;
              const col = (PARTY_META[x.party] || PARTY_META.OTH).color;
              return `<div class="sb-seg" style="width:${w}%;background:${col}" title="${PARTY_META[x.party].short} ${x.s26} 席"></div>`;
            })
            .join('')}
        </div>

        <div class="seat-chips">
          ${activeCouncilParties
            .map((x) => {
              const m = PARTY_META[x.party] || PARTY_META.OTH;
              const deltaStr = x.delta === 0 ? '±0' : x.delta > 0 ? `+${x.delta}` : `${x.delta}`;
              const deltaCls = x.delta > 0 ? 'd-up' : x.delta < 0 ? 'd-down' : 'd-flat';
              return `
                <div class="seat-chip">
                  <span class="sc-dot" style="background:${m.color}"></span>
                  <span class="sc-party">${m.short}</span>
                  <strong class="sc-num">${x.s26}</strong>
                  <span class="sc-delta ${deltaCls}">${deltaStr}</span>
                </div>
              `;
            })
            .join('')}
        </div>
        <p class="sec-foot-note">${council.note}</p>
      </section>

      <section class="insp-section">
        <div class="sec-head">
          <h3>四層級藍綠白得票率對照</h3>
          <span class="sec-meta">中選會政黨得票</span>
        </div>
        ${(() => {
          const cb = BLOC_SUMMARY.byCounty[county.id];
          const rows = [
            { lbl: '縣市長', v: cb?.mayor?.votes },
            { lbl: '縣市議員', v: cb?.councilor?.votes },
            { lbl: '鄉鎮長', v: cb?.township?.votes },
            { lbl: '村里長', v: cb?.village?.votes },
          ].filter((r) => r.v && r.v.totalVotes > 0);
          return `
            <div class="mini-bloc-list">
              ${rows
                .map((r) => {
                  const p = r.v.pct;
                  return `
                    <div class="mbl-row">
                      <div class="mbl-top">
                        <span class="mbl-lbl">${r.lbl}</span>
                        <span class="mbl-nums num">
                          <span style="color:${PARTY_META.KMT.color}">藍${p.KMT.toFixed(1)}%</span> ·
                          <span style="color:${PARTY_META.DPP.color}">綠${p.DPP.toFixed(1)}%</span>${
                    p.TPP > 0 ? ` · <span style="color:${PARTY_META.TPP.color}">白${p.TPP.toFixed(1)}%</span>` : ''
                  } ·
                          <span style="color:${PARTY_META.IND.color}">無${p.IND.toFixed(1)}%</span>
                        </span>
                      </div>
                      <div class="stacked-bar sm">
                        <div class="sb-seg" style="width:${p.KMT}%;background:${PARTY_META.KMT.color}"></div>
                        <div class="sb-seg" style="width:${p.DPP}%;background:${PARTY_META.DPP.color}"></div>
                        <div class="sb-seg" style="width:${p.TPP}%;background:${PARTY_META.TPP.color}"></div>
                        <div class="sb-seg" style="width:${p.IND}%;background:${PARTY_META.IND.color}"></div>
                        <div class="sb-seg" style="width:${p.OTH}%;background:${PARTY_META.OTH.color}"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `;
        })()}
      </section>

      <section class="insp-section">
        <div class="sec-head">
          <h3>公投第 22 案（廢除非核家園）</h3>
          <span class="sec-meta">投票率 <strong>${ref.turnout.toFixed(2)}%</strong></span>
        </div>
        <div class="ref-dual-bar">
          <div class="ref-agree" style="width:${ref.agreePct}%">同意 ${ref.agreePct.toFixed(1)}%</div>
          <div class="ref-disagree" style="width:${ref.disagreePct}%">${ref.disagreePct.toFixed(1)}%</div>
        </div>
        <div class="ref-stats-row">
          <div><span class="rs-lbl">同意票</span><strong class="rs-val amber">${fmt(ref.agree)}</strong></div>
          <div><span class="rs-lbl">不同意票</span><strong class="rs-val cyan">${fmt(ref.disagree)}</strong></div>
          <div><span class="rs-lbl">同意領先</span><strong class="rs-val">+${fmt(ref.diff)}</strong></div>
        </div>
      </section>
    </div>

    <div class="insp-footer">
      <button type="button" class="btn-tactical primary" id="btn-open-county-councilors" data-county="${county.id}">查議員名單</button>
      <button type="button" class="btn-tactical" id="btn-open-county-villages" data-county="${county.id}">查鄉鎮村里</button>
      <button type="button" class="btn-tactical" id="btn-refocus-county" data-county="${county.id}">3D 聚焦</button>
    </div>
  `;
}

export function renderMayorsView(state) {
  const { query = '', filter = 'all', sort = 'default' } = state;
  const tokens = tokenizeQuery(query);

  let list = COUNTIES.filter((c) => {
    if (filter === 'six' && !c.isSix) return false;
    if (filter === 'KMT' && c.winnerParty !== 'KMT') return false;
    if (filter === 'DPP' && c.winnerParty !== 'DPP') return false;
    if (filter === 'IND' && c.winnerParty !== 'IND') return false;
    if (filter === 'flipped' && !c.flipped) return false;
    if (filter === 'recount' && !c.recount) return false;
    if (tokens.length > 0) {
      const hay = normalizeSearchText(
        `${c.name} ${c.eng} ${c.region} ${c.flipped ? '翻轉 輪替' : ''} ${c.recount ? '驗票' : ''} ${c.candidates.map((x) => `${x.name} ${x.partyLabel}`).join(' ')}`
      );
      if (!matchesTokens(hay, tokens)) return false;
    }
    return true;
  });

  if (sort === 'turnout') list = [...list].sort((a, b) => b.turnout - a.turnout);
  else if (sort === 'pct') list = [...list].sort((a, b) => b.winner.pct - a.winner.pct);
  else if (sort === 'closest') list = [...list].sort((a, b) => a.leadPct - b.leadPct);
  else if (sort === 'votes') list = [...list].sort((a, b) => b.totalValidVotes - a.totalValidVotes);

  const summaryCards = NATIONAL_SUMMARY.mayorPartyTotals
    .slice(0, 4)
    .map((p) => {
      const m = PARTY_META[p.party];
      const deltaStr = p.delta > 0 ? `+${p.delta}` : `${p.delta}`;
      return `
        <div class="stat-tile" style="--accent:${m.color}">
          <div class="st-top">
            <span class="st-party">${m.name}</span>
            <span class="st-delta ${p.delta > 0 ? 'd-up' : p.delta < 0 ? 'd-down' : 'd-flat'}">較 2022 ${deltaStr}</span>
          </div>
          <div class="st-main">
            <strong>${p.seats2026}</strong><span>席</span>
          </div>
          <div class="st-sub">${fmt(p.votes)} 票 · 全國得票率 ${p.pct.toFixed(2)}%</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>全台 22 縣市長開票總表</h1>
          <p class="view-subtitle">依據中選會 2026 年 11 月 28 日開票結果彙整 · 全國有效票合計 ${fmt(NATIONAL_SUMMARY.totalValidMayorVotes)} 票 · 點擊任一縣市可立即飛鏡至 3D 地圖</p>
        </div>
      </div>

      <div class="stat-grid-4">${summaryCards}</div>

      <div class="toolbar-row">
        <div class="search-wrap">
          <input type="search" id="mayor-search" class="tactical-input" placeholder="搜尋縣市、候選人或政黨..." value="${escapeHtml(query)}" />
        </div>
        <div class="filter-pills" id="mayor-filters">
          ${[
            ['all', '全部 22'],
            ['six', '六都 6'],
            ['KMT', '國民黨 11'],
            ['DPP', '民進黨 10'],
            ['IND', '無黨籍 1'],
            ['flipped', '政黨輪替 8'],
            ['recount', '驗票焦點 2'],
          ]
            .map(([k, lbl]) => `<button type="button" class="pill-btn ${filter === k ? 'active' : ''}" data-filter="${k}">${lbl}</button>`)
            .join('')}
        </div>
        <select id="mayor-sort" class="tactical-select" aria-label="排序方式">
          <option value="default" ${sort === 'default' ? 'selected' : ''}>排序：預設地區</option>
          <option value="turnout" ${sort === 'turnout' ? 'selected' : ''}>投票率：高 → 低</option>
          <option value="pct" ${sort === 'pct' ? 'selected' : ''}>當選得票率：高 → 低</option>
          <option value="closest" ${sort === 'closest' ? 'selected' : ''}>選情膠著度：最接近優先</option>
          <option value="votes" ${sort === 'votes' ? 'selected' : ''}>有效總票數：高 → 低</option>
        </select>
      </div>

      <div class="county-cards-grid">
        ${
          list.length === 0
            ? '<div class="empty-state">查無符合條件的縣市或候選人</div>'
            : list
                .map((c) => {
                  const pm = PARTY_META[c.winnerParty];
                  return `
                    <article class="county-card" data-jump-county="${c.id}">
                      <div class="cc-head">
                        <div class="cc-title">
                          <h3>${c.name}</h3>
                          <span class="meta-chip">${c.region}</span>
                          ${c.flipped ? '<span class="meta-chip chip-amber">翻轉</span>' : ''}
                          ${c.reElected ? '<span class="meta-chip chip-cyan">連任</span>' : ''}
                          ${c.recount ? '<span class="meta-chip chip-danger">驗票</span>' : ''}
                        </div>
                        <button type="button" class="btn-3d-jump" data-jump-county="${c.id}">3D 定位 ↗</button>
                      </div>

                      <div class="cc-meta-bar">
                        <span>投票率 <strong>${c.turnout.toFixed(2)}%</strong></span>
                        <span>票差 <strong>${fmt(c.leadVotes)}</strong> (${c.leadPct.toFixed(2)}%)</span>
                        <span>上屆 ${PARTY_META[c.party2022]?.short || c.party2022}</span>
                      </div>

                      <div class="cc-cands">
                        ${c.candidates
                          .map((cand) => {
                            const cm = PARTY_META[cand.party] || PARTY_META.OTH;
                            return `
                              <div class="cc-cand ${cand.elected ? 'is-win' : ''}">
                                <div class="cc-cand-info">
                                  <span class="tt-dot" style="background:${cm.color}"></span>
                                  <span class="cc-cname" title="${cand.name}">${cand.name}</span>
                                  <span class="cc-cparty">${cand.partyLabel}</span>
                                  ${cand.elected ? `<span class="cc-win-mark" style="color:${cm.color}">${cand.tentative ? '暫領先' : '◎'}</span>` : ''}
                                </div>
                                <div class="cc-cand-nums">
                                  <span>${fmt(cand.votes)}</span>
                                  <strong>${cand.pct.toFixed(2)}%</strong>
                                </div>
                                <div class="bar-track thin">
                                  <div class="bar-fill" style="width:${cand.pct}%;background:${cm.color}"></div>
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

export function renderCouncilsView() {
  const ct = NATIONAL_SUMMARY.councilTotals;
  const tm = NATIONAL_SUMMARY.townshipMayors;
  const gs = NATIONAL_SUMMARY.grassrootsSummary;

  const majorParties = ct.byParty.slice(0, 4);
  const minorParties = ct.byParty.slice(4);

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>全台 22 縣市議會與鄉鎮市長統計</h1>
          <p class="view-subtitle">全國應選議員 ${ct.totalSeats2026} 席（直轄市 ${ct.specialMunicipalitiesSeats} 席、縣市 ${ct.countyCitySeats} 席）與 198 鄉鎮市長及基層九合一公職中選會統計</p>
        </div>
      </div>

      <section class="panel-block">
        <div class="pb-head">
          <h2>全國 919 席縣市議員政黨版圖（2026 vs 2022）</h2>
          <span class="pb-meta">總席次較 2022（910 席）增加 +9 席</span>
        </div>

        <div class="stacked-bar lg">
          ${ct.byParty
            .map((p) => {
              const m = PARTY_META[p.party] || PARTY_META.OTH;
              const w = (p.seats2026 / ct.totalSeats2026) * 100;
              return `<div class="sb-seg" style="width:${w}%;background:${m.color}" title="${m.name} ${p.seats2026} 席 (${w.toFixed(1)}%)"></div>`;
            })
            .join('')}
        </div>

        <div class="stat-grid-4">
          ${majorParties
            .map((p) => {
              const m = PARTY_META[p.party];
              const pct = ((p.seats2026 / ct.totalSeats2026) * 100).toFixed(1);
              const d = p.delta > 0 ? `+${p.delta}` : `${p.delta}`;
              return `
                <div class="stat-tile" style="--accent:${m.color}">
                  <div class="st-top">
                    <span class="st-party">${m.name}</span>
                    <span class="st-delta ${p.delta > 0 ? 'd-up' : p.delta < 0 ? 'd-down' : 'd-flat'}">較 2022 ${d}</span>
                  </div>
                  <div class="st-main"><strong>${p.seats2026}</strong><span>席 (${pct}%)</span></div>
                  <div class="st-sub">直轄市 ${p.municipal} 席 · 縣市 ${p.county} 席</div>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="minor-party-strip">
          <span class="mp-label">其餘政黨席次：</span>
          ${minorParties
            .map((p) => {
              const m = PARTY_META[p.party] || PARTY_META.OTH;
              return `<span class="mp-chip"><span class="tt-dot" style="background:${m.color}"></span>${m.short} <strong>${p.seats2026}</strong> 席</span>`;
            })
            .join('')}
        </div>

        <div class="callout-strip">
          <div class="cs-item">
            <span class="cs-k">單獨過半議會（僅 4 縣市）</span>
            <span class="cs-v">國民黨：台東縣、連江縣 ｜ 民進黨：高雄市（合併後首度過半）、嘉義縣 ｜ 其餘 18 縣市無單一政黨過半</span>
          </div>
          <div class="cs-item">
            <span class="cs-k">民眾黨議會黨團突破</span>
            <span class="cs-v">全國席次從 14 席翻倍至 34 席（+20），可在 6 個議會成立黨團（台北、新北、台中、新竹縣、新竹市、彰化）</span>
          </div>
        </div>
      </section>

      <section class="panel-block">
        <div class="pb-head">
          <h2>22 縣市議會政黨席次完整矩陣</h2>
          <span class="pb-meta">點擊縣市列可直接於 3D 地圖聚焦檢視</span>
        </div>
        <div class="table-scroll">
          <table class="tactical-table">
            <thead>
              <tr>
                <th>縣市</th>
                <th>應選</th>
                <th>過半</th>
                <th class="num" style="color:${PARTY_META.KMT.color}">國民黨</th>
                <th class="num" style="color:${PARTY_META.DPP.color}">民進黨</th>
                <th class="num" style="color:${PARTY_META.TPP.color}">民眾黨</th>
                <th class="num">小黨</th>
                <th class="num" style="color:${PARTY_META.IND.color}">無黨籍</th>
                <th>席次分布</th>
                <th>結構狀態</th>
              </tr>
            </thead>
            <tbody>
              ${COUNTIES.map((c) => {
                const s = c.council.seats;
                const s22 = c.council.seats2022;
                const kmt = s.KMT || 0;
                const dpp = s.DPP || 0;
                const tpp = s.TPP || 0;
                const ind = s.IND || 0;
                const otherSeats = c.council.total - kmt - dpp - tpp - ind;
                const minorNotes = Object.entries(s)
                  .filter(([p]) => !['KMT', 'DPP', 'TPP', 'IND'].includes(p))
                  .map(([p, n]) => `${PARTY_META[p]?.short || p}${n}`)
                  .join('、');
                const majNeed = Math.floor(c.council.total / 2) + 1;
                const kmtD = kmt - (s22.KMT || 0);
                const dppD = dpp - (s22.DPP || 0);
                const fmtD = (d) => (d === 0 ? '' : `<small class="${d > 0 ? 'd-up' : 'd-down'}">(${d > 0 ? '+' + d : d})</small>`);
                return `
                  <tr class="clickable-row" data-jump-county="${c.id}">
                    <td><strong>${c.name}</strong></td>
                    <td class="num">${c.council.total}</td>
                    <td class="num muted">${majNeed}</td>
                    <td class="num"><strong>${kmt}</strong> ${fmtD(kmtD)}</td>
                    <td class="num"><strong>${dpp}</strong> ${fmtD(dppD)}</td>
                    <td class="num">${tpp > 0 ? `<strong style="color:${PARTY_META.TPP.color}">${tpp}</strong>` : '<span class="muted">0</span>'}</td>
                    <td class="num">${otherSeats > 0 ? `<span title="${minorNotes}">${otherSeats} <small class="muted">(${minorNotes})</small></span>` : '<span class="muted">0</span>'}</td>
                    <td class="num">${ind}</td>
                    <td class="bar-cell">
                      <div class="stacked-bar sm">
                        <div class="sb-seg" style="width:${(kmt / c.council.total) * 100}%;background:${PARTY_META.KMT.color}"></div>
                        <div class="sb-seg" style="width:${(dpp / c.council.total) * 100}%;background:${PARTY_META.DPP.color}"></div>
                        <div class="sb-seg" style="width:${(tpp / c.council.total) * 100}%;background:${PARTY_META.TPP.color}"></div>
                        <div class="sb-seg" style="width:${(otherSeats / c.council.total) * 100}%;background:${PARTY_META.NPP.color}"></div>
                        <div class="sb-seg" style="width:${(ind / c.council.total) * 100}%;background:${PARTY_META.IND.color}"></div>
                      </div>
                    </td>
                    <td>${
                      c.council.majorityParty
                        ? `<span class="meta-chip" style="border-color:${PARTY_META[c.council.majorityParty].color};color:${PARTY_META[c.council.majorityParty].color}">${PARTY_META[c.council.majorityParty].short}過半</span>`
                        : '<span class="muted">無單一過半</span>'
                    }</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel-block">
        <div class="pb-head">
          <h2>全國鄉鎮市長（198 席）與基層九合一公職統計</h2>
          <span class="pb-meta">資料來源：中選會 2026/11/29 記者會官方彙整</span>
        </div>

        <div class="two-col-grid">
          <div class="sub-panel">
            <h3>鄉（鎮、市）長（應選 198 席）</h3>
            <div class="stacked-bar md">
              ${tm.byParty
                .map((p) => `<div class="sb-seg" style="width:${p.pct}%;background:${PARTY_META[p.party].color}"></div>`)
                .join('')}
            </div>
            <div class="kv-list">
              ${tm.byParty
                .map((p) => {
                  const m = PARTY_META[p.party];
                  return `
                    <div class="kv-row">
                      <span><span class="tt-dot" style="background:${m.color}"></span>${m.name}</span>
                      <strong>${p.seats} 席 <small class="muted">(${p.pct.toFixed(1)}%)</small></strong>
                    </div>
                  `;
                })
                .join('')}
            </div>
            <p class="sec-foot-note">另有直轄市山地原住民區長 6 席，全數由無黨籍及未經政黨推薦候選人當選。</p>
          </div>

          <div class="sub-panel">
            <h3>基層代表與村（里）長全國總覽</h3>
            <div class="kv-list">
              <div class="kv-row">
                <span>鄉（鎮、市）民代表（選出 ${fmt(gs.townshipReps.elected)} / ${fmt(gs.townshipReps.totalSeats)}）</span>
                <strong>無黨 1,631 · 國 258 · 民 155 · 眾 21 · 時力 2 · 勞動 1</strong>
              </div>
              <div class="kv-row">
                <span>直轄市山地原住民區民代表</span>
                <strong>無黨籍 50 席（全數選出）</strong>
              </div>
              <div class="kv-row">
                <span>村（里）長（選出 ${fmt(gs.villageChiefs.elected)} / ${fmt(gs.villageChiefs.totalSeats)}）</span>
                <strong>無黨 6,781 · 國 805 · 民 173 · 眾 2 · 其他 6</strong>
              </div>
            </div>
            <p class="sec-foot-note">${gs.townshipReps.note}；村里長另有 ${gs.villageChiefs.note}。</p>
          </div>
        </div>
      </section>
    </div>
  `;
}

export function renderReferendumView(sort = 'agreePct') {
  const ref = NATIONAL_SUMMARY.referendum22;
  let list = [...COUNTIES];
  if (sort === 'agreePct') list.sort((a, b) => b.referendum22.agreePct - a.referendum22.agreePct);
  else if (sort === 'agree') list.sort((a, b) => b.referendum22.agree - a.referendum22.agree);
  else if (sort === 'turnout') list.sort((a, b) => b.referendum22.turnout - a.referendum22.turnout);
  else if (sort === 'diff') list.sort((a, b) => b.referendum22.diff - a.referendum22.diff);

  const thresholdRatio = (ref.thresholdVotes / ref.eligibleVoters) * 100; // 25%
  const agreeEligRatio = ref.agreePctEligible; // 37.17%

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>全國性公民投票第 22 案：${ref.shortTitle}</h1>
          <p class="view-subtitle">主文：「${ref.question}」</p>
        </div>
        <button type="button" class="btn-tactical primary" id="btn-open-ref-3d">在 3D 台灣地圖檢視公投分布 ↗</button>
      </div>

      <section class="panel-block ref-hero">
        <div class="ref-hero-top">
          <div>
            <span class="result-stamp passed">公投結果：通過</span>
            <p class="ref-hero-desc">有效同意票達 <strong>${fmt(ref.agree)}</strong> 票，不僅多於不同意票（${fmt(ref.disagree)} 票），亦大幅跨越投票權人總額 1/4 法定門檻（${fmt(ref.thresholdVotes)} 票，同意占投票權人 ${ref.agreePctEligible}%）。</p>
          </div>
          <div class="ref-hero-kpis">
            <div class="rhk"><span class="km-label">投票權人總數</span><strong>${fmt(ref.eligibleVoters)}</strong></div>
            <div class="rhk"><span class="km-label">公投投票率</span><strong>${ref.turnout.toFixed(2)}%</strong></div>
            <div class="rhk"><span class="km-label">同意票差</span><strong style="color:#f59e0b">+${fmt(ref.agree - ref.disagree)}</strong></div>
          </div>
        </div>

        <div class="ref-bars-group">
          <div>
            <div class="rb-label-row">
              <span>有效票同意 vs. 不同意比例</span>
              <span>同意 <strong>${ref.agreePctValid}%</strong> ｜ 不同意 <strong>${ref.disagreePctValid}%</strong></span>
            </div>
            <div class="ref-dual-bar lg">
              <div class="ref-agree" style="width:${ref.agreePctValid}%">同意 ${fmt(ref.agree)}（${ref.agreePctValid}%）</div>
              <div class="ref-disagree" style="width:${ref.disagreePctValid}%">不同意 ${fmt(ref.disagree)}（${ref.disagreePctValid}%）</div>
            </div>
          </div>

          <div>
            <div class="rb-label-row">
              <span>法定四分之一門檻檢核（同意票占全國投票權人比例）</span>
              <span>已達 <strong>${agreeEligRatio}%</strong>（門檻 25.00% = ${fmt(ref.thresholdVotes)} 票）</span>
            </div>
            <div class="threshold-track">
              <div class="threshold-fill" style="width:${Math.min(100, (agreeEligRatio / 60) * 100)}%"></div>
              <div class="threshold-marker" style="left:${(thresholdRatio / 60) * 100}%">
                <span>1/4 門檻 (500萬)</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="panel-block">
        <div class="pb-head">
          <h2>近八年四次核電公投歷程對照（2018 – 2026）</h2>
        </div>
        <div class="history-grid">
          ${ref.history
            .map(
              (h) => `
              <div class="hist-card ${h.year === 2026 ? 'is-current' : ''}">
                <div class="hc-top">
                  <span class="hc-year">${h.year} · ${h.caseNo}</span>
                  <span class="meta-chip ${h.passed ? 'chip-amber' : ''}">${h.passed ? '通過' : '未通過'}</span>
                </div>
                <h3>${h.title}</h3>
                <div class="hc-votes">同意 ${fmt(h.agree)} ｜ 不同意 ${fmt(h.disagree)}</div>
                <p>${h.note}</p>
              </div>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="panel-block">
        <div class="pb-head">
          <h2>全台 22 縣市公投第 22 案完整結果</h2>
          <select id="ref-sort" class="tactical-select" aria-label="公投排序">
            <option value="agreePct" ${sort === 'agreePct' ? 'selected' : ''}>依同意率（高 → 低）</option>
            <option value="agree" ${sort === 'agree' ? 'selected' : ''}>依同意票數（高 → 低）</option>
            <option value="diff" ${sort === 'diff' ? 'selected' : ''}>依同意領先票差（高 → 低）</option>
            <option value="turnout" ${sort === 'turnout' ? 'selected' : ''}>依公投投票率（高 → 低）</option>
          </select>
        </div>
        <div class="table-scroll">
          <table class="tactical-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>縣市</th>
                <th class="num">同意票</th>
                <th class="num">同意率</th>
                <th class="num">不同意票</th>
                <th class="num">同意領先</th>
                <th class="num">投票率</th>
                <th>同意 / 不同意比例</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((c, idx) => {
                  const r = c.referendum22;
                  return `
                    <tr class="clickable-row" data-jump-ref="${c.id}">
                      <td class="num muted">${idx + 1}</td>
                      <td><strong>${c.name}</strong></td>
                      <td class="num" style="color:#fbbf24"><strong>${fmt(r.agree)}</strong></td>
                      <td class="num"><strong>${r.agreePct.toFixed(2)}%</strong></td>
                      <td class="num" style="color:#38bdf8">${fmt(r.disagree)}</td>
                      <td class="num">+${fmt(r.diff)}</td>
                      <td class="num">${r.turnout.toFixed(2)}%</td>
                      <td class="bar-cell">
                        <div class="ref-dual-bar sm">
                          <div class="ref-agree" style="width:${r.agreePct}%"></div>
                          <div class="ref-disagree" style="width:${r.disagreePct}%"></div>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}

export function renderInsightsView() {
  const flipped = COUNTIES.filter((c) => c.flipped);
  const reElected = COUNTIES.filter((c) => c.reElected);
  const femaleLeaders = COUNTIES.filter((c) => c.femaleWinner);
  const closest = [...COUNTIES].sort((a, b) => a.leadPct - b.leadPct).slice(0, 6);
  const highestTurnout = [...COUNTIES].sort((a, b) => b.turnout - a.turnout).slice(0, 6);

  return `
    <div class="view-container">
      <div class="view-header">
        <div>
          <h1>2022 → 2026 版圖翻轉與關鍵戰情指標</h1>
          <p class="view-subtitle">全面對照本屆九合一大選政黨版圖消長、膠著選區、連任紀錄與投票動能</p>
        </div>
        <button type="button" class="btn-tactical primary" id="btn-open-flip-3d">啟動 3D 版圖翻轉動畫 ↗</button>
      </div>

      <section class="panel-block">
        <div class="pb-head">
          <h2>政黨輪替縣市總覽（共 ${flipped.length} 縣市翻轉）</h2>
          <span class="pb-meta">藍轉綠 6 縣市 ｜ 綠轉藍 1 縣市 ｜ 無黨轉藍 1 縣市</span>
        </div>
        <div class="flip-grid">
          ${flipped
            .map((c) => {
              const fromM = PARTY_META[c.party2022];
              const toM = PARTY_META[c.winnerParty];
              return `
                <div class="flip-card clickable-card" data-jump-county="${c.id}">
                  <div class="fc-top">
                    <h3>${c.name}</h3>
                    <div class="fc-arrow">
                      <span class="party-badge" style="--pc:${fromM.color}">${fromM.short}</span>
                      <span class="arrow-sym">→</span>
                      <span class="party-badge" style="--pc:${toM.color}">${toM.short}</span>
                    </div>
                  </div>
                  <div class="fc-winner">${c.winner.name}（${c.winner.pct.toFixed(2)}%）勝 ${c.runnerUp.name}（${c.runnerUp.pct.toFixed(2)}%）</div>
                  <div class="fc-sub">票差 ${fmt(c.leadVotes)} 票 · 2022：${c.mayor2022} ${c.recount ? '· <strong style="color:#fbbf24">將聲請驗票</strong>' : ''}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>

      <div class="two-col-grid">
        <section class="panel-block">
          <div class="pb-head">
            <h2>全台最膠著 6 大激戰區</h2>
            <span class="pb-meta">依前兩名得票率差距排序</span>
          </div>
          <div class="rank-list">
            ${closest
              .map((c, idx) => {
                const wM = PARTY_META[c.winnerParty];
                const rM = PARTY_META[c.runnerUp.party] || PARTY_META.IND;
                return `
                  <div class="rank-row clickable-card" data-jump-county="${c.id}">
                    <span class="rk-idx">${idx + 1}</span>
                    <div class="rk-main">
                      <div class="rk-top">
                        <strong>${c.name}</strong>
                        ${c.recount ? '<span class="tag-alert">千分之三驗票</span>' : ''}
                      </div>
                      <div class="rk-sub">
                        <span style="color:${wM.color}">${c.winner.name} ${c.winner.pct.toFixed(2)}%</span>
                        vs.
                        <span style="color:${rM.color}">${c.runnerUp.name} ${c.runnerUp.pct.toFixed(2)}%</span>
                      </div>
                    </div>
                    <div class="rk-metric">
                      <strong>+${c.leadPct.toFixed(2)}%</strong>
                      <span>差 ${fmt(c.leadVotes)} 票</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>

        <section class="panel-block">
          <div class="pb-head">
            <h2>投票率前 6 名縣市</h2>
            <span class="pb-meta">直轄市平均 65.04% · 縣市 64.99%</span>
          </div>
          <div class="rank-list">
            ${highestTurnout
              .map((c, idx) => {
                const wM = PARTY_META[c.winnerParty];
                return `
                  <div class="rank-row clickable-card" data-jump-county="${c.id}">
                    <span class="rk-idx">${idx + 1}</span>
                    <div class="rk-main">
                      <div class="rk-top">
                        <strong>${c.name}</strong>
                        <span class="meta-chip">${c.region}</span>
                      </div>
                      <div class="rk-sub">勝出：<span style="color:${wM.color}">${c.winner.name} (${wM.short})</span> · 有效票 ${fmt(c.totalValidVotes)}</div>
                    </div>
                    <div class="rk-metric">
                      <strong style="color:#22d3ee">${c.turnout.toFixed(2)}%</strong>
                      <span>投票率</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>
      </div>

      <div class="two-col-grid">
        <section class="panel-block">
          <div class="pb-head">
            <h2>8 位爭取連任首長全數過關（連任率 100%）</h2>
          </div>
          <div class="roster-chips">
            ${reElected
              .map((c) => {
                const m = PARTY_META[c.winnerParty];
                return `<button type="button" class="roster-chip" data-jump-county="${c.id}"><span class="tt-dot" style="background:${m.color}"></span><strong>${c.name}</strong> ${c.winner.name} <span>${c.winner.pct.toFixed(1)}%</span></button>`;
              })
              .join('')}
          </div>
        </section>

        <section class="panel-block">
          <div class="pb-head">
            <h2>10 位女性縣市首長（與 2022 並列歷史高點）</h2>
          </div>
          <div class="roster-chips">
            ${femaleLeaders
              .map((c) => {
                const m = PARTY_META[c.winnerParty];
                return `<button type="button" class="roster-chip" data-jump-county="${c.id}"><span class="tt-dot" style="background:${m.color}"></span><strong>${c.name}</strong> ${c.winner.name} <span>${c.winner.pct.toFixed(1)}%</span></button>`;
              })
              .join('')}
          </div>
        </section>
      </div>
    </div>
  `;
}
