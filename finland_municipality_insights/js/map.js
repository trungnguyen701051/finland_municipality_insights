import {
  CONFIG,
  METRICS,
  formatValue,
  isFiniteNumber
} from './config.js';

function quantile(sortedValues, probability) {
  if (sortedValues.length === 0) {
    return 0;
  }

  const index = (sortedValues.length - 1) * probability;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);

  if (lower === upper) {
    return sortedValues[lower];
  }

  const weight = index - lower;

  return (
    sortedValues[lower] * (1 - weight) +
    sortedValues[upper] * weight
  );
}

function buildScale(metric, valuesMap) {
  const values = [...valuesMap.values()]
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  if (values.length === 0) {
    return {
      color: () => '#e8edf5',
      min: null,
      max: null,
      colors: ['#e8edf5'],
      labels: ['No data']
    };
  }

  const min = values[0];
  const max = values[values.length - 1];
  const palette = metric.palette;

  if (metric.scaleMode === 'divergingZero') {
    const maxAbs = Math.max(Math.abs(min), Math.abs(max), 1);
    const boundaries = [-0.66, -0.33, -0.05, 0.05, 0.33, 0.66]
      .map(value => value * maxAbs);

    return {
      min,
      max,
      colors: palette,
      labels: [
        formatValue(-maxAbs, metric.id),
        '0',
        formatValue(maxAbs, metric.id)
      ],
      color(value) {
        const number = Number(value);

        if (!Number.isFinite(number)) {
          return '#e8edf5';
        }

        if (number <= boundaries[0]) return palette[0];
        if (number <= boundaries[1]) return palette[1];
        if (number <= boundaries[2]) return palette[2];
        if (number < boundaries[3]) return palette[3];
        if (number < boundaries[4]) return palette[4];
        if (number < boundaries[5]) return palette[5];
        return palette[6];
      }
    };
  }

  if (metric.scaleMode === 'diverging100') {
    const distance = Math.max(
      Math.abs(min - 100),
      Math.abs(max - 100),
      10
    );

    const boundaries = [
      100 - distance * 0.66,
      100 - distance * 0.33,
      97,
      103,
      100 + distance * 0.33,
      100 + distance * 0.66
    ];

    return {
      min,
      max,
      colors: palette,
      labels: [
        formatValue(100 - distance, metric.id),
        '100',
        formatValue(100 + distance, metric.id)
      ],
      color(value) {
        const number = Number(value);

        if (!Number.isFinite(number)) {
          return '#e8edf5';
        }

        if (number <= boundaries[0]) return palette[0];
        if (number <= boundaries[1]) return palette[1];
        if (number <= boundaries[2]) return palette[2];
        if (number < boundaries[3]) return palette[3];
        if (number < boundaries[4]) return palette[4];
        if (number < boundaries[5]) return palette[5];
        return palette[6];
      }
    };
  }

  const boundaries = [
    quantile(values, 0.14),
    quantile(values, 0.28),
    quantile(values, 0.42),
    quantile(values, 0.57),
    quantile(values, 0.71),
    quantile(values, 0.85)
  ];

  return {
    min,
    max,
    colors: palette,
    labels: [
      formatValue(min, metric.id),
      formatValue(quantile(values, 0.5), metric.id),
      formatValue(max, metric.id)
    ],
    color(value) {
      const number = Number(value);

      if (!Number.isFinite(number)) {
        return '#e8edf5';
      }

      if (number <= boundaries[0]) return palette[0];
      if (number <= boundaries[1]) return palette[1];
      if (number <= boundaries[2]) return palette[2];
      if (number <= boundaries[3]) return palette[3];
      if (number <= boundaries[4]) return palette[4];
      if (number <= boundaries[5]) return palette[5];
      return palette[6];
    }
  };
}

export async function createMunicipalityMap({
  geoJson,
  legendElement,
  onMunicipalityClick
}) {
  const map = L.map('map', {
    minZoom: 3,
    zoomControl: true
  }).setView(CONFIG.mapCenter, CONFIG.mapZoom);

  L.tileLayer(
    'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    {
      maxZoom: 18,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }
  ).addTo(map);

  const layersByCode = new Map();
  let valuesMap = new Map();
  let metric = METRICS.population;
  let scale = buildScale(metric, valuesMap);
  let selectedCode = null;
  let customMetricLabel = null;

  function apiCode(feature) {
    return `KU${feature.properties.kunta}`;
  }

  function displayName(feature) {
    return (
      feature.properties.nimi ||
      feature.properties.name ||
      feature.properties.namn ||
      apiCode(feature)
    );
  }

  function styleFeature(feature) {
    const code = apiCode(feature);
    const selected = code === selectedCode;
    const value = valuesMap.get(code);

    return {
      color: selected ? '#101c3d' : '#ffffff',
      weight: selected ? 4 : 1.15,
      fillColor: scale.color(value),
      fillOpacity: 0.82,
      opacity: 0.95
    };
  }

  function popupHtml(feature) {
    const code = apiCode(feature);
    const name = displayName(feature);
    const value = valuesMap.get(code);
    const label = customMetricLabel || metric.label;

    return `
      <strong>${name}</strong><br>
      ${label}: ${isFiniteNumber(value)
        ? formatValue(value, metric.id)
        : 'No data'}<br>
      <small>Click to open the historical chart.</small>
    `;
  }

  const geoLayer = L.geoJSON(geoJson, {
    style: styleFeature,
    onEachFeature(feature, layer) {
      const code = apiCode(feature);
      const name = displayName(feature);

      layersByCode.set(code, layer);
      layer.bindTooltip(name, {
        sticky: true,
        direction: 'top'
      });

      layer.on({
        mouseover() {
          if (code !== selectedCode) {
            layer.setStyle({
              weight: 3,
              color: '#22345f'
            });
          }
        },
        mouseout() {
          geoLayer.resetStyle(layer);

          if (selectedCode) {
            const selectedLayer = layersByCode.get(selectedCode);

            if (selectedLayer) {
              selectedLayer.setStyle(styleFeature(selectedLayer.feature));
            }
          }
        },
        click() {
          layer.bindPopup(popupHtml(feature)).openPopup();
          onMunicipalityClick({
            code,
            name,
            layer
          });
        }
      });
    }
  }).addTo(map);

  map.fitBounds(geoLayer.getBounds(), {
    padding: [8, 8]
  });

  function renderLegend() {
    const label = customMetricLabel || metric.label;

    legendElement.innerHTML = `
      <strong>${label}</strong>
      <div class="legend-scale">
        ${scale.colors
          .map(color => `<span style="background:${color}"></span>`)
          .join('')}
      </div>
      <div class="legend-labels">
        ${scale.labels.map(value => `<span>${value}</span>`).join('')}
      </div>
    `;
  }

  function setData({
    metricId,
    data,
    label = null,
    metricOverride = null
  }) {
    metric = metricOverride || METRICS[metricId] || METRICS.population;
    valuesMap = data;
    customMetricLabel = label;
    scale = buildScale(metric, valuesMap);

    geoLayer.eachLayer(layer => {
      layer.setStyle(styleFeature(layer.feature));
      layer.bindPopup(popupHtml(layer.feature));
    });

    renderLegend();
  }

  function selectMunicipality(code) {
    if (selectedCode && layersByCode.has(selectedCode)) {
      const oldLayer = layersByCode.get(selectedCode);
      oldLayer.setStyle(styleFeature(oldLayer.feature));
    }

    selectedCode = code;

    const layer = layersByCode.get(code);

    if (layer) {
      layer.setStyle(styleFeature(layer.feature));
      layer.bringToFront();
    }
  }

  function focusMunicipality(code) {
    const layer = layersByCode.get(code);

    if (!layer) {
      return false;
    }

    map.fitBounds(layer.getBounds(), {
      maxZoom: 9,
      padding: [30, 30]
    });

    return true;
  }

  function resetView() {
    map.fitBounds(geoLayer.getBounds(), {
      padding: [8, 8]
    });
  }

  function municipalityList() {
    return [...layersByCode.entries()].map(([code, layer]) => ({
      code,
      name: displayName(layer.feature)
    }));
  }

  renderLegend();

  return {
    map,
    setData,
    selectMunicipality,
    focusMunicipality,
    resetView,
    municipalityList,
    layerForCode: code => layersByCode.get(code)
  };
}
