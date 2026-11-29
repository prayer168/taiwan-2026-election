import './styles/main.css';
import { COUNTIES, COUNTY_MAP } from './data/electionData.js';
import { BLOC_SUMMARY } from './data/blocSummaryData.js';
import { TaiwanMap3D } from './scene/TaiwanMap3D.js';
import {
  renderCountyInspector,
  renderHoverTooltip,
  renderInsightsView,
  renderMayorsView,
  renderReferendumView,
} from './ui/views.js';
import {
  renderBlocOverviewView,
  renderCouncilorRosterView,
  renderGrassrootsRosterView,
} from './ui/rosterViews.js';
import { createGlobalSearch } from './ui/globalSearch.js';

const state = {
  activeTab: 'map3d',
  layerMode: 'party',
  heightMetric: 'votes',
  compareYear: '2026',
  selectedCountyId: null,
  // Mayors tab
  mayorsFilter: 'all',
  mayorsQuery: '',
  mayorsSort: 'default',
  // Blocs tab
  blocMode: 'votes',
  blocLevel: 'councilor',
  // Councilors tab
  councilSubView: 'roster',
  councilCounty: 'taipei',
  councilDist: 'all',
  councilParty: 'all',
  councilElectedOnly: false,
  councilQuery: '',
  // Grassroots tab (townships & villages)
  grassrootsSub: 'townships',
  townCounty: 'all',
  townParty: 'all',
  townQuery: '',
  villageCounty: 'taipei',
  villageTown: 'all',
  villageParty: 'all',
  villageQuery: '',
  // Referendum tab
  refSort: 'agreePct',
};

// Lazy-loaded official CEC 2026 JSON caches
const dataCache = {
  councilorsAll: null,
  townships: null,
  villagesByCounty: {},
  villageLoading: false,
};

async function ensureCouncilors() {
  if (dataCache.councilorsAll) return dataCache.councilorsAll;
  try {
    const res = await fetch('./data/councilors_all.json');
    if (res.ok) {
      dataCache.councilorsAll = await res.json();
    }
  } catch (err) {
    console.error('Failed loading councilors_all.json:', err);
  }
  return dataCache.councilorsAll;
}

async function ensureTownships() {
  if (dataCache.townships) return dataCache.townships;
  try {
    const res = await fetch('./data/townships.json');
    if (res.ok) {
      dataCache.townships = await res.json();
    }
  } catch (err) {
    console.error('Failed loading townships.json:', err);
  }
  return dataCache.townships;
}

async function ensureCountyVillages(countyId) {
  if (dataCache.villagesByCounty[countyId]) return dataCache.villagesByCounty[countyId];
  dataCache.villageLoading = true;
  try {
    const res = await fetch(`./data/villages/${countyId}.json`);
    if (res.ok) {
      dataCache.villagesByCounty[countyId] = await res.json();
    }
  } catch (err) {
    console.error(`Failed loading villages/${countyId}.json:`, err);
  } finally {
    dataCache.villageLoading = false;
  }
  return dataCache.villagesByCounty[countyId];
}

const canvasMount = document.getElementById('canvas-mount');
const labelsLayer = document.getElementById('labels-layer');
const tooltipEl = document.getElementById('map-tooltip');
const inspectorEl = document.getElementById('inspector-drawer');
const overlayEl = document.getElementById('data-view-overlay');
const legendEl = document.getElementById('hud-legend');
const quickSelect = document.getElementById('quick-county-select');
const hudLeft = document.getElementById('hud-left');
const mobileHudBtn = document.getElementById('btn-mobile-hud');
const mobileBackdrop = document.getElementById('mobile-hud-backdrop');

// Populate quick county jump select
for (const c of COUNTIES) {
  const opt = document.createElement('option');
  opt.value = c.id;
  opt.textContent = `${c.name}（${c.winner.name} · ${c.winner.pct.toFixed(1)}%）${c.recount ? ' [驗票]' : ''}`;
  quickSelect.appendChild(opt);
}

function setMobileHudOpen(open) {
  hudLeft.classList.toggle('mobile-open', open);
  mobileBackdrop.classList.toggle('open', open);
  mobileHudBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

// Initialize Three.js 3D Taiwan Map
const map3d = new TaiwanMap3D(canvasMount, labelsLayer, {
  onSelect: (county) => {
    state.selectedCountyId = county ? county.id : null;
    quickSelect.value = state.selectedCountyId || '';
    if (county) {
      openInspector(county);
    } else {
      closeInspector();
    }
  },
  onHover: (county, pos) => {
    if (!county || !pos) {
      tooltipEl.classList.remove('visible');
      return;
    }
    tooltipEl.innerHTML = renderHoverTooltip(county, state.layerMode, state.compareYear);
    const stageRect = canvasMount.getBoundingClientRect();
    let x = pos.x + 16;
    let y = pos.y + 16;
    const ttW = 265;
    const ttH = 175;
    if (x + ttW > stageRect.width - 12) x = pos.x - ttW - 16;
    if (y + ttH > stageRect.height - 12) y = pos.y - ttH - 12;
    tooltipEl.style.left = `${Math.max(10, x)}px`;
    tooltipEl.style.top = `${Math.max(10, y)}px`;
    tooltipEl.classList.add('visible');
  },
});

function openInspector(county) {
  inspectorEl.innerHTML = renderCountyInspector(county);
  inspectorEl.classList.add('open');
  setMobileHudOpen(false);

  document.getElementById('btn-close-inspector')?.addEventListener('click', () => {
    map3d.selectCounty(null, false);
  });

  document.getElementById('btn-refocus-county')?.addEventListener('click', () => {
    map3d.selectCounty(county.id, true);
  });

  document.getElementById('btn-open-county-councilors')?.addEventListener('click', () => {
    state.councilSubView = 'roster';
    state.councilCounty = county.id;
    state.councilDist = 'all';
    state.councilQuery = '';
    switchTab('councils');
  });

  document.getElementById('btn-open-county-villages')?.addEventListener('click', () => {
    const hasTown = (BLOC_SUMMARY.byCounty[county.id]?.township?.seats?.total || 0) > 0;
    if (hasTown) {
      state.grassrootsSub = 'townships';
      state.townCounty = county.id;
      state.townQuery = '';
    } else {
      state.grassrootsSub = 'villages';
      state.villageCounty = county.id;
      state.villageTown = 'all';
      state.villageQuery = '';
    }
    switchTab('grassroots');
  });
}

function closeInspector() {
  inspectorEl.classList.remove('open');
}

function updateLegend() {
  if (state.layerMode === 'party') {
    legendEl.innerHTML = `
      <span class="leg-item"><span class="leg-swatch" style="background:#2589ff"></span>藍 11 席</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#16c972"></span>綠 10 席</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#e2a93b"></span>無 1 席</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#f59e0b;border-radius:50%"></span>驗票（雲林 / 花蓮）</span>
    `;
  } else if (state.layerMode === 'flip') {
    legendEl.innerHTML = `
      <span class="leg-item"><span class="leg-swatch" style="background:#fde047"></span>8 縣市政黨輪替</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#16c972"></span>藍轉綠 6</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#2589ff"></span>轉藍 2（澎、金）</span>
    `;
  } else if (state.layerMode === 'council_bloc') {
    legendEl.innerHTML = `
      <span class="leg-item">議員藍綠白得票領先：</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#2589ff"></span>藍 36.8%</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#16c972"></span>綠 38.9%</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#2dd4bf"></span>白 4.9%（亮邊 ≥6%）</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#e2a93b"></span>無 17.6%</span>
    `;
  } else if (state.layerMode === 'grassroots') {
    legendEl.innerHTML = `
      <span class="leg-item">基層鄉鎮長／村里長政黨得票：</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#e2a93b"></span>無黨主導</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#2589ff"></span>藍領先</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#16c972"></span>綠領先</span>
    `;
  } else if (state.layerMode === 'turnout') {
    legendEl.innerHTML = `
      <span class="leg-item">投票率：38.6%</span>
      <span class="leg-ramp" style="background:linear-gradient(90deg,#164e63,#06b6d4,#f59e0b,#f43f5e)"></span>
      <span class="leg-item">72.1%（台北）</span>
    `;
  } else if (state.layerMode === 'referendum') {
    legendEl.innerHTML = `
      <span class="leg-item">公投第 22 案同意率：56.2%</span>
      <span class="leg-ramp" style="background:linear-gradient(90deg,#0ea5e9,#14b8a6,#f59e0b,#fb7185)"></span>
      <span class="leg-item">83.4%</span>
    `;
  }
}

function setLayerMode(mode) {
  state.layerMode = mode;
  document.querySelectorAll('#layer-controls .hud-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.layer === mode);
  });
  document.getElementById('sub-height-metric').style.display = mode === 'party' ? 'block' : 'none';
  document.getElementById('sub-flip-year').style.display = mode === 'flip' ? 'block' : 'none';
  map3d.setLayerMode(mode);
  updateLegend();
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.nav-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  setMobileHudOpen(false);
  if (tab === 'map3d') {
    overlayEl.classList.remove('active');
    map3d.setPaused(false);
    return;
  }
  map3d.setPaused(true);
  overlayEl.classList.add('active');
  overlayEl.scrollTop = 0;
  renderActiveDataView();
}

function jumpToCountyOn3D(countyId, targetLayer = null) {
  switchTab('map3d');
  if (targetLayer) setLayerMode(targetLayer);
  if (countyId && COUNTY_MAP[countyId]) {
    map3d.selectCounty(countyId, true);
  }
}

async function renderActiveDataView() {
  const footerHtml = `
    <div class="view-container">
      <footer class="source-footer">
        <span>資料來源：中華民國中央選舉委員會 115 年地方公職人員選舉官方計票資訊（vote.cec.gov.tw）· 地理邊界：內政部國土測繪中心</span>
        <span>註：正式當選名單以中選會 12 月 2 日審定公告為準；雲林、花蓮縣長已達千分之三重新計票門檻。</span>
      </footer>
    </div>
  `;

  if (state.activeTab === 'blocs') {
    overlayEl.innerHTML = renderBlocOverviewView(state) + footerHtml;
    bindBlocsEvents();
  } else if (state.activeTab === 'mayors') {
    overlayEl.innerHTML =
      renderMayorsView({
        query: state.mayorsQuery,
        filter: state.mayorsFilter,
        sort: state.mayorsSort,
      }) + footerHtml;
    bindMayorsViewEvents();
  } else if (state.activeTab === 'councils') {
    if (state.councilSubView === 'roster' && !dataCache.councilorsAll) {
      overlayEl.innerHTML = renderCouncilorRosterView(state, null);
      await ensureCouncilors();
      if (state.activeTab !== 'councils') return;
    }
    overlayEl.innerHTML = renderCouncilorRosterView(state, dataCache.councilorsAll) + footerHtml;
    bindCouncilsRosterEvents();
  } else if (state.activeTab === 'grassroots') {
    if (state.grassrootsSub === 'townships') {
      if (!dataCache.townships) {
        overlayEl.innerHTML = renderGrassrootsRosterView(state, null, null, false);
        await ensureTownships();
        if (state.activeTab !== 'grassroots') return;
      }
      overlayEl.innerHTML = renderGrassrootsRosterView(state, dataCache.townships, null, false) + footerHtml;
    } else {
      const cid = state.villageCounty;
      if (!dataCache.villagesByCounty[cid]) {
        overlayEl.innerHTML = renderGrassrootsRosterView(state, dataCache.townships, null, true);
        await ensureCountyVillages(cid);
        if (state.activeTab !== 'grassroots' || state.villageCounty !== cid) return;
      }
      overlayEl.innerHTML =
        renderGrassrootsRosterView(state, dataCache.townships, dataCache.villagesByCounty[cid], false) + footerHtml;
    }
    bindGrassrootsEvents();
  } else if (state.activeTab === 'referendum') {
    overlayEl.innerHTML = renderReferendumView(state.refSort) + footerHtml;
    bindReferendumEvents();
  } else if (state.activeTab === 'insights') {
    overlayEl.innerHTML = renderInsightsView() + footerHtml;
    bindInsightsEvents();
  }
}

function bindJumpDelegates() {
  overlayEl.querySelectorAll('[data-jump-county]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToCountyOn3D(el.dataset.jumpCounty);
    });
  });
  overlayEl.querySelectorAll('[data-jump-ref]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToCountyOn3D(el.dataset.jumpRef, 'referendum');
    });
  });
}

function bindBlocsEvents() {
  overlayEl.querySelectorAll('[data-bloc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.blocMode = btn.dataset.blocMode;
      renderActiveDataView();
    });
  });
  overlayEl.querySelectorAll('[data-bloc-level]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.blocLevel = btn.dataset.blocLevel;
      renderActiveDataView();
    });
  });
  document.getElementById('btn-open-council-3d')?.addEventListener('click', () => {
    switchTab('map3d');
    setLayerMode('council_bloc');
    map3d.flyToPreset('all');
  });
  bindJumpDelegates();
}

function bindImeSafeSearchInput(id, onValue) {
  const input = document.getElementById(id);
  if (!input) return;
  let composing = false;
  const commit = (val, pos) => {
    onValue(val);
    renderActiveDataView();
    const next = document.getElementById(id);
    if (next) {
      next.focus();
      if (typeof pos === 'number') next.setSelectionRange(pos, pos);
    }
  };
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', (e) => {
    composing = false;
    commit(e.target.value, e.target.selectionStart);
  });
  input.addEventListener('input', (e) => {
    if (composing || e.isComposing) return;
    commit(e.target.value, e.target.selectionStart);
  });
}

function bindMayorsViewEvents() {
  bindImeSafeSearchInput('mayor-search', (val) => {
    state.mayorsQuery = val;
  });
  overlayEl.querySelectorAll('#mayor-filters .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mayorsFilter = btn.dataset.filter;
      renderActiveDataView();
    });
  });
  document.getElementById('mayor-sort')?.addEventListener('change', (e) => {
    state.mayorsSort = e.target.value;
    renderActiveDataView();
  });
  bindJumpDelegates();
}

function bindCouncilsRosterEvents() {
  overlayEl.querySelectorAll('[data-council-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.councilSubView = btn.dataset.councilSub;
      renderActiveDataView();
    });
  });
  document.getElementById('council-county-sel')?.addEventListener('change', (e) => {
    state.councilCounty = e.target.value;
    state.councilDist = 'all';
    renderActiveDataView();
  });
  document.getElementById('council-dist-sel')?.addEventListener('change', (e) => {
    state.councilDist = e.target.value;
    renderActiveDataView();
  });
  document.getElementById('council-elected-only')?.addEventListener('change', (e) => {
    state.councilElectedOnly = e.target.checked;
    renderActiveDataView();
  });
  bindImeSafeSearchInput('council-search', (val) => {
    state.councilQuery = val;
    if (val.trim()) state.councilDist = 'all';
  });
  overlayEl.querySelectorAll('#council-party-pills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.councilParty = btn.dataset.cparty;
      renderActiveDataView();
    });
  });
  bindJumpDelegates();
}

function bindGrassrootsEvents() {
  overlayEl.querySelectorAll('[data-grass-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.grassrootsSub = btn.dataset.grassSub;
      renderActiveDataView();
    });
  });
  // Townships controls
  document.getElementById('town-county-sel')?.addEventListener('change', (e) => {
    state.townCounty = e.target.value;
    renderActiveDataView();
  });
  bindImeSafeSearchInput('town-search', (val) => {
    state.townQuery = val;
  });
  overlayEl.querySelectorAll('#town-party-pills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.townParty = btn.dataset.tparty;
      renderActiveDataView();
    });
  });

  // Villages controls
  document.getElementById('vil-county-sel')?.addEventListener('change', (e) => {
    state.villageCounty = e.target.value;
    state.villageTown = 'all';
    state.villageQuery = '';
    renderActiveDataView();
  });
  document.getElementById('vil-town-sel')?.addEventListener('change', (e) => {
    state.villageTown = e.target.value;
    renderActiveDataView();
  });
  bindImeSafeSearchInput('vil-search', (val) => {
    state.villageQuery = val;
  });
  overlayEl.querySelectorAll('#vil-party-pills .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.villageParty = btn.dataset.vparty;
      renderActiveDataView();
    });
  });
}

function bindReferendumEvents() {
  document.getElementById('ref-sort')?.addEventListener('change', (e) => {
    state.refSort = e.target.value;
    renderActiveDataView();
  });
  document.getElementById('btn-open-ref-3d')?.addEventListener('click', () => {
    switchTab('map3d');
    setLayerMode('referendum');
    map3d.flyToPreset('all');
  });
  bindJumpDelegates();
}

function bindInsightsEvents() {
  document.getElementById('btn-open-flip-3d')?.addEventListener('click', () => {
    switchTab('map3d');
    setLayerMode('flip');
    map3d.flyToPreset('all');
  });
  bindJumpDelegates();
}

// ===== WIRE TOP BAR & 3D HUD CONTROLS =====
document.querySelectorAll('.nav-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('#layer-controls .hud-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setLayerMode(btn.dataset.layer);
    if (window.innerWidth <= 860) setMobileHudOpen(false);
  });
});

document.querySelectorAll('#sub-height-metric .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.heightMetric = btn.dataset.height;
    document.querySelectorAll('#sub-height-metric .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    map3d.setHeightMetric(state.heightMetric);
  });
});

document.querySelectorAll('#sub-flip-year .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.compareYear = btn.dataset.year;
    document.querySelectorAll('#sub-flip-year .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    map3d.setCompareYear(state.compareYear);
  });
});

quickSelect.addEventListener('change', (e) => {
  if (e.target.value) {
    map3d.selectCounty(e.target.value, true);
    setMobileHudOpen(false);
  }
});

document.querySelectorAll('#camera-presets .preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    map3d.flyToPreset(btn.dataset.preset);
    if (window.innerWidth <= 860) setMobileHudOpen(false);
  });
});

document.querySelectorAll('.battleground-pills .bg-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    map3d.selectCounty(btn.dataset.jumpCounty, true);
    setMobileHudOpen(false);
  });
});

const toggleLabelsBtn = document.getElementById('toggle-labels');
toggleLabelsBtn.addEventListener('click', () => {
  const next = !toggleLabelsBtn.classList.contains('active');
  toggleLabelsBtn.classList.toggle('active', next);
  map3d.setShowLabels(next);
});

const toggleTowersBtn = document.getElementById('toggle-towers');
toggleTowersBtn.addEventListener('click', () => {
  const next = !toggleTowersBtn.classList.contains('active');
  toggleTowersBtn.classList.toggle('active', next);
  map3d.setShowTowers(next);
});

const toggleRotateBtn = document.getElementById('toggle-rotate');
toggleRotateBtn.addEventListener('click', () => {
  const next = !toggleRotateBtn.classList.contains('active');
  toggleRotateBtn.classList.toggle('active', next);
  map3d.setAutoRotate(next);
});

document.getElementById('btn-reset-cam').addEventListener('click', () => {
  map3d.flyToPreset('all');
  if (window.innerWidth <= 860) setMobileHudOpen(false);
});

mobileHudBtn.addEventListener('click', () => {
  setMobileHudOpen(!hudLeft.classList.contains('mobile-open'));
});

mobileBackdrop.addEventListener('click', () => {
  setMobileHudOpen(false);
});

// Initialize Global Tactical Search
const globalSearch = createGlobalSearch({
  ensureCouncilors,
  ensureTownships,
  ensureCountyVillages,
  getLoadedVillagesMap: () => dataCache.villagesByCounty,
  onNavigate: (payload) => {
    if (!payload) return;
    if (payload.type === 'county' || payload.type === 'mayor') {
      jumpToCountyOn3D(payload.countyId);
    } else if (payload.type === 'district') {
      state.councilSubView = 'roster';
      state.councilCounty = payload.countyId;
      state.councilDist = payload.distId;
      state.councilParty = 'all';
      state.councilElectedOnly = false;
      state.councilQuery = '';
      switchTab('councils');
    } else if (payload.type === 'councilor') {
      state.councilSubView = 'roster';
      state.councilCounty = payload.countyId;
      state.councilDist = payload.distId;
      state.councilParty = 'all';
      state.councilElectedOnly = false;
      state.councilQuery = payload.candidateName || '';
      switchTab('councils');
    } else if (payload.type === 'township') {
      state.grassrootsSub = 'townships';
      state.townCounty = payload.countyId;
      state.townParty = 'all';
      state.townQuery = payload.query || '';
      switchTab('grassroots');
    } else if (payload.type === 'village') {
      state.grassrootsSub = 'villages';
      state.villageCounty = payload.countyId;
      state.villageTown = payload.townCode || 'all';
      state.villageParty = 'all';
      state.villageQuery = payload.query || '';
      switchTab('grassroots');
    }
  },
});

document.getElementById('btn-hud-search')?.addEventListener('click', () => {
  setMobileHudOpen(false);
  globalSearch?.open();
});

// Keyboard Escape closes global search, inspector, or mobile HUD
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (globalSearch?.isOpen()) globalSearch.close();
    else if (hudLeft.classList.contains('mobile-open')) setMobileHudOpen(false);
    else if (state.selectedCountyId) map3d.selectCounty(null, false);
  }
});

updateLegend();
