import './styles/main.css';
import { COUNTIES, COUNTY_MAP } from './data/electionData.js';
import { TaiwanMap3D } from './scene/TaiwanMap3D.js';
import {
  renderCountyInspector,
  renderCouncilsView,
  renderHoverTooltip,
  renderInsightsView,
  renderMayorsView,
  renderReferendumView,
} from './ui/views.js';

const state = {
  activeTab: 'map3d',
  layerMode: 'party',
  heightMetric: 'votes',
  compareYear: '2026',
  selectedCountyId: null,
  mayorsFilter: 'all',
  mayorsQuery: '',
  mayorsSort: 'default',
  refSort: 'agreePct',
};

const canvasMount = document.getElementById('canvas-mount');
const labelsLayer = document.getElementById('labels-layer');
const tooltipEl = document.getElementById('map-tooltip');
const inspectorEl = document.getElementById('inspector-drawer');
const overlayEl = document.getElementById('data-view-overlay');
const legendEl = document.getElementById('hud-legend');
const quickSelect = document.getElementById('quick-county-select');
const hudLeft = document.getElementById('hud-left');

// Populate quick county jump select
for (const c of COUNTIES) {
  const opt = document.createElement('option');
  opt.value = c.id;
  opt.textContent = `${c.name}（${c.winner.name} · ${c.winner.pct.toFixed(1)}%）${c.recount ? ' [驗票]' : ''}`;
  quickSelect.appendChild(opt);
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
    const ttW = 260;
    const ttH = 165;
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
  hudLeft.classList.remove('mobile-open');

  const closeBtn = document.getElementById('btn-close-inspector');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      map3d.selectCounty(null, false);
    });
  }

  const refocusBtn = document.getElementById('btn-refocus-county');
  if (refocusBtn) {
    refocusBtn.addEventListener('click', () => {
      map3d.selectCounty(county.id, true);
    });
  }

  const refLayerBtn = document.getElementById('btn-goto-ref-layer');
  if (refLayerBtn) {
    refLayerBtn.addEventListener('click', () => {
      setLayerMode('referendum');
    });
  }
}

function closeInspector() {
  inspectorEl.classList.remove('open');
}

function updateLegend() {
  if (state.layerMode === 'party') {
    legendEl.innerHTML = `
      <span class="leg-item"><span class="leg-swatch" style="background:#2589ff"></span>國民黨 11 席</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#16c972"></span>民進黨 10 席</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#e2a93b"></span>無黨籍 1 席</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#f59e0b;border-radius:50%"></span>千分之三驗票光環（雲林 / 花蓮）</span>
    `;
  } else if (state.layerMode === 'flip') {
    legendEl.innerHTML = `
      <span class="leg-item"><span class="leg-swatch" style="background:#fde047"></span>高起亮邊：8 縣市政黨輪替</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#16c972"></span>藍轉綠 6（中、竹縣、彰、雲、嘉市、宜）</span>
      <span class="leg-item"><span class="leg-swatch" style="background:#2589ff"></span>轉藍 2（澎、金）</span>
    `;
  } else if (state.layerMode === 'turnout') {
    legendEl.innerHTML = `
      <span class="leg-item">投票率色階：</span>
      <span class="leg-item">38.6%（金門）</span>
      <span class="leg-ramp" style="background:linear-gradient(90deg,#164e63,#06b6d4,#f59e0b,#f43f5e)"></span>
      <span class="leg-item">72.1%（台北）</span>
    `;
  } else if (state.layerMode === 'referendum') {
    legendEl.innerHTML = `
      <span class="leg-item">公投第 22 案同意率（全台 22 縣市皆同意多於不同意）：</span>
      <span class="leg-item">56.2%</span>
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

function renderActiveDataView() {
  const footerHtml = `
    <div class="view-container">
      <footer class="source-footer">
        <span>資料來源：中華民國中央選舉委員會 2026/11/28 開票統計（2026/11/29 00:10 完成開票）· 地理邊界：內政部國土測繪中心</span>
        <span>註：正式當選名單以中選會 12 月 2 日審定公告為準；雲林、花蓮已達法定重新計票門檻。</span>
      </footer>
    </div>
  `;

  if (state.activeTab === 'mayors') {
    overlayEl.innerHTML =
      renderMayorsView({
        query: state.mayorsQuery,
        filter: state.mayorsFilter,
        sort: state.mayorsSort,
      }) + footerHtml;
    bindMayorsViewEvents();
  } else if (state.activeTab === 'councils') {
    overlayEl.innerHTML = renderCouncilsView() + footerHtml;
    bindJumpDelegates();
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
      const cid = el.dataset.jumpCounty;
      jumpToCountyOn3D(cid);
    });
  });
  overlayEl.querySelectorAll('[data-jump-ref]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToCountyOn3D(el.dataset.jumpRef, 'referendum');
    });
  });
}

function bindMayorsViewEvents() {
  const searchEl = document.getElementById('mayor-search');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      state.mayorsQuery = e.target.value;
      renderActiveDataView();
      const nextInput = document.getElementById('mayor-search');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });
  }
  overlayEl.querySelectorAll('#mayor-filters .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mayorsFilter = btn.dataset.filter;
      renderActiveDataView();
    });
  });
  const sortEl = document.getElementById('mayor-sort');
  if (sortEl) {
    sortEl.addEventListener('change', (e) => {
      state.mayorsSort = e.target.value;
      renderActiveDataView();
    });
  }
  bindJumpDelegates();
}

function bindReferendumEvents() {
  const sortEl = document.getElementById('ref-sort');
  if (sortEl) {
    sortEl.addEventListener('change', (e) => {
      state.refSort = e.target.value;
      renderActiveDataView();
    });
  }
  const btn3d = document.getElementById('btn-open-ref-3d');
  if (btn3d) {
    btn3d.addEventListener('click', () => {
      switchTab('map3d');
      setLayerMode('referendum');
      map3d.flyToPreset('all');
    });
  }
  bindJumpDelegates();
}

function bindInsightsEvents() {
  const btnFlip = document.getElementById('btn-open-flip-3d');
  if (btnFlip) {
    btnFlip.addEventListener('click', () => {
      switchTab('map3d');
      setLayerMode('flip');
      map3d.flyToPreset('all');
    });
  }
  bindJumpDelegates();
}

// ===== WIRE TOP BAR & 3D HUD CONTROLS =====
document.querySelectorAll('.nav-tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('#layer-controls .hud-btn').forEach((btn) => {
  btn.addEventListener('click', () => setLayerMode(btn.dataset.layer));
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
  }
});

document.querySelectorAll('#camera-presets .preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => map3d.flyToPreset(btn.dataset.preset));
});

document.querySelectorAll('.battleground-pills .bg-pill').forEach((btn) => {
  btn.addEventListener('click', () => map3d.selectCounty(btn.dataset.jumpCounty, true));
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
});

document.getElementById('btn-mobile-hud').addEventListener('click', () => {
  hudLeft.classList.toggle('mobile-open');
});

// Keyboard Escape closes inspector
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.selectedCountyId) {
    map3d.selectCounty(null, false);
  }
});

updateLegend();
