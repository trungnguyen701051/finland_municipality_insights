import {
  CONFIG,
  METRICS,
  RAW_METRIC_IDS
} from './config.js';

let schemaPromise;
const requestCache = new Map();

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);

  if (!response.ok) {
    throw new Error(
      `Request failed: ${response.status} ${response.statusText}`
    );
  }

  return response.json();
}

function buildSchema(metadata) {
  const variables = metadata.variables || [];

  const yearVariable = variables.find(variable => variable.time);
  const areaVariable = variables.find(
    variable => Array.isArray(variable.values) &&
      variable.values.includes('SSS')
  );

  const informationVariable = variables.find(
    variable => variable !== yearVariable &&
      variable !== areaVariable &&
      Array.isArray(variable.valueTexts) &&
      variable.valueTexts.includes('Population')
  );

  if (!yearVariable || !areaVariable || !informationVariable) {
    throw new Error(
      'The Statistics Finland metadata structure was not recognized.'
    );
  }

  const informationCodes = {};

  for (const metricId of RAW_METRIC_IDS) {
    const sourceLabel = METRICS[metricId].sourceLabel;
    const index = informationVariable.valueTexts.findIndex(
      label => label.toLowerCase() === sourceLabel.toLowerCase()
    );

    if (index === -1) {
      throw new Error(
        `The data item "${sourceLabel}" was not found in the API metadata.`
      );
    }

    informationCodes[metricId] = informationVariable.values[index];
  }

  const areaNamesByCode = new Map();
  const areaCodesByName = new Map();

  areaVariable.values.forEach((code, index) => {
    const name = areaVariable.valueTexts[index];

    areaNamesByCode.set(code, name);
    areaCodesByName.set(name.toLowerCase(), code);
  });

  return {
    rawMetadata: metadata,
    yearCode: yearVariable.code,
    years: yearVariable.values,
    areaCode: areaVariable.code,
    areaCodes: areaVariable.values,
    areaNames: areaVariable.valueTexts,
    areaNamesByCode,
    areaCodesByName,
    informationCode: informationVariable.code,
    informationCodes
  };
}

export function loadSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      try {
        const remoteMetadata = await fetchJson(CONFIG.statfinApi);
        return buildSchema(remoteMetadata);
      } catch (remoteError) {
        console.warn(
          'Remote metadata could not be loaded. Using the bundled fallback.',
          remoteError
        );

        const fallbackMetadata = await fetchJson(
          CONFIG.metadataFallback
        );

        return buildSchema(fallbackMetadata);
      }
    })();
  }

  return schemaPromise;
}

function createQuery(schema, years, areaCodes, informationCode) {
  return {
    query: [
      {
        code: schema.yearCode,
        selection: {
          filter: 'item',
          values: years
        }
      },
      {
        code: schema.areaCode,
        selection: {
          filter: 'item',
          values: areaCodes
        }
      },
      {
        code: schema.informationCode,
        selection: {
          filter: 'item',
          values: [informationCode]
        }
      }
    ],
    response: {
      format: 'json-stat2'
    }
  };
}

async function postQuery(cacheKey, query) {
  if (requestCache.has(cacheKey)) {
    return requestCache.get(cacheKey);
  }

  const request = fetchJson(CONFIG.statfinApi, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(query)
  });

  requestCache.set(cacheKey, request);

  try {
    return await request;
  } catch (error) {
    requestCache.delete(cacheKey);
    throw error;
  }
}

export async function fetchMetricForAreas(
  metricId,
  year,
  areaCodes
) {
  const schema = await loadSchema();
  const informationCode = schema.informationCodes[metricId];

  const query = createQuery(
    schema,
    [year],
    areaCodes,
    informationCode
  );

  const data = await postQuery(
    `areas|${metricId}|${year}`,
    query
  );

  const result = new Map();

  areaCodes.forEach((areaCode, index) => {
    const value = data.value[index];
    result.set(
      areaCode,
      value === null || value === undefined
        ? null
        : Number(value)
    );
  });

  return result;
}

export async function fetchYearBundle(year) {
  const schema = await loadSchema();
  const municipalityCodes = schema.areaCodes.filter(
    code => code !== 'SSS'
  );

  const entries = await Promise.all(
    RAW_METRIC_IDS.map(async metricId => {
      const values = await fetchMetricForAreas(
        metricId,
        year,
        municipalityCodes
      );

      return [metricId, values];
    })
  );

  return Object.fromEntries(entries);
}

export async function fetchMetricSeries(
  metricId,
  municipalityCode
) {
  const schema = await loadSchema();
  const informationCode = schema.informationCodes[metricId];

  const query = createQuery(
    schema,
    schema.years,
    [municipalityCode],
    informationCode
  );

  const data = await postQuery(
    `series|${metricId}|${municipalityCode}`,
    query
  );

  return {
    years: schema.years,
    values: schema.years.map((year, index) => {
      const value = data.value[index];

      return value === null || value === undefined
        ? null
        : Number(value);
    })
  };
}

export async function loadGeoJson() {
  try {
    return await fetchJson(CONFIG.geoJsonUrl);
  } catch (remoteError) {
    console.warn(
      'Remote GeoJSON could not be loaded. Using the bundled fallback.',
      remoteError
    );

    return fetchJson(CONFIG.geoJsonFallback);
  }
}
