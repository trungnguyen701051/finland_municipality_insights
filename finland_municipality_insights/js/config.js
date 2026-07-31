export const CONFIG = {
  statfinApi:
    'https://statfin.stat.fi/PxWeb/api/v1/en/StatFin/synt/12dy.px',
  geoJsonUrl:
    'https://geo.stat.fi/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&typeName=tilastointialueet:kunta4500k&outputFormat=json&srsName=EPSG:4326',
  geoJsonFallback: 'data/geo.json',
  metadataFallback: 'data/statfin-metadata.json',
  mapCenter: [64.8, 26.0],
  mapZoom: 5,
  maxChartMetrics: 4
};

export const METRICS = {
  population: {
    id: 'population',
    label: 'Population',
    shortLabel: 'Population',
    description: 'Residents at the end of the year.',
    sourceLabel: 'Population',
    color: '#3457d5',
    palette: ['#edf2ff', '#cdd9ff', '#9fb5ff', '#6d8ef3', '#4568df', '#2947bc', '#182d87'],
    scaleMode: 'sequential',
    decimals: 0,
    unit: 'people',
    raw: true
  },
  births: {
    id: 'births',
    label: 'Live births',
    shortLabel: 'Births',
    description: 'Number of live births during the year.',
    sourceLabel: 'Live births',
    color: '#00a6a6',
    palette: ['#e7fbf9', '#c0f2ed', '#8be2db', '#4ecdc4', '#20afa9', '#0b8a87', '#066563'],
    scaleMode: 'sequential',
    decimals: 0,
    unit: 'births',
    raw: true
  },
  deaths: {
    id: 'deaths',
    label: 'Deaths',
    shortLabel: 'Deaths',
    description: 'Number of deaths during the year.',
    sourceLabel: 'Deaths',
    color: '#8a55c6',
    palette: ['#f5ecff', '#e4d0fb', '#caa5ef', '#ac79dc', '#8c55c4', '#6c379f', '#4e2576'],
    scaleMode: 'sequential',
    decimals: 0,
    unit: 'deaths',
    raw: true
  },
  netMigration: {
    id: 'netMigration',
    label: 'Total net migration',
    shortLabel: 'Net migration',
    description: 'Total migration balance during the year.',
    sourceLabel: 'Total net migration',
    color: '#d66b2c',
    palette: ['#b52b35', '#dd665c', '#f4a090', '#f5eee9', '#b8dfb7', '#6ebf75', '#2c8c48'],
    scaleMode: 'divergingZero',
    decimals: 0,
    unit: 'people',
    raw: true
  },
  naturalChange: {
    id: 'naturalChange',
    label: 'Natural change',
    shortLabel: 'Natural change',
    description: 'Live births minus deaths.',
    color: '#e35d8f',
    palette: ['#b52b35', '#dd665c', '#f4a090', '#f5eee9', '#b8dfb7', '#6ebf75', '#2c8c48'],
    scaleMode: 'divergingZero',
    decimals: 0,
    unit: 'people',
    dependencies: ['births', 'deaths']
  },
  vitalityIndex: {
    id: 'vitalityIndex',
    label: 'Vitality index',
    shortLabel: 'Vitality index',
    description: 'Live births divided by deaths, multiplied by 100.',
    color: '#f0a202',
    palette: ['#9c2d32', '#d46a5b', '#efaa85', '#f5eee9', '#d7e98a', '#9bcf5b', '#4e9d45'],
    scaleMode: 'diverging100',
    decimals: 1,
    unit: 'index',
    dependencies: ['births', 'deaths']
  },
  migrationRate: {
    id: 'migrationRate',
    label: 'Migration rate per 1,000',
    shortLabel: 'Migration / 1,000',
    description: 'Total net migration divided by population, multiplied by 1,000.',
    color: '#2b8cbe',
    palette: ['#b52b35', '#dd665c', '#f4a090', '#f5eee9', '#b8dfb7', '#6ebf75', '#2c8c48'],
    scaleMode: 'divergingZero',
    decimals: 2,
    unit: 'per 1,000',
    dependencies: ['netMigration', 'population']
  }
};

export const RAW_METRIC_IDS = Object.values(METRICS)
  .filter(metric => metric.raw)
  .map(metric => metric.id);

export function isFiniteNumber(value) {
  return Number.isFinite(Number(value));
}

export function formatValue(value, metricId, fallback = 'No data') {
  if (!isFiniteNumber(value)) {
    return fallback;
  }

  const metric = METRICS[metricId];
  const decimals = metric ? metric.decimals : 2;

  return new Intl.NumberFormat('en-FI', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(Number(value));
}

export function safeDivide(numerator, denominator, multiplier = 1) {
  const top = Number(numerator);
  const bottom = Number(denominator);

  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom === 0) {
    return null;
  }

  return (top / bottom) * multiplier;
}

export function deriveMetric(metricId, rawValues) {
  if (metricId === 'naturalChange') {
    const births = Number(rawValues.births);
    const deaths = Number(rawValues.deaths);

    return Number.isFinite(births) && Number.isFinite(deaths)
      ? births - deaths
      : null;
  }

  if (metricId === 'vitalityIndex') {
    return safeDivide(rawValues.births, rawValues.deaths, 100);
  }

  if (metricId === 'migrationRate') {
    return safeDivide(
      rawValues.netMigration,
      rawValues.population,
      1000
    );
  }

  return rawValues[metricId] ?? null;
}

export function metricColor(metricId) {
  return METRICS[metricId]?.color || '#3457d5';
}
