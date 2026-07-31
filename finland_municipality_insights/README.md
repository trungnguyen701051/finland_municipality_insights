# Finland Municipality Insights

A responsive open-data statistics portal built with plain HTML, CSS and
JavaScript. The application uses Leaflet for the municipality map, Frappe
Charts for historical line charts, Statistics Finland PxWeb for statistics,
and Statistics Finland WFS for municipality boundaries.

## Run the application

1. Open the project folder in VS Code.
2. Install the **Live Server** extension if it is not installed.
3. Right-click `index.html`.
4. Select **Open with Live Server**.

Do not open the page by double-clicking `index.html`, because browser security
rules may block local `fetch()` requests.

## Main features

- Responsive municipality map for desktop and mobile.
- Search for a Finnish municipality.
- Change the year shown on the map.
- Drag data cards to the map or historical chart.
- Four separate Statistics Finland POST requests:
  population, live births, deaths and total net migration.
- Derived indicators:
  natural change, vitality index and migration rate per 1,000 residents.
- User-defined formula builder.
- Click a municipality to open historical charts.
- Add and remove chart metrics.
- Normalize different chart series to index 100.
- Export the current chart as SVG.
- Export selected chart data as CSV.
- Remote GeoJSON and metadata have bundled local fallbacks.

## Directory structure

```text
finland_municipality_insights/
├── index.html
├── README.md
├── css/
│   └── style.css
├── js/
│   ├── app.js
│   ├── api.js
│   ├── charts.js
│   ├── config.js
│   └── map.js
├── data/
│   ├── geo.json
│   └── statfin-metadata.json
├── vendor/
│   └── frappe-charts.min.umd.js
└── docs/
    └── Finland_Municipality_Insights_Final_Report
```

## Data sources

- Statistics Finland PxWeb table `12dy`:
  vital statistics and population by area.
- Statistics Finland WFS:
  municipality boundary layer `kunta4500k`.
- OpenStreetMap:
  background map tiles.

