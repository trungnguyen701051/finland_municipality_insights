import {
  CONFIG,
  METRICS,
  RAW_METRIC_IDS,
  deriveMetric,
  formatValue,
  isFiniteNumber,
  metricColor,
  safeDivide
} from './config.js';

import {
  loadSchema,
  loadGeoJson,
  fetchYearBundle,
  fetchMetricSeries
} from './api.js';

import {
  createMunicipalityMap
} from './map.js';

import {
  renderTrendChart,
  downloadChartSvg,
  downloadChartCsv
} from './charts.js';

const elements = {
  loadingOverlay: document.querySelector('#loading-overlay'),
  loadingMessage: document.querySelector('#loading-message'),
  toast: document.querySelector('#toast'),
  yearSelect: document.querySelector('#year-select'),
  mapYearBadge: document.querySelector('#map-year-badge'),
  metricPalette: document.querySelector('#metric-palette'),
  map: document.querySelector('#map'),
  mapTitle: document.querySelector('#map-title'),
  mapLegend: document.querySelector('#map-legend'),
  resetMap: document.querySelector('#reset-map'),
  searchForm: document.querySelector('#municipality-search'),
  municipalityInput: document.querySelector('#municipality-input'),
  municipalityList: document.querySelector('#municipality-list'),
  detailsTitle: document.querySelector('#details-title'),
  detailsHelp: document.querySelector('#details-help'),
  selectedCode: document.querySelector('#selected-code'),
  summaryCards: document.querySelector('#summary-cards'),
  formulaA: document.querySelector('#formula-a'),
  formulaB: document.querySelector('#formula-b'),
  formulaOperation: document.querySelector('#formula-operation'),
  applyFormula: document.querySelector('#apply-formula'),
  chartPanel: document.querySelector('#chart-panel'),
  chartTitle: document.querySelector('#chart-title'),
  chartSubtitle: document.querySelector('#chart-subtitle'),
  chartMetricChips: document.querySelector('#chart-metric-chips'),
  chartDropMessage: document.querySelector('#chart-drop-message'),
  chart: document.querySelector('#chart'),
  normalizeChart: document.querySelector('#normalize-chart'),
  downloadSvg: document.querySelector('#download-svg'),
  downloadCsv: document.querySelector('#download-csv')
};

const state = {
  schema: null,
  mapApi: null,
  selectedYear: null,
  yearBundle: null,
  derivedYearData: {},
  currentMapMetricId: 'population',
  customMapValues: null,
  customMapLabel: null,
  selectedMunicipalityCode: null,
  selectedMunicipalityName: null,
  chartMetricIds: ['population'],
  chartSeriesCache: new Map(),
  normalized: false,
  requestVersion: 0
};

function showLoading(message) {
  elements.loadingMessage.textContent = message;
  elements.loadingOverlay.hidden = false;
}

function hideLoading() {
  elements.loadingOverlay.hidden = true;
}

let toastTimer;

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add('visible');

  toastTimer = setTimeout(() => {
    elements.toast.classList.remove('visible');
  }, 3500);
}

function buildMetricPalette() {
  elements.metricPalette.replaceChildren();

  Object.values(METRICS).forEach(metric => {
    const card = document.createElement('article');
    card.className = 'metric-card';
    card.draggable = true;
    card.tabIndex = 0;
    card.dataset.metricId = metric.id;
    card.style.setProperty('--metric-color', metric.color);

    card.innerHTML = `
      <div>
        <h4>${metric.label}</h4>
        <p>${metric.description}</p>
      </div>
      <div class="metric-actions">
        <button type="button" data-action="map">Map</button>
        <button type="button" data-action="chart">Chart</button>
      </div>
    `;

    card.addEventListener('dragstart', event => {
      event.dataTransfer.setData('text/plain', metric.id);
      event.dataTransfer.effectAllowed = 'copy';
      card.classList.add('dragging');
    });

    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
    });

    card.addEventListener('click', event => {
      const button = event.target.closest('button');

      if (!button) {
        return;
      }

      if (button.dataset.action === 'map') {
        setMapMetric(metric.id);
      } else {
        addChartMetric(metric.id);
      }
    });

    elements.metricPalette.appendChild(card);
  });
}

function configureDropZone(element, onDrop) {
  element.addEventListener('dragover', event => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    element.classList.add('drag-over');
  });

  element.addEventListener('dragleave', event => {
    if (!element.contains(event.relatedTarget)) {
      element.classList.remove('drag-over');
    }
  });

  element.addEventListener('drop', event => {
    event.preventDefault();
    element.classList.remove('drag-over');

    const metricId = event.dataTransfer.getData('text/plain');

    if (METRICS[metricId]) {
      onDrop(metricId);
    }
  });
}

function fillSelect(select, items) {
  select.replaceChildren();

  items.forEach(item => {
    const option = document.createElement('option');
    option.value = item.value;
    option.textContent = item.label;
    select.appendChild(option);
  });
}

function buildControls() {
  const years = [...state.schema.years].sort(
    (a, b) => Number(b) - Number(a)
  );

  fillSelect(
    elements.yearSelect,
    years.map(year => ({ value: year, label: year }))
  );

  state.selectedYear = years[0];
  elements.yearSelect.value = state.selectedYear;

  const rawOptions = RAW_METRIC_IDS.map(metricId => ({
    value: metricId,
    label: METRICS[metricId].label
  }));

  fillSelect(elements.formulaA, rawOptions);
  fillSelect(elements.formulaB, rawOptions);
  elements.formulaA.value = 'births';
  elements.formulaB.value = 'deaths';

  const municipalities = state.mapApi
    .municipalityList()
    .sort((a, b) => a.name.localeCompare(b.name, 'fi'));

  elements.municipalityList.replaceChildren();

  municipalities.forEach(item => {
    const option = document.createElement('option');
    option.value = item.name;
    option.dataset.code = item.code;
    elements.municipalityList.appendChild(option);
  });
}

function computeDerivedYearData(bundle) {
  const result = {
    naturalChange: new Map(),
    vitalityIndex: new Map(),
    migrationRate: new Map()
  };

  const codes = new Set();

  Object.values(bundle).forEach(metricMap => {
    metricMap.forEach((value, code) => codes.add(code));
  });

  codes.forEach(code => {
    const rawValues = {
      population: bundle.population.get(code),
      births: bundle.births.get(code),
      deaths: bundle.deaths.get(code),
      netMigration: bundle.netMigration.get(code)
    };

    result.naturalChange.set(
      code,
      deriveMetric('naturalChange', rawValues)
    );

    result.vitalityIndex.set(
      code,
      deriveMetric('vitalityIndex', rawValues)
    );

    result.migrationRate.set(
      code,
      deriveMetric('migrationRate', rawValues)
    );
  });

  return result;
}

function mapValuesForMetric(metricId) {
  if (metricId === 'custom') {
    return state.customMapValues || new Map();
  }

  if (state.yearBundle[metricId]) {
    return state.yearBundle[metricId];
  }

  return state.derivedYearData[metricId] || new Map();
}

function setMapMetric(metricId) {
  if (!state.yearBundle) {
    return;
  }

  state.currentMapMetricId = metricId;
  state.customMapValues = null;
  state.customMapLabel = null;

  const metric = METRICS[metricId];
  const values = mapValuesForMetric(metricId);

  state.mapApi.setData({
    metricId,
    data: values
  });

  elements.mapTitle.textContent = metric.label;
  updateSummary();

  showToast(`${metric.label} is now shown on the map.`);
}

function applyCustomFormula() {
  const metricA = elements.formulaA.value;
  const metricB = elements.formulaB.value;
  const operation = elements.formulaOperation.value;

  const valuesA = state.yearBundle[metricA];
  const valuesB = state.yearBundle[metricB];
  const customValues = new Map();

  const operationLabels = {
    subtract: '-',
    add: '+',
    ratio: '/',
    per1000: '/ x 1,000'
  };

  valuesA.forEach((valueA, code) => {
    const valueB = valuesB.get(code);
    let result = null;

    if (operation === 'subtract') {
      result =
        isFiniteNumber(valueA) && isFiniteNumber(valueB)
          ? Number(valueA) - Number(valueB)
          : null;
    } else if (operation === 'add') {
      result =
        isFiniteNumber(valueA) && isFiniteNumber(valueB)
          ? Number(valueA) + Number(valueB)
          : null;
    } else if (operation === 'ratio') {
      result = safeDivide(valueA, valueB, 1);
    } else {
      result = safeDivide(valueA, valueB, 1000);
    }

    customValues.set(code, result);
  });

  const label = `${METRICS[metricA].shortLabel} ${
    operationLabels[operation]
  } ${METRICS[metricB].shortLabel}`;

  const metricOverride = {
    ...METRICS.netMigration,
    id: 'custom',
    label,
    decimals:
      operation === 'subtract' || operation === 'add' ? 0 : 2
  };

  state.currentMapMetricId = 'custom';
  state.customMapValues = customValues;
  state.customMapLabel = label;

  state.mapApi.setData({
    metricId: 'custom',
    data: customValues,
    label,
    metricOverride
  });

  elements.mapTitle.textContent = label;
  updateSummary();

  showToast('The custom formula is now shown on the map.');
}

async function loadYearData() {
  const version = ++state.requestVersion;

  showLoading(
    `Loading four Statistics Finland datasets for ${state.selectedYear}...`
  );

  try {
    const bundle = await fetchYearBundle(state.selectedYear);

    if (version !== state.requestVersion) {
      return;
    }

    state.yearBundle = bundle;
    state.derivedYearData = computeDerivedYearData(bundle);
    state.customMapValues = null;
    state.customMapLabel = null;

    elements.mapYearBadge.textContent = state.selectedYear;
    setMapMetric(state.currentMapMetricId === 'custom'
      ? 'population'
      : state.currentMapMetricId
    );

    updateSummary();
  } catch (error) {
    console.error(error);
    showToast(
      'Statistics Finland data could not be loaded. Check the connection and try again.'
    );
  } finally {
    if (version === state.requestVersion) {
      hideLoading();
    }
  }
}

function rawValuesForMunicipality(code) {
  if (!state.yearBundle || !code) {
    return {};
  }

  return {
    population: state.yearBundle.population.get(code),
    births: state.yearBundle.births.get(code),
    deaths: state.yearBundle.deaths.get(code),
    netMigration: state.yearBundle.netMigration.get(code)
  };
}

function updateSummary() {
  elements.summaryCards.replaceChildren();

  if (!state.selectedMunicipalityCode || !state.yearBundle) {
    elements.detailsHelp.hidden = false;
    return;
  }

  elements.detailsHelp.hidden = true;

  const code = state.selectedMunicipalityCode;
  const rawValues = rawValuesForMunicipality(code);

  const summaryMetricIds = [
    'population',
    'births',
    'deaths',
    'netMigration',
    'naturalChange',
    'migrationRate'
  ];

  summaryMetricIds.forEach(metricId => {
    const metric = METRICS[metricId];
    const value = metric.raw
      ? rawValues[metricId]
      : deriveMetric(metricId, rawValues);

    const card = document.createElement('div');
    card.className = 'summary-card';
    card.style.setProperty('--metric-color', metric.color);
    card.innerHTML = `
      <span>${metric.label} (${state.selectedYear})</span>
      <strong>${formatValue(value, metricId)}</strong>
    `;

    elements.summaryCards.appendChild(card);
  });

  if (state.currentMapMetricId === 'custom') {
    const card = document.createElement('div');
    card.className = 'summary-card';
    card.style.setProperty('--metric-color', '#334e9a');

    card.innerHTML = `
      <span>${state.customMapLabel}</span>
      <strong>${formatValue(
        state.customMapValues.get(code),
        null
      )}</strong>
    `;

    elements.summaryCards.appendChild(card);
  }
}

function renderChartMetricChips() {
  elements.chartMetricChips.replaceChildren();

  state.chartMetricIds.forEach(metricId => {
    const metric = METRICS[metricId];
    const chip = document.createElement('span');

    chip.className = 'metric-chip';
    chip.style.borderColor = metricColor(metricId);
    chip.innerHTML = `
      ${metric.shortLabel}
      <button
        type="button"
        aria-label="Remove ${metric.label} from chart"
        data-metric-id="${metricId}"
      >
        &times;
      </button>
    `;

    elements.chartMetricChips.appendChild(chip);
  });

  elements.chartDropMessage.hidden =
    state.chartMetricIds.length >= CONFIG.maxChartMetrics;
}

async function seriesForMetric(metricId, municipalityCode) {
  const cacheKey = `${municipalityCode}|${metricId}`;

  if (state.chartSeriesCache.has(cacheKey)) {
    return state.chartSeriesCache.get(cacheKey);
  }

  const metric = METRICS[metricId];
  let series;

  if (metric.raw) {
    series = await fetchMetricSeries(
      metricId,
      municipalityCode
    );
  } else {
    const dependencies = await Promise.all(
      metric.dependencies.map(dependency =>
        seriesForMetric(dependency, municipalityCode)
      )
    );

    const years = dependencies[0].years;

    const values = years.map((year, index) => {
      const rawValues = {};

      metric.dependencies.forEach((dependency, dependencyIndex) => {
        rawValues[dependency] =
          dependencies[dependencyIndex].values[index];
      });

      return deriveMetric(metricId, rawValues);
    });

    series = { years, values };
  }

  state.chartSeriesCache.set(cacheKey, series);
  return series;
}

async function renderSelectedChart() {
  renderChartMetricChips();

  if (!state.selectedMunicipalityCode) {
    elements.chart.replaceChildren();
    elements.downloadSvg.disabled = true;
    elements.downloadCsv.disabled = true;
    return;
  }

  showLoading(
    `Loading historical data for ${state.selectedMunicipalityName}...`
  );

  try {
    const series = await Promise.all(
      state.chartMetricIds.map(async metricId => {
        const data = await seriesForMetric(
          metricId,
          state.selectedMunicipalityCode
        );

        return {
          metricId,
          values: data.values,
          years: data.years
        };
      })
    );

    const years = series[0]?.years || state.schema.years;

    renderTrendChart({
      container: elements.chart,
      title: state.normalized
        ? `${state.selectedMunicipalityName} - index comparison`
        : `${state.selectedMunicipalityName} - historical data`,
      years,
      series,
      normalized: state.normalized
    });

    elements.chartTitle.textContent =
      `${state.selectedMunicipalityName} trends`;

    elements.chartSubtitle.textContent =
      `${years[0]}-${years[years.length - 1]} | ${
        state.normalized
          ? 'Normalized index (first available value = 100)'
          : 'Original Statistics Finland values'
      }`;

    elements.downloadSvg.disabled = false;
    elements.downloadCsv.disabled = false;
  } catch (error) {
    console.error(error);
    showToast('The municipality chart could not be loaded.');
  } finally {
    hideLoading();
  }
}

async function addChartMetric(metricId) {
  if (state.chartMetricIds.includes(metricId)) {
    showToast('That metric is already in the chart.');
    return;
  }

  if (state.chartMetricIds.length >= CONFIG.maxChartMetrics) {
    showToast(
      `The chart can contain up to ${CONFIG.maxChartMetrics} metrics.`
    );
    return;
  }

  state.chartMetricIds.push(metricId);
  await renderSelectedChart();
}

async function removeChartMetric(metricId) {
  if (state.chartMetricIds.length === 1) {
    showToast('Keep at least one metric in the chart.');
    return;
  }

  state.chartMetricIds = state.chartMetricIds.filter(
    id => id !== metricId
  );

  await renderSelectedChart();
}

async function selectMunicipality(code, name, focus = false) {
  state.selectedMunicipalityCode = code;
  state.selectedMunicipalityName = name;

  elements.detailsTitle.textContent = name;
  elements.selectedCode.textContent = code;
  elements.municipalityInput.value = name;

  state.mapApi.selectMunicipality(code);

  if (focus) {
    state.mapApi.focusMunicipality(code);
  }

  updateSummary();
  await renderSelectedChart();

  elements.chartPanel.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
}

function findMunicipality(searchText) {
  const normalized = searchText.trim().toLowerCase();
  const municipalities = state.mapApi.municipalityList();

  return (
    municipalities.find(
      item => item.name.toLowerCase() === normalized
    ) ||
    municipalities.find(
      item => item.name.toLowerCase().startsWith(normalized)
    )
  );
}

function bindEvents() {
  elements.yearSelect.addEventListener('change', async () => {
    state.selectedYear = elements.yearSelect.value;
    await loadYearData();
  });

  elements.searchForm.addEventListener('submit', async event => {
    event.preventDefault();

    const municipality = findMunicipality(
      elements.municipalityInput.value
    );

    if (!municipality) {
      showToast('Municipality was not found.');
      return;
    }

    await selectMunicipality(
      municipality.code,
      municipality.name,
      true
    );
  });

  elements.resetMap.addEventListener('click', () => {
    state.mapApi.resetView();
  });

  elements.applyFormula.addEventListener('click', applyCustomFormula);

  elements.normalizeChart.addEventListener('change', async () => {
    state.normalized = elements.normalizeChart.checked;
    await renderSelectedChart();
  });

  elements.chartMetricChips.addEventListener('click', event => {
    const button = event.target.closest('button[data-metric-id]');

    if (button) {
      removeChartMetric(button.dataset.metricId);
    }
  });

  elements.downloadSvg.addEventListener('click', () => {
    try {
      downloadChartSvg(
        elements.chart,
        state.selectedMunicipalityName
      );
    } catch (error) {
      showToast(error.message);
    }
  });

  elements.downloadCsv.addEventListener('click', () => {
    try {
      downloadChartCsv(state.selectedMunicipalityName);
    } catch (error) {
      showToast(error.message);
    }
  });

  configureDropZone(elements.map, metricId => {
    setMapMetric(metricId);
  });

  configureDropZone(elements.chartPanel, metricId => {
    addChartMetric(metricId);
  });
}

async function initialize() {
  showLoading('Preparing the map and Statistics Finland metadata...');

  try {
    const [schema, geoJson] = await Promise.all([
      loadSchema(),
      loadGeoJson()
    ]);

    state.schema = schema;

    state.mapApi = await createMunicipalityMap({
      geoJson,
      legendElement: elements.mapLegend,
      onMunicipalityClick: ({ code, name }) => {
        selectMunicipality(code, name, false);
      }
    });

    buildMetricPalette();
    buildControls();
    bindEvents();

    await loadYearData();
  } catch (error) {
    console.error(error);
    showToast(
      'The application could not start. Use Live Server and check the internet connection.'
    );
  } finally {
    hideLoading();
  }
}

initialize();
