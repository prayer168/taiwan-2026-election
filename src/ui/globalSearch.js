import { COUNTIES, PARTY_META } from '../data/electionData.js';
import { fmt, partyBadge } from './views.js';
import {
  escapeHtml,
  highlightText,
  matchesTokens,
  normalizeSearchText,
  tokenizeQuery,
} from './searchUtils.js';

const SCOPE_TABS = [
  { id: 'all', label: '全部' },
  { id: 'mayor', label: '縣市／市長' },
  { id: 'councilor', label: '縣市議員' },
  { id: 'township', label: '鄉鎮市長' },
  { id: 'village', label: '村里長' },
];

const QUICK_SUGGESTIONS = [
  { label: '雲林 驗票', query: '雲林 驗票' },
  { label: '花蓮 驗票', query: '花蓮 驗票' },
  { label: '何欣純', query: '何欣純' },
  { label: '黃瀞瑩', query: '黃瀞瑩' },
  { label: '台北 民眾黨', query: '台北 民眾黨' },
  { label: '士林區', query: '士林區' },
  { label: '烏來區', query: '烏來區' },
  { label: '莊敬里', query: '莊敬里' },
];

const MAX_RESULTS_ALL = 48;
const MAX_RESULTS_SCOPED = 60;

function partySearchAlias(partyCode) {
  switch (partyCode) {
    case 'KMT':
      return '藍 國民黨 中國國民黨 kmt';
    case 'DPP':
      return '綠 民進黨 民主進步黨 dpp';
    case 'TPP':
      return '白 民眾黨 台灣民眾黨 tpp';
    case 'IND':
      return '無 無黨 無黨籍 ind';
    default: {
      const m = PARTY_META[partyCode];
      return m ? `${m.name} ${m.short} ${partyCode.toLowerCase()}` : '';
    }
  }
}

function scoreRecord(rec, fullQuery, tokens) {
  let score = 0;
  const primary = rec.primaryNorm;

  if (primary === fullQuery) score += 200;
  else if (primary.startsWith(fullQuery)) score += 130;
  else if (primary.includes(fullQuery)) score += 90;

  let tokenNameHits = 0;
  for (const tok of tokens) {
    if (primary === tok) {
      score += 80;
      tokenNameHits++;
    } else if (primary.startsWith(tok)) {
      score += 45;
      tokenNameHits++;
    } else if (primary.includes(tok)) {
      score += 25;
      tokenNameHits++;
    }
  }

  if (tokenNameHits === tokens.length && tokens.length > 0) score += 30;

  // Prefer higher-level entities slightly on equal text relevance
  score += rec.tierBoost || 0;
  if (rec.elected) score += 14;
  if (rec.votes > 0) score += Math.min(12, Math.log10(rec.votes + 1) * 2);

  return score;
}

export function createGlobalSearch({
  ensureCouncilors,
  ensureTownships,
  ensureCountyVillages,
  getLoadedVillagesMap,
  onNavigate,
}) {
  const modalEl = document.getElementById('global-search-modal');
  const triggerBtn = document.getElementById('btn-global-search');
  if (!modalEl || !triggerBtn) return null;

  const inputEl = document.getElementById('global-search-input');
  const clearBtn = document.getElementById('global-search-clear');
  const closeBtn = document.getElementById('global-search-close');
  const scopesEl = document.getElementById('global-search-scopes');
  const statusEl = document.getElementById('global-search-status');
  const bodyEl = document.getElementById('global-search-body');

  const uiState = {
    open: false,
    query: '',
    scope: 'all',
    activeIdx: -1,
    composing: false,
    results: [],
    loadingCore: false,
    coreLoaded: false,
    villagesLoading: false,
    villagesLoadedCount: 0,
    villagesAllLoaded: false,
  };

  // Pre-built flat search indexes
  const index = {
    mayors: [],
    councilors: [],
    townships: [],
    villages: [],
    indexedVillageCounties: new Set(),
  };

  function buildMayorsIndex() {
    if (index.mayors.length > 0) return;
    for (const c of COUNTIES) {
      const countyTags = [
        c.isSix ? '六都 直轄市' : '縣市',
        c.flipped ? '翻轉 變天 政黨輪替' : '守住',
        c.reElected ? '連任' : '',
        c.recount ? '驗票 千分之三 重新計票' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const winnerPartyMeta = PARTY_META[c.winnerParty] || PARTY_META.OTH;
      const countyHay = normalizeSearchText(
        `${c.name} ${c.eng} ${c.region} 縣市 市長 縣長 ${c.winner.name} ${winnerPartyMeta.name} ${winnerPartyMeta.short} ${partySearchAlias(c.winnerParty)} ${countyTags}`
      );

      index.mayors.push({
        uid: `county:${c.id}`,
        scope: 'mayor',
        kind: 'county',
        kindLabel: '縣市',
        primary: c.name,
        primaryNorm: normalizeSearchText(c.name),
        subtitle: `${c.region} · 縣市長當選：${c.winner.name}（${c.winner.pct.toFixed(2)}%）· 投票率 ${c.turnout.toFixed(1)}%`,
        party: c.winnerParty,
        partyLabel: winnerPartyMeta.short,
        elected: false,
        recount: !!c.recount,
        flipped: !!c.flipped,
        votes: c.totalValidVotes,
        pct: c.winner.pct,
        votesCaption: `有效票 ${fmt(c.totalValidVotes)}`,
        actionHint: '3D 聚焦',
        tierBoost: 24,
        hay: countyHay,
        payload: { type: 'county', countyId: c.id },
      });

      for (const cand of c.candidates) {
        const pm = PARTY_META[cand.party] || PARTY_META.OTH;
        const candHay = normalizeSearchText(
          `${cand.name} ${c.name} ${c.eng} ${c.region} 市長 縣長 縣市長 ${cand.partyLabel} ${partySearchAlias(cand.party)} ${cand.elected ? '當選' : ''} ${countyTags}`
        );
        index.mayors.push({
          uid: `mayor:${c.id}:${cand.name}`,
          scope: 'mayor',
          kind: 'mayor',
          kindLabel: '縣市長',
          primary: cand.name,
          primaryNorm: normalizeSearchText(cand.name),
          subtitle: `${c.name}長候選人 · ${c.region}${c.recount ? ' · 驗票激戰區' : ''}`,
          party: cand.party,
          partyLabel: cand.partyLabel || pm.short,
          elected: !!cand.elected,
          tentative: !!cand.tentative,
          recount: !!c.recount,
          votes: cand.votes,
          pct: cand.pct,
          actionHint: '3D 戰情',
          tierBoost: 20,
          hay: candHay,
          payload: { type: 'mayor', countyId: c.id, candidateName: cand.name },
        });
      }
    }
  }

  function buildCouncilorsIndex(councilorsAll) {
    if (!councilorsAll || index.councilors.length > 0) return;
    for (const cObj of Object.values(councilorsAll)) {
      for (const dist of cObj.districts) {
        const areasText = (dist.areas || []).join('、');
        const distHay = normalizeSearchText(
          `${cObj.countyName} ${dist.label} ${areasText} 議員 選區 議會 ${dist.type || ''}`
        );
        index.councilors.push({
          uid: `dist:${cObj.countyId}:${dist.id}`,
          scope: 'councilor',
          kind: 'district',
          kindLabel: '議員選區',
          primary: `${cObj.countyName} ${dist.label}`,
          primaryNorm: normalizeSearchText(`${cObj.countyName} ${dist.label} ${areasText}`),
          subtitle: `應選 ${dist.quota} 席 · 共 ${dist.candidates.length} 位候選人${areasText ? ` · ${areasText}` : ''}`,
          party: null,
          elected: false,
          votes: 0,
          pct: null,
          actionHint: '看選區',
          tierBoost: 12,
          hay: distHay,
          payload: { type: 'district', countyId: cObj.countyId, distId: dist.id },
        });

        for (const cand of dist.candidates) {
          const hay = normalizeSearchText(
            `${cand.name} ${cObj.countyName} ${dist.label} ${areasText} 議員 ${cand.pl} ${partySearchAlias(cand.p)} ${cand.e ? '當選' : ''} ${cand.m || ''}`
          );
          index.councilors.push({
            uid: `councilor:${cObj.countyId}:${dist.id}:${cand.no}:${cand.name}`,
            scope: 'councilor',
            kind: 'councilor',
            kindLabel: '縣市議員',
            primary: cand.name,
            primaryNorm: normalizeSearchText(cand.name),
            subtitle: `${cObj.countyName} · ${dist.label}`,
            party: cand.p,
            partyLabel: cand.pl,
            elected: !!cand.e,
            votes: cand.v,
            pct: cand.r,
            actionHint: '議員名單',
            tierBoost: 15,
            hay,
            payload: {
              type: 'councilor',
              countyId: cObj.countyId,
              distId: dist.id,
              candidateName: cand.name,
            },
          });
        }
      }
    }
  }

  function buildTownshipsIndex(townshipsData) {
    if (!townshipsData || index.townships.length > 0) return;
    for (const town of townshipsData) {
      const winner = town.candidates.find((x) => x.e) || town.candidates[0];
      const townRole = town.isIndig ? '山地原住民區長' : '鄉鎮市長';
      const townHay = normalizeSearchText(
        `${town.countyName} ${town.name} ${townRole} 鄉鎮長 鄉長 鎮長 市長 區長 ${town.candidates.map((x) => `${x.name} ${x.pl} ${partySearchAlias(x.p)}`).join(' ')}`
      );

      index.townships.push({
        uid: `town:${town.countyId}:${town.dCode}`,
        scope: 'township',
        kind: 'township_area',
        kindLabel: town.isIndig ? '原住民區' : '鄉鎮市',
        primary: `${town.countyName} ${town.name}`,
        primaryNorm: normalizeSearchText(`${town.countyName} ${town.name}`),
        subtitle: winner
          ? `${townRole}當選：${winner.name}（${winner.r.toFixed(2)}%）· 共 ${town.candidates.length} 人參選`
          : `${townRole} · 共 ${town.candidates.length} 人參選`,
        party: winner?.p || null,
        partyLabel: winner?.pl || '',
        elected: false,
        votes: winner?.v || 0,
        pct: winner?.r ?? null,
        actionHint: '鄉鎮長',
        tierBoost: 11,
        hay: townHay,
        payload: {
          type: 'township',
          countyId: town.countyId,
          query: town.name,
        },
      });

      for (const cand of town.candidates) {
        const hay = normalizeSearchText(
          `${cand.name} ${town.countyName} ${town.name} ${townRole} 鄉鎮長 鄉長 鎮長 區長 ${cand.pl} ${partySearchAlias(cand.p)} ${cand.e ? '當選' : ''}`
        );
        index.townships.push({
          uid: `towncand:${town.countyId}:${town.dCode}:${cand.no}:${cand.name}`,
          scope: 'township',
          kind: 'township_cand',
          kindLabel: '鄉鎮市長',
          primary: cand.name,
          primaryNorm: normalizeSearchText(cand.name),
          subtitle: `${town.countyName} ${town.name} · ${townRole}候選人`,
          party: cand.p,
          partyLabel: cand.pl,
          elected: !!cand.e,
          votes: cand.v,
          pct: cand.r,
          actionHint: '鄉鎮長',
          tierBoost: 13,
          hay,
          payload: {
            type: 'township',
            countyId: town.countyId,
            query: cand.name,
          },
        });
      }
    }
  }

  function ingestCountyVillages(countyData) {
    if (!countyData || index.indexedVillageCounties.has(countyData.countyId)) return;
    index.indexedVillageCounties.add(countyData.countyId);
    const { countyId, countyName, towns } = countyData;

    for (const town of towns) {
      for (const vil of town.villages) {
        const cands = vil.cands || [];
        const winner = cands.find((x) => x.e) || cands[0];
        const candNames = cands.map((x) => `${x.name} ${x.pl} ${partySearchAlias(x.p)}`).join(' ');
        const vilHay = normalizeSearchText(
          `${countyName} ${town.name} ${vil.name} 村里長 里長 村長 ${candNames}`
        );

        index.villages.push({
          uid: `vil:${countyId}:${town.dCode}:${vil.vCode}`,
          scope: 'village',
          kind: 'village',
          kindLabel: '村里長',
          primary: `${town.name} ${vil.name}`,
          primaryNorm: normalizeSearchText(`${vil.name} ${town.name} ${countyName}`),
          subtitle: winner
            ? `${countyName} · 當選：${winner.name}${cands.length > 1 ? `（共 ${cands.length} 人參選）` : '（同額競選）'}`
            : `${countyName} · 中選會同步中`,
          party: winner?.p || null,
          partyLabel: winner?.pl || '',
          elected: !!winner?.e,
          votes: winner?.v || 0,
          pct: winner?.r ?? null,
          actionHint: '村里名單',
          tierBoost: 6,
          hay: vilHay,
          payload: {
            type: 'village',
            countyId,
            townCode: town.dCode,
            query: vil.name,
          },
        });

        for (const cand of cands) {
          const cHay = normalizeSearchText(
            `${cand.name} ${countyName} ${town.name} ${vil.name} 村里長 里長 村長 ${cand.pl} ${partySearchAlias(cand.p)} ${cand.e ? '當選' : ''}`
          );
          index.villages.push({
            uid: `vilcand:${countyId}:${town.dCode}:${vil.vCode}:${cand.no}:${cand.name}`,
            scope: 'village',
            kind: 'village_cand',
            kindLabel: '村里長',
            primary: cand.name,
            primaryNorm: normalizeSearchText(cand.name),
            subtitle: `${countyName} ${town.name} ${vil.name}`,
            party: cand.p,
            partyLabel: cand.pl,
            elected: !!cand.e,
            votes: cand.v,
            pct: cand.r,
            actionHint: '村里名單',
            tierBoost: 8,
            hay: cHay,
            payload: {
              type: 'village',
              countyId,
              townCode: town.dCode,
              query: cand.name,
            },
          });
        }
      }
    }

    uiState.villagesLoadedCount = index.indexedVillageCounties.size;
    if (uiState.villagesLoadedCount >= COUNTIES.length) {
      uiState.villagesAllLoaded = true;
    }
  }

  function syncAlreadyCachedVillages() {
    const map = getLoadedVillagesMap ? getLoadedVillagesMap() : {};
    for (const countyData of Object.values(map)) {
      if (countyData) ingestCountyVillages(countyData);
    }
  }

  async function loadCoreDatasets() {
    if (uiState.coreLoaded || uiState.loadingCore) return;
    uiState.loadingCore = true;
    renderStatus();
    try {
      const [cAll, towns] = await Promise.all([ensureCouncilors(), ensureTownships()]);
      buildCouncilorsIndex(cAll);
      buildTownshipsIndex(towns);
      syncAlreadyCachedVillages();
      uiState.coreLoaded = true;
    } finally {
      uiState.loadingCore = false;
      if (uiState.open) {
        runSearchAndRender();
      }
    }
  }

  async function loadAllVillages() {
    if (uiState.villagesAllLoaded || uiState.villagesLoading) return;
    uiState.villagesLoading = true;
    renderStatus();
    try {
      syncAlreadyCachedVillages();
      const missing = COUNTIES.map((c) => c.id).filter((id) => !index.indexedVillageCounties.has(id));
      const batchSize = 6;
      for (let i = 0; i < missing.length; i += batchSize) {
        const batch = missing.slice(i, i + batchSize);
        const loaded = await Promise.all(batch.map((cid) => ensureCountyVillages(cid)));
        for (const item of loaded) {
          if (item) ingestCountyVillages(item);
        }
        if (uiState.open) {
          renderStatus();
          if (uiState.query.trim()) {
            runSearchAndRender();
          }
        }
      }
      uiState.villagesAllLoaded = index.indexedVillageCounties.size >= COUNTIES.length;
    } finally {
      uiState.villagesLoading = false;
      if (uiState.open) {
        runSearchAndRender();
      }
    }
  }

  function maybeAutoLoadVillagesForQuery(queryStr) {
    if (uiState.villagesAllLoaded || uiState.villagesLoading) return;
    const norm = normalizeSearchText(queryStr);
    if (!norm) return;
    if (uiState.scope === 'village' || /[村里]/.test(norm)) {
      loadAllVillages();
    }
  }

  function computeMatches(rawQuery) {
    const fullQuery = normalizeSearchText(rawQuery);
    const tokens = tokenizeQuery(rawQuery);
    if (tokens.length === 0) {
      return {
        tokens: [],
        counts: { all: 0, mayor: 0, councilor: 0, township: 0, village: 0 },
        items: [],
      };
    }

    const pools = {
      mayor: index.mayors,
      councilor: index.councilors,
      township: index.townships,
      village: index.villages,
    };

    const hitsByScope = { mayor: [], councilor: [], township: [], village: [] };
    for (const [scopeKey, list] of Object.entries(pools)) {
      for (let i = 0; i < list.length; i++) {
        const rec = list[i];
        if (matchesTokens(rec.hay, tokens)) {
          hitsByScope[scopeKey].push({
            rec,
            score: scoreRecord(rec, fullQuery, tokens),
          });
        }
      }
      hitsByScope[scopeKey].sort((a, b) => b.score - a.score);
    }

    const counts = {
      mayor: hitsByScope.mayor.length,
      councilor: hitsByScope.councilor.length,
      township: hitsByScope.township.length,
      village: hitsByScope.village.length,
    };
    counts.all = counts.mayor + counts.councilor + counts.township + counts.village;

    let selected;
    if (uiState.scope === 'all') {
      selected = [
        ...hitsByScope.mayor.slice(0, 18),
        ...hitsByScope.councilor.slice(0, 20),
        ...hitsByScope.township.slice(0, 14),
        ...hitsByScope.village.slice(0, 14),
      ]
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_RESULTS_ALL)
        .map((x) => x.rec);
    } else {
      selected = (hitsByScope[uiState.scope] || [])
        .slice(0, MAX_RESULTS_SCOPED)
        .map((x) => x.rec);
    }

    return { tokens, counts, items: selected };
  }

  function renderScopeTabs(counts) {
    const hasQuery = uiState.query.trim().length > 0;
    scopesEl.innerHTML = SCOPE_TABS.map((t) => {
      const countBadge = hasQuery ? `<span class="gs-scope-count num">${fmt(counts[t.id] || 0)}</span>` : '';
      return `<button type="button" class="gs-scope-btn ${uiState.scope === t.id ? 'active' : ''}" data-gs-scope="${t.id}" role="tab" aria-selected="${uiState.scope === t.id ? 'true' : 'false'}">${t.label}${countBadge}</button>`;
    }).join('');
  }

  function renderStatus() {
    const coreBadge = uiState.coreLoaded
      ? '<span class="gs-stat-ok">縣市長・1,493 議員・204 鄉鎮長已就緒</span>'
      : '<span class="gs-stat-loading">正在載入議員與鄉鎮長索引…</span>';

    let vilPart = '';
    if (uiState.villagesAllLoaded) {
      vilPart = '<span class="gs-stat-ok">全台 22 縣市 7,776 村里已就緒</span>';
    } else if (uiState.villagesLoading) {
      vilPart = `<span class="gs-stat-loading">村里長索引載入中（${uiState.villagesLoadedCount} / ${COUNTIES.length} 縣市）…</span>`;
    } else {
      const partialNote = uiState.villagesLoadedCount > 0 ? `（已載入 ${uiState.villagesLoadedCount} 縣市）` : '';
      vilPart = `<button type="button" class="gs-load-vil-btn" id="btn-gs-load-villages">載入全台 7,776 村里長索引${partialNote}</button>`;
    }

    statusEl.innerHTML = `<div class="gs-status-row">${coreBadge}<span class="gs-status-sep">·</span>${vilPart}</div>`;

    document.getElementById('btn-gs-load-villages')?.addEventListener('click', () => {
      loadAllVillages();
    });
  }

  function renderEmptyState() {
    uiState.results = [];
    uiState.activeIdx = -1;
    bodyEl.innerHTML = `
      <div class="gs-empty-wrap">
        <div class="gs-section-label">熱門快速搜尋</div>
        <div class="gs-quick-chips">
          ${QUICK_SUGGESTIONS.map(
            (s) => `<button type="button" class="gs-chip" data-gs-suggest="${escapeHtml(s.query)}">${escapeHtml(s.label)}</button>`
          ).join('')}
        </div>

        <div class="gs-section-label" style="margin-top:16px">搜尋技巧</div>
        <ul class="gs-tips">
          <li><strong>跨層級一次查</strong>：直接輸入候選人姓名、縣市、鄉鎮區、選區或村里名稱。</li>
          <li><strong>空格多關鍵字</strong>：例如輸入 <code>台北 民眾黨</code>、<code>台中 民進黨</code>、<code>花蓮 驗票</code>。</li>
          <li><strong>繁異體通用</strong>：輸入 <code>臺北</code> 或 <code>台北</code> 皆可即時比對。</li>
          <li><strong>鍵盤高速操作</strong>：任何頁面按 <kbd>Ctrl K</kbd> 或 <kbd>/</kbd> 開啟，<kbd>↑</kbd><kbd>↓</kbd> 切換，<kbd>Enter</kbd> 直達。</li>
        </ul>
      </div>
    `;
  }

  function renderResultRow(rec, idx, tokens) {
    const isActive = idx === uiState.activeIdx;
    const kindCls = `gs-kind-${rec.scope}`;
    const partyHtml = rec.party ? partyBadge(rec.party, rec.partyLabel) : '';
    const statusHtml = rec.recount
      ? '<span class="tag-alert">驗票</span>'
      : rec.elected
        ? `<span class="elected-pill" style="--pc:${(PARTY_META[rec.party] || PARTY_META.OTH).color}">${rec.tentative ? '暫領先' : '◎ 當選'}</span>`
        : rec.flipped
          ? '<span class="meta-chip chip-amber">翻轉</span>'
          : '';

    let rightMetricHtml = '';
    if (rec.votes > 0 && rec.pct !== null && rec.pct !== undefined) {
      rightMetricHtml = `
        <div class="gs-metric">
          <strong class="num">${rec.pct.toFixed(2)}%</strong>
          <span class="num">${rec.votesCaption || `${fmt(rec.votes)} 票`}</span>
        </div>
      `;
    }

    return `
      <button type="button" class="gs-item ${isActive ? 'is-active' : ''}" data-gs-idx="${idx}" role="option" aria-selected="${isActive ? 'true' : 'false'}">
        <span class="gs-kind-badge ${kindCls}">${escapeHtml(rec.kindLabel)}</span>
        <div class="gs-item-main">
          <div class="gs-item-top">
            <span class="gs-item-title">${highlightText(rec.primary, tokens)}</span>
            ${partyHtml}
            ${statusHtml}
          </div>
          <div class="gs-item-sub">${highlightText(rec.subtitle, tokens)}</div>
        </div>
        ${rightMetricHtml}
        <span class="gs-action-hint">${escapeHtml(rec.actionHint)} →</span>
      </button>
    `;
  }

  function runSearchAndRender() {
    const q = uiState.query;
    clearBtn.hidden = !q;

    if (!q.trim()) {
      renderScopeTabs({ all: 0, mayor: 0, councilor: 0, township: 0, village: 0 });
      renderStatus();
      renderEmptyState();
      return;
    }

    maybeAutoLoadVillagesForQuery(q);
    const { tokens, counts, items } = computeMatches(q);
    uiState.results = items;
    if (items.length === 0) {
      uiState.activeIdx = -1;
    } else if (uiState.activeIdx < 0 || uiState.activeIdx >= items.length) {
      uiState.activeIdx = 0;
    }

    renderScopeTabs(counts);
    renderStatus();

    if (items.length === 0) {
      const suggestLoadVil =
        !uiState.villagesAllLoaded && !uiState.villagesLoading
          ? `<button type="button" class="btn-tactical primary" id="btn-gs-empty-load-vil" style="margin-top:10px">載入全台 7,776 村里長再搜一次</button>`
          : uiState.villagesLoading
            ? '<p class="gs-empty-sub">正在載入全台村里長索引，載入完成將自動更新結果…</p>'
            : '';

      bodyEl.innerHTML = `
        <div class="gs-no-results">
          <div class="gs-no-title">找不到與「${escapeHtml(q.trim())}」相符的選舉資料</div>
          <p class="gs-empty-sub">可嘗試縮短關鍵字、切換上方「全部」分類，或改以縣市／候選人姓名搜尋。</p>
          ${suggestLoadVil}
        </div>
      `;
      document.getElementById('btn-gs-empty-load-vil')?.addEventListener('click', () => {
        loadAllVillages();
      });
      return;
    }

    const totalForScope = counts[uiState.scope] || 0;
    const summaryLine =
      totalForScope > items.length
        ? `共找到 <strong>${fmt(totalForScope)}</strong> 筆，顯示最相關前 ${items.length} 筆`
        : `共找到 <strong>${fmt(totalForScope)}</strong> 筆相關戰情資料`;

    bodyEl.innerHTML = `
      <div class="gs-result-summary">${summaryLine}</div>
      <div class="gs-results-list" role="listbox" aria-label="搜尋結果">
        ${items.map((rec, i) => renderResultRow(rec, i, tokens)).join('')}
      </div>
    `;
  }

  function updateActiveVisual() {
    const rows = bodyEl.querySelectorAll('.gs-item');
    rows.forEach((row, idx) => {
      const active = idx === uiState.activeIdx;
      row.classList.toggle('is-active', active);
      row.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectResultAt(idx) {
    const rec = uiState.results[idx];
    if (!rec) return;
    close();
    onNavigate(rec.payload);
  }

  function open(initialQuery = null) {
    buildMayorsIndex();
    syncAlreadyCachedVillages();
    uiState.open = true;
    modalEl.classList.add('open');
    modalEl.setAttribute('aria-hidden', 'false');
    triggerBtn.setAttribute('aria-expanded', 'true');
    if (typeof initialQuery === 'string') {
      uiState.query = initialQuery;
      inputEl.value = initialQuery;
    }
    loadCoreDatasets();
    runSearchAndRender();
    requestAnimationFrame(() => {
      inputEl.focus();
      inputEl.select();
    });
  }

  function close() {
    if (!uiState.open) return;
    uiState.open = false;
    modalEl.classList.remove('open');
    modalEl.setAttribute('aria-hidden', 'true');
    triggerBtn.setAttribute('aria-expanded', 'false');
  }

  // ===== EVENT WIRING =====
  triggerBtn.addEventListener('click', () => open());
  closeBtn?.addEventListener('click', () => close());

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) close();
  });

  clearBtn.addEventListener('click', () => {
    uiState.query = '';
    inputEl.value = '';
    uiState.activeIdx = -1;
    runSearchAndRender();
    inputEl.focus();
  });

  inputEl.addEventListener('compositionstart', () => {
    uiState.composing = true;
  });

  inputEl.addEventListener('compositionend', (e) => {
    uiState.composing = false;
    uiState.query = e.target.value;
    uiState.activeIdx = 0;
    runSearchAndRender();
  });

  inputEl.addEventListener('input', (e) => {
    uiState.query = e.target.value;
    clearBtn.hidden = !uiState.query;
    if (uiState.composing) return;
    uiState.activeIdx = 0;
    runSearchAndRender();
  });

  inputEl.addEventListener('keydown', (e) => {
    if (uiState.composing) return;
    if (e.key === 'ArrowDown') {
      if (uiState.results.length > 0) {
        e.preventDefault();
        uiState.activeIdx = (uiState.activeIdx + 1) % uiState.results.length;
        updateActiveVisual();
      }
    } else if (e.key === 'ArrowUp') {
      if (uiState.results.length > 0) {
        e.preventDefault();
        uiState.activeIdx = (uiState.activeIdx - 1 + uiState.results.length) % uiState.results.length;
        updateActiveVisual();
      }
    } else if (e.key === 'Enter') {
      if (uiState.activeIdx >= 0 && uiState.results[uiState.activeIdx]) {
        e.preventDefault();
        selectResultAt(uiState.activeIdx);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  scopesEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gs-scope]');
    if (!btn) return;
    uiState.scope = btn.dataset.gsScope;
    uiState.activeIdx = 0;
    if (uiState.scope === 'village') {
      loadAllVillages();
    }
    runSearchAndRender();
    inputEl.focus();
  });

  bodyEl.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-gs-suggest]');
    if (chip) {
      uiState.query = chip.dataset.gsSuggest;
      inputEl.value = uiState.query;
      uiState.activeIdx = 0;
      runSearchAndRender();
      inputEl.focus();
      return;
    }

    const row = e.target.closest('[data-gs-idx]');
    if (row) {
      const idx = Number(row.dataset.gsIdx);
      selectResultAt(idx);
    }
  });

  bodyEl.addEventListener('mousemove', (e) => {
    const row = e.target.closest('[data-gs-idx]');
    if (!row) return;
    const idx = Number(row.dataset.gsIdx);
    if (idx !== uiState.activeIdx) {
      uiState.activeIdx = idx;
      updateActiveVisual();
    }
  });

  // Global keyboard shortcuts: Ctrl/Cmd+K or '/'
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (uiState.open) close();
      else open();
      return;
    }

    if (e.key === '/' && !uiState.open && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !document.activeElement?.isContentEditable) {
        e.preventDefault();
        open();
      }
    }
  });

  return {
    open,
    close,
    isOpen: () => uiState.open,
  };
}
