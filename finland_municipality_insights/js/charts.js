import {
  METRICS,
  metricColor,
  formatValue
} from './config.js';

let currentChart = null;
let currentExport = null;

function normalizeValues(values) {
  const firstValid = values.find(
    value => Number.isFinite(Number(value)) && Number(value) !== 0
  );

  if (!Number.isFinite(Number(firstValid))) {
    return values.map(() => null);
  }

  return values.map(value => {
    const number = Number(value);

    return Number.isFinite(number)
      ? (number / Number(firstValid)) * 100
      : null;
  });
}

export function renderTrendChart({
  container,
  title,
  years,
  series,
  normalized
}) {
  container.replaceChildren();

  if (!window.frappe || !window.frappe.Chart) {
    throw new Error('Frappe Charts could not be loaded.');
  }

  const datasets = series.map(item => ({
    name: normalized
      ? `${METRICS[item.metricId].shortLabel} (index)`
      : METRICS[item.metricId].shortLabel,
    values: normalized
      ? normalizeValues(item.values)
      : item.values
  }));

  currentChart = new window.frappe.Chart(container, {
    title,
    data: {
      labels: years,
      datasets
    },
    type: 'line',
    height: 390,
    colors: series.map(item => metricColor(item.metricId)),
    axisOptions: {
      xIsSeries: true
    },
    lineOptions: {
      hideDots: years.length > 24 ? 1 : 0,
      regionFill: 0
    },
    tooltipOptions: {
      formatTooltipY: value =>
        normalized
          ? `${formatValue(value, null)} index points`
          : formatValue(value, null)
    }
  });

  currentExport = {
    years,
    series,
    normalized
  };

  return currentChart;
}

function safeFilename(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function downloadChartSvg(container, municipalityName) {
  const svg = container.querySelector('svg');

  if (!svg) {
    throw new Error('No chart SVG is available.');
  }

  const clone = svg.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

  const source = new XMLSerializer().serializeToString(clone);
  const blob = new Blob(
    [`<?xml version="1.0" encoding="UTF-8"?>
${source}`],
    { type: 'image/svg+xml;charset=utf-8' }
  );

  triggerDownload(
    blob,
    `${safeFilename(municipalityName)}-statistics.svg`
  );
}

export function downloadChartCsv(municipalityName) {
  if (!currentExport) {
    throw new Error('No chart data is available.');
  }

  const header = [
    'Year',
    ...currentExport.series.map(
      item => METRICS[item.metricId].label
    )
  ];

  const rows = currentExport.years.map((year, index) => [
    year,
    ...currentExport.series.map(item => {
      const value = item.values[index];
      return value === null || value === undefined ? '' : value;
    })
  ]);

  const csv = [header, ...rows]
    .map(row =>
      row.map(value => {
        const text = String(value).replaceAll('"', '""');
        return `"${text}"`;
      }).join(',')
    )
    .join('\n');

  triggerDownload(
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    `${safeFilename(municipalityName)}-statistics.csv`
  );
}
