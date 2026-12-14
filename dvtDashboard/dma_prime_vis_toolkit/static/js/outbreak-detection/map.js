const { GeoJsonLayer, IconLayer, TextLayer, MapboxOverlay } = deck;

export {
  styleSheet,
  selectedItems,
  map,
  deckOverlay,
  popup,
  redraw,
  drawTooltip,
  drawAggregation,
  drawLargeAggregation,
  showSimpleGeoTooltip,
  changeDataColumn,
  update,
};

var regionData, stateFeature;
let latestDataRequest = 0;

function requestOutbreakData(region, outcome, dataVersion) {
  return d3.json(
    `/data/outbreak-detection/${region}/${outcome}?data_version=${dataVersion}&${parseInt(
      Math.random() * 9999999999,
    )}`,
  );
}

// Start the initial data request while independent map assets are loading.
// Resolve failures into a result so an early rejection never goes unhandled.
const initialDataSelection = {
  region: mapRegionSelector.value || mapRegionSelector.getAttribute("value"),
  outcome: mapOutcomeVariableSelector.value || mapOutcomeVariableSelector.getAttribute("value"),
  dataVersion: metadata.data_version,
};
let initialDataRequest = initialDataSelection.region && initialDataSelection.outcome
  ? {
      ...initialDataSelection,
      promise: requestOutbreakData(
        initialDataSelection.region,
        initialDataSelection.outcome,
        initialDataSelection.dataVersion,
      ).then((data) => ({ ok: true, data }), (error) => ({ ok: false, error })),
    }
  : null;

// These independent assets can load together before the first map render.
const [countyLevelData, facilityData, iconMapping] = await Promise.all([
  d3.json(
    `/data/outbreak-detection/county/encounters?data_version=${metadata.data_version}&_=${Math.random()}`,
  ),
  d3.csv("/data/health-care-facility"),
  d3.json("/static/assets/Icons/icon-pack.json"),
]);

var icons = {
  data: facilityData,
  iconAtlas: "/static/assets/Icons/icon-pack.png",
  iconMapping,
};

var selectedItems = {
  region: undefined,
  hoverRegion: undefined,
  icons: [],
  diseases: [
    "adenovirus",
    "bordetella parapertussis",
    "covid-19",
    "chlamydial pneumonia",
    "dengue-fever",
    "hcv",
    "hiv",
    "human-metapneumovirus",
    "human-rhinovirus",
    "influenza",
    "lyme-disease",
    "measles",
    "mpox",
    "mycoplasma-pneumoniae",
    "norovirus",
    "parainfluenza",
    "pertussis",
    "rsv",
    "rotavirus",
    "spotted-fever-rickettsioses",
    "tuberculosis",
    "west-nile-virus",
  ],
  dataVersion: 0,
};

const MAP_CENTER = [-81, 33.65];
const MAP_ZOOM = 7;
const MAP_MIN_ZOOM = 2;
const MAP_MAX_ZOOM = 11;
const MAP_BOUNDS = [
  [-90.0, 26.0],
  [-72.0, 40.0],
];
const BAR_CHART_FILL = "#8a929b";
const BAR_CHART_LABEL = "#5f6b76";

var choroplethColorMap = d3
  .scaleLinear()
  .domain([-100, -50, 0, 50, 100, 500])
  .range(d3.reverse(d3.schemeRdBu[8]).slice(1))
  .unknown(unknownColor)
  .nice();

// Placeholder: actual domain set later via createCountRateChoropleth()
// Placeholder—will be overwritten by createCountRateChoropleth():
let countRateColorMap = d3
  .scaleLinear()
  .domain([0, 1])
  .range(["white", "maroon"])
  .unknown(unknownColor)
  .nice();

function getLastAggregatedDataValue(feature, timeFrame) {
  const diseases = selectedItems.diseases;
  if (!diseases.length) return undefined;

  const series = Object.entries(feature.properties.data)
    .filter(([disease, data]) => diseases.includes(disease) && data[timeFrame].length > 0)
    .map(([_, data]) => data[timeFrame]);
  if (!series.length) return undefined;

  // Match getData's accumulation order and array-extension behavior without
  // constructing every historical point when only the last one is needed.
  const lastIndex = Math.max(...series.map((values) => values.length)) - 1;
  let value = lastIndex < series[0].length ? 0 : undefined;
  for (const values of series) {
    if (lastIndex < values.length) value += values[lastIndex];
  }
  return mapRateSwitch.value === "rate"
    ? (parseFloat(value) / feature.properties.population) * 1000.0
    : value;
}

function createCountRateChoropleth(data) {
  // 1) For every polygon (except "state"), grab its latest value (or 0):
  let arr;

  if (mapRegionSelector.value != "state") {
    arr = data.features.map((feature) => {
      if (feature.properties.identifier === "state") return 0;
      const value = getLastAggregatedDataValue(feature, mapTimeSwitch.value);
      return value === undefined ? 0 : value;
    });
  } else {
    arr = getData(data.features[0], mapTimeSwitch.value).data;
  }

  // 2) If "Rate" is selected, push a small nonzero so domain covers per-1000 scale:
  const minMaxVal =
    mapRateSwitch.value === "rate"
      ? 1000.0 / stateFeature.properties.population
      : 1;
  arr.push(minMaxVal);

  // 3) Rebuild countRateColorMap → [0 → max(arr)] with YlOrRd interpolator:
  const maxVal = d3.max(arr);
  countRateColorMap = d3
    .scaleLinear()
    .domain([0, maxVal])
    .range(["white", "maroon"])
    .unknown(unknownColor)
    .nice();
}

const map = new maplibregl.Map({
  container: mapDiv,
  style:
    "https://basemaps.cartocdn.com/gl/positron-nolabels-gl-style/style.json",
  center: MAP_CENTER,
  zoom: MAP_ZOOM,
  minZoom: MAP_MIN_ZOOM,
  maxZoom: MAP_MAX_ZOOM,
  maxBounds: MAP_BOUNDS,
  bearing: 0,
  pitch: 0,
  dragRotate: false,
  pitchWithRotate: false,
});

await map.once("load", (d) => {
  d3.selectAll(".map-option").attr("disabled", null);
});

var popup = new maplibregl.Popup({
  focusAfterOpen: false,
  closeOnClick: false,
});

const deckOverlay = new MapboxOverlay({
  interleaved: true,
});

map.addControl(deckOverlay);
map.addControl(new maplibregl.NavigationControl());

function lockMapNavigation() {
  map.setMinZoom(MAP_MIN_ZOOM);
  map.setMaxZoom(MAP_MAX_ZOOM);
  map.setMaxBounds(MAP_BOUNDS);
  map.setMaxPitch(0);
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation?.();
}

lockMapNavigation();

await Promise.allSettled([
  // wait for following to be defined/load in
  customElements.whenDefined("sl-select"),
  customElements.whenDefined("sl-option"),
  customElements.whenDefined("sl-button"),
  customElements.whenDefined("sl-checkbox"),
  customElements.whenDefined("sl-radio-group"),
]);

var styleSheet = new CSSStyleSheet();
styleSheet.insertRule(
  `
    .maplibregl-popup-content {
        /* tooltip's containing div */
        background-color: hsla(${getComputedStyle(document.head)
          .getPropertyValue("--sl-color-neutral-0")
          .replace("hsl(", "")
          .replace(")", "")}, 0.925);
    }`,
  0,
);

document.adoptedStyleSheets = [styleSheet];
changeDataColumn();

function redraw(recalculateScale = true) {
  // Hover changes only the outline, so the existing scale and legend remain valid.
  if (recalculateScale) {
    createCountRateChoropleth(regionData);
    drawLegend();
  }

  const strokeColor =
    mapRegionSelector.value == "zcta" ? [184, 184, 184] : [64, 64, 64];
  // 3) Then set the layers
  var layers = [
    new GeoJsonLayer({
      id: "disease_choropleth",
      depthTest: false,
      pickable: true,
      data: regionData,
      stroked: true,
      filled: true,
      pointType: "circle+text",
      pickable: true,
      getFillColor: (d) => getColor(d),
      lineWidthMinPixels: 0.75,
      getLineWidth: 20,
      getLineColor: strokeColor,
      updateTriggers: {
        getFillColor: [
          mapRateSwitch.value,
          mapOutcomeVariableSelector.value,
          mapTimeSwitch.value,
          selectedItems.diseases,
          selectedItems.dataVersion,
        ],
      },
      onHover: showSimpleGeoTooltip,
    }),
    new GeoJsonLayer({
      id: "region_highlight",
      depthTest: false,
      data: selectedItems.region,
      stroked: true,
      filled: false,
      pointType: "circle+text",
      pickable: false,
      lineWidthMinPixels: 0.5,
      getLineWidth: 1000,
      getLineColor: [128, 128, 128],
      getPointRadius: 4,
      getTextSize: 12,
      updateTriggers: {
        data: selectedItems.region
          ? selectedItems.region.properties.identifier
          : selectedItems.region,
      },
    }),
    new GeoJsonLayer({
      id: "region_hover_highlight",
      depthTest: false,
      data: selectedItems.hoverRegion,
      stroked: true,
      filled: false,
      pointType: "circle+text",
      pickable: false,
      lineWidthMinPixels: 1.25,
      getLineWidth: 1000,
      getLineColor: [32, 32, 32],
      getPointRadius: 4,
      getTextSize: 12,
      updateTriggers: {
        data: selectedItems.hoverRegion
          ? selectedItems.hoverRegion.properties.identifier
          : selectedItems.hoverRegion,
      },
    }),
    new GeoJsonLayer({
      id: "disease_choropleth",
      depthTest: false,
      pickable: false,
      data: countyLevelData,
      stroked: mapRegionSelector.value == "zcta",
      filled: false,
      pointType: "circle+text",
      pickable: false,
      // getFillColor: (d) => getColor(d),
      lineWidthMinPixels: 1,
      getLineWidth: 20,
      getLineColor: [64, 64, 64],
      // updateTriggers: {
      //   getFillColor: [
      //     mapRateSwitch.value,
      //     mapOutcomeVariableSelector.value,
      //     mapTimeSwitch.value,
      //     selectedItems.diseases,
      //     selectedItems.dataVersion,
      //   ],
      // },
    }),
  ];

  // console.log(mapRegionSelector.value);
  // if (mapRegionSelector.value == "zcta")
  //   layers.push(
  //     new GeoJsonLayer({
  //       id: "disease_choropleth",
  //       depthTest: false,
  //       pickable: false,
  //       data: countyLevelData,
  //       stroked: true,
  //       filled: false,
  //       pointType: "circle+text",
  //       pickable: false,
  //       // getFillColor: (d) => getColor(d),
  //       lineWidthMinPixels: 2,
  //       getLineWidth: 40,
  //       getLineColor: [120, 120, 120],
  //       // updateTriggers: {
  //       //   getFillColor: [
  //       //     mapRateSwitch.value,
  //       //     mapOutcomeVariableSelector.value,
  //       //     mapTimeSwitch.value,
  //       //     selectedItems.diseases,
  //       //     selectedItems.dataVersion,
  //       //   ],
  //       // },
  //     }),
  //   );

  if (selectedItems.icons.length) {
    layers.push(
      new IconLayer({
        id: "hospital-and-cdap",
        data: icons.data,
        iconAtlas: icons.iconAtlas,
        iconMapping: icons.iconMapping,
        getPosition: (d) => {
          return [+d.longitude, +d.latitude];
        },
        getIcon: (d) => {
          if (selectedItems.icons.includes(d.type)) return d.type;
        },
        getSize: 15,
        pickable: true,
        parameters: {
          depthTest: false,
        },
        updateTriggers: {
          getIcon: [
            hospitalIconsToggle.checked,
            mobileClinicIconsToggle.checked,
            communityPartnerIconsToggle.checked,
          ],
        },
      }),
    );
  }

  if (
    mapRegionSelector.value != "state" &&
    mapOptionsGeographicLabelsToggle.checked
  ) {
    layers.push(
      new TextLayer({
        id: "labels",
        data: regionData.features,
        getPosition: (d) => getCenter(d),
        getText: (d) => {
          return d.properties.identifier.toString() != "state"
            ? d.properties.identifier.toString()
            : "";
        },
        getAlignmentBaseline: "center",
        getTextAnchor: "middle",
        getColor: [0, 0, 0],
        background: true,
        getBackgroundColor: [255, 255, 255, 32],
        backgroundBorderRadius: 2,
        backgroundPadding: [4, 4],
        getSize:
          mapRegionSelector.value == "zcta"
            ? Math.min(Math.max(8, map.getZoom() * 1.5), 16)
            : 16,
        fontFamily: getComputedStyle(document.head)
          .getPropertyValue("--sl-font-sans")
          .replace(/\s/g, "")
          .split(","),
        collisionGroup: "labels",
        collisionTestProps: { sizeScale: 2.5 },
        updateTriggers: {
          getSize: [map.getZoom()],
        },
      }),
    );
  }
  deckOverlay.setProps({
    layers: layers,
  });
  d3.select("#map-loading-div").style("visibility", "hidden");
  d3.selectAll("#map-loading-div circle").classed("animate", false);
}

function getColor(feature) {
  // —— 1) Percent Difference Mode ——
  if (mapRateSwitch.value === "percent") {
    if (selectedItems.diseases.length === 0) {
      const u = d3.rgb(unknownColor);
      return [u.r, u.g, u.b];
    }

    // Each aggregate is needed for both the missing-data check and the color.
    const thisWeek = getLatestDatum(feature, mapTimeSwitch.value).data;
    const lastWeek = getLastWeekDatum(feature, mapTimeSwitch.value).data;
    if (isNaN(thisWeek) && isNaN(lastWeek)) {
      const u = d3.rgb(unknownColor);
      return [u.r, u.g, u.b];
    }

    let colorObj;

    // only compute % change if lastWeek is a valid non-zero number
    if (!isNaN(thisWeek) && !isNaN(lastWeek) && lastWeek !== 0) {
      const pct = ((thisWeek - lastWeek) / Math.abs(lastWeek)) * 100;
      colorObj = d3.rgb(choroplethColorMap(pct));
    }
    // no encounters (or tests) at all this week → white
    else if (thisWeek === 0) {
      colorObj = d3.rgb("white");
    }
    // new encounters when lastWeek = 0 but thisWeek > 0 → light pink
    else {
      colorObj = d3.rgb("#ff8000");
    }

    return [colorObj.r, colorObj.g, colorObj.b];
  }

  // —— 2) Count or Rate Mode ——
  // A) If no diseases are selected at all, paint every region grey:
  if (selectedItems.diseases.length === 0) {
    const u = d3.rgb(unknownColor);
    return [u.r, u.g, u.b];
  }

  // B) Grab the "latest" value (already population-adjusted if rate)
  const latest = getLatestDatum(feature, mapTimeSwitch.value).data;

  // C) If that "latest" is NaN → paint it grey (unknown)
  if (isNaN(latest)) {
    const u = d3.rgb(unknownColor);
    return [u.r, u.g, u.b];
  }

  // D) Otherwise (latest is a real number, possibly zero), map 0→white, >0→maroon:
  const colorObj = d3.rgb(countRateColorMap(latest));
  return [colorObj.r, colorObj.g, colorObj.b];
}

function drawLegend() {
  choroplethLegendSVG.innerHTML = "";
  const legend = d3
    .select(choroplethLegendSVG)
    .attr("overflow", "visible")
    .attr("transform", "translate(40, 0)")
    .attr("width", 350)
    .attr("height", 50);

  const legendLength = 350;
  const columnLabel = d3
    .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
    .html();

  if (mapRateSwitch.value === "percent") {
    // ======== PERCENT DIFFERENCE LEGEND ========
    const colors = d3.reverse(d3.schemeRdBu[8]).slice(1);
    const labels = [-100, -50, 0, 50, 100, 500];

    // 1) Title centered above the swatch bar
    legend
      .append("text")
      .attr("x", legendLength / 2)
      .attr("y", -em / 2)
      .attr("text-anchor", "middle")
      .style("font-size", "var(--sl-font-size-x-small)")
      .text(`Percent Change of ${columnLabel} from Last Period`);

    // 2) Draw the colored rectangles (8 bins)
    legend
      .append("g")
      .selectAll("rect")
      .data(colors)
      .enter()
      .append("rect")
      .attr("x", (d, i) => (legendLength * i) / colors.length)
      .attr("y", 0)
      .attr("width", legendLength / colors.length)
      .attr("height", 15)
      .attr("fill", (d) => d);

    // 3) Draw each percentage tick label below the corresponding bin boundary
    legend
      .append("g")
      .selectAll("text")
      .data(labels)
      .enter()
      .append("text")
      .attr("x", (d, i) => (legendLength * (i + 1)) / colors.length)
      .attr("y", 15 + em * 0.75)
      .attr("text-anchor", "middle")
      .style("font-size", "var(--sl-font-size-x-small)")
      .html((d) => `${d}%`);

    // 4) "Other colors" group (white, light‐pink, unknown) with explanatory labels
    const otherColors = legend.append("g");
    const others = [
      // ["white", `No ${columnLabel}`],
      // ["#ff8000", `New ${columnLabel} from Last Period`],
      [unknownColor, "Unknown"],
    ];

    others.forEach((d, i) => {
      const group = otherColors
        .append("g")
        .attr("transform", `translate(0, ${(i + 1) * -20 - 2 * em})`);
      group
        .append("rect")
        .attr("x", 0)
        .attr("y", 0)
        .attr("height", 15)
        .attr("width", 15)
        .attr("fill", d[0])
        .attr("stroke", "black")
        .attr("stroke-width", 1);
      group
        .append("text")
        .attr("class", "legend-other-colors")
        .attr("x", 20)
        .attr("y", 7.5)
        .attr("dominant-baseline", "middle")
        .style("font-size", "var(--sl-font-size-x-small)")
        .text(d[1]);
    });
  } else {
    // ======== COUNT/RATE CONTINUOUS GRADIENT LEGEND ========
    const gradientId = "countRateGradient";

    // 1) Build <defs> / <linearGradient> (white → maroon)
    const defs = legend.append("defs");
    const linearGradient = defs
      .append("linearGradient")
      .attr("id", gradientId)
      .attr("x1", "0%")
      .attr("x2", "100%");
    linearGradient
      .append("stop")
      .attr("offset", "0%")
      .attr("stop-color", "white");
    linearGradient
      .append("stop")
      .attr("offset", "100%")
      .attr("stop-color", "maroon");

    // 2) Title in the middle
    legend
      .append("text")
      .attr("x", legendLength / 2)
      .attr("y", -em / 2)
      .attr("text-anchor", "middle")
      .style("font-size", "var(--sl-font-size-x-small)")
      .text(
        `${
          mapRateSwitch.value === "rate" ? "Rate (per 1000)" : "Count"
        } of ${columnLabel}`,
      );

    // 3) Draw the gradient rectangle
    legend
      .append("rect")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", legendLength)
      .attr("height", 15)
      .style("fill", `url(#${gradientId})`);

    // 4) Compute domain endpoints
    const [d0, d1] = countRateColorMap.domain(); // e.g. [0, maxVal]

    // 5) Build a linear scale from [0..d1] → [0..legendLength]
    const linearScale = d3
      .scaleLinear()
      .domain([d0, d1])
      .range([0, legendLength]);

    // 6) Ask D3 for up to 5 "nice" ticks, then clamp anything > d1
    let rawTicks = linearScale.ticks(5).filter((v) => v <= d1);

    // 7) Guarantee that d1 (maxVal) appears exactly as the last tick
    if (!rawTicks.includes(d1)) {
      rawTicks.push(d1);
    }
    rawTicks.sort((a, b) => a - b);

    //
    // ─── FILTER OUT DUPLICATE‐FORMATTED TICKS ───
    // Choose a formatter based on the magnitude of d1
    let formatTick;
    if (d1 >= 100) {
      // large numbers → "1,234"
      formatTick = d3.format(",.0f");
    } else if (d1 >= 1) {
      // moderate numbers → one decimal place, e.g. "12.3"
      formatTick = d3.format(",.1f");
    } else {
      // small numbers → two decimal places, e.g. "0.12"
      formatTick = d3.format(".2f");
    }

    const filteredTicks = [];
    rawTicks.forEach((v, i) => {
      const label = formatTick(v);
      if (i === 0 || label !== formatTick(rawTicks[i - 1])) {
        filteredTicks.push(v);
      }
    });

    // ─── ENSURE AT LEAST TWO TICKS WHEN POSSIBLE ───
    if (filteredTicks.length <= 1) {
      if (d1 === 0) {
        // If everything is zero, show only a single tick at 0
        filteredTicks.splice(0, filteredTicks.length, 0);
        formatTick = d3.format(",.0f"); // force "0"
      } else {
        // Otherwise show both 0 and d1
        filteredTicks.splice(0, filteredTicks.length, d0, d1);
      }
    }

    // 8) Draw a short vertical line ("tick") at each filtered/clamped tick value
    legend
      .append("g")
      .selectAll("line.tick")
      .data(filteredTicks)
      .enter()
      .append("line")
      .attr("class", "tick")
      .attr("x1", (d) => Math.min(linearScale(d), legendLength))
      .attr("x2", (d) => Math.min(linearScale(d), legendLength))
      .attr("y1", 15) // bottom edge of gradient
      .attr("y2", 15 + em * 0.25) // short downward stroke
      .attr("stroke", "black");

    // 9) Draw each tick's label beneath its tick line, centered
    legend
      .append("g")
      .selectAll("text.tick-label")
      .data(filteredTicks)
      .enter()
      .append("text")
      .attr("class", "tick-label")
      .attr("x", (d) => Math.min(linearScale(d), legendLength))
      .attr("y", 15 + em) // same baseline as before
      .attr("text-anchor", "middle")
      .attr("fill", "black")
      .style("font-size", "var(--sl-font-size-x-small)")
      .text((d) => formatTick(d));
  }
}

function drawTooltip(dataObject) {
  // 1) If nothing is selected or the popup is closed, remove and bail:
  if (!dataObject || !popup.isOpen()) {
    popup.remove();
    return;
  }
  const timeFrame = mapTimeSwitch.value;

  // 2) Compute "latest" and "previous" values (for percent‐change),
  const latestDatum = getLatestDatum(dataObject, timeFrame).data;
  const prevDatum = getLastWeekDatum(dataObject, timeFrame).data;

  // 3) Build a percent‐change label
  let percentLabel;
  if (isNaN(latestDatum) || isNaN(prevDatum)) {
    percentLabel = "Change: N/A";
  } else if (prevDatum === 0 && latestDatum === 0) {
    percentLabel = "Change: 0 %";
  } else if (prevDatum === 0 && latestDatum > 0) {
    percentLabel = "Change: New cases";
  } else {
    const rawPct = ((latestDatum - prevDatum) / Math.abs(prevDatum)) * 100;
    const rounded = Math.round(rawPct * 10) / 10; // one decimal place
    const sign = rounded >= 0 ? "+" : "";
    percentLabel = `Change: ${sign}${rounded} %`;
  }

  // 4) Grab the selected time series for the bar chart.
  const thisData = getData(dataObject, timeFrame);

  // 5) Build the "Encounters ... from X to Y: N" string
  let encounterString = d3
    .select(mapOutcomeVariableSelector)
    .select(`*[value="${mapOutcomeVariableSelector.value}"]`)
    .html();

  encounterString += " from ";
  const endDate = parseDate(regionData.metadata.end_date);
  const fmt = d3.timeFormat("%b %d, %Y");

  if (mapTimeSwitch.value === "weekly") {
    // If the user has "Week" selected, show exactly that 7‐day window
    encounterString += `${fmt(endDate)} to ${fmt(
      d3.timeDay.offset(endDate, 6),
    )}`;
  } else if (mapTimeSwitch.value === "monthly") {
    // If the user has "Month" selected, still show the last four weeks (28 days)
    const startDate = d3.timeDay.offset(endDate, -4 * 7);
    encounterString += `${fmt(startDate)} to ${fmt(
      d3.timeDay.offset(endDate, 6),
    )}`;
  } else {
    // If the user has "Year" selected, still show the last 52 weeks
    const startDate = d3.timeDay.offset(endDate, -52 * 7);
    encounterString += `${fmt(startDate)} to ${fmt(
      d3.timeDay.offset(endDate, 6),
    )}`;
  }
  encounterString += ": ";

  var lastVal = parseFloat(
    getData(dataObject, mapTimeSwitch.value).data.at(-1),
  );
  if (mapRateSwitch.value === "rate") {
    encounterString += `${Math.round(lastVal * 1000) / 1000} (per 1000 people)`;
  } else {
    encounterString += lastVal;
  }
  thisData.data = thisData.data.slice(-getAggregationHistoryLimit(timeFrame));
  thisData.other = thisData.other.slice(-getAggregationHistoryLimit(timeFrame));
  encounterString = buildAggregationSubtitle(thisData, timeFrame, true);

  // 6) Prepare dimensions and clear existing tooltip
  var width = mapDiv.clientWidth;
  var mapTooltipWidth = Math.max(500, width * 0.3);
  var mapTooltipHeight = mapTooltipWidth * 0.65;

  const ttpDiv = d3
    .select("#map-tooltip-div")
    .style("display", "initial")
    .style("border-style", "none")
    .html(""); // wipe it clean

  //
  // ─── HEADER: "ZCTA: XXX"  (on left)  +  "Change: ±N%"  (on right) ───
  //
  const headerContainer = ttpDiv.append("div").attr("class", "tooltip-header");

  // 7a) LEFT SIDE of header: ZCTA (or whatever region)
  const leftHeaderCol = headerContainer
    .append("div")
    .attr("class", "tooltip-left-col");

  leftHeaderCol
    .append("p")
    .attr("class", "tooltip-title")
    .html(
      `${d3.select(`sl-option[value="${mapRegionSelector.value}"]`).html()}: ${
        dataObject.properties.identifier
      }`,
    );

  //
  // ─── "County: YYY" on its own line, directly under the header ───
  //
  if (mapRegionSelector.value == "zcta") {
    leftHeaderCol.html(`ZCTA: ${dataObject.properties.identifier}`);
    ttpDiv
      .append("p")
      .attr("class", "tooltip-subtitle")
      .html(
        `County: ${
          dataObject.properties.county[0].toUpperCase() +
          dataObject.properties.county.slice(1)
        }`,
      );
  }

  // 7a-2) If there's no data on map, say no data and return
  if (thisData.data.length < 1) {
    ttpDiv.append("p").html("No Data");
    return;
  }

  // 7b) RIGHT SIDE of header: Percent‐change
  const rightHeaderCol = headerContainer
    .append("div")
    .attr("class", "tooltip-right-col");

  rightHeaderCol
    .append("p")
    .attr("class", "tooltip-percent-change")
    .html(percentLabel);

  //
  // ─── Then the "Encounters ... to ...: N" line ───
  //
  ttpDiv.append("p").attr("class", "tooltip-subtitle").html(encounterString);

  //
  // ─── Finally, insert the bar chart SVG below those three lines ───
  //
  const ttpSVG = ttpDiv
    .append("svg")
    .attr("id", "map-tooltip-svg")
    .attr("class", "tooltip-outer-svg")
    .attr("width", mapTooltipWidth)
    .attr("height", mapTooltipHeight);

  createBarGraph(ttpSVG, thisData, regionData.metadata, {
    timeFrame,
    showInternalLabels: false,
  });

  // Add expand button to popup (like respiratory)
  var expandPopupButton = d3
    .select("div.maplibregl-popup-content")
    .append("sl-icon-button")
    .attr("name", "zoom-in")
    .style("font-size", "12px")
    .style("cursor", "pointer")
    .style("position", "absolute")
    .style("right", "18px")
    .style("top", "4px");
  expandPopupButton.node().updateComplete.then(() => {
    d3
      .select(expandPopupButton.node().shadowRoot)
      .select("button")
      .node().style.padding = "4px";
  });
  expandPopupButton.on("click", () => {
    mapTooltipLarge.show();
    mapTooltipLarge.addEventListener(
      "sl-after-show",
      () => {
        drawLargeTooltip(dataObject);
      },
      { once: true },
    );
  });

  var ttpLegend = ttpDiv.append("div").attr("id", "tooltip-legend");
  var ttpLegendGroupItem = ttpLegend
    .append("div")
    .attr("class", `tooltip-legend-group-item`);
  ttpLegendGroupItem
    .append("sl-icon")
    .attr("name", "square-fill")
    .style("color", BAR_CHART_FILL);
  ttpLegendGroupItem
    .append("p")
    .attr("class", "tooltip-label")
    .attr("font-size", "var(--sl-font-size-small)")
    .style("color", BAR_CHART_LABEL)
    .text(
      d3
        .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
        .html(),
    );

  if (mapOutcomeVariableSelector.value == "positive_tests") {
    ttpLegendGroupItem = ttpLegend
      .append("div")
      .attr("class", `tooltip-legend-group-item`);
    ttpLegendGroupItem
      .append("sl-icon")
      .attr("name", "dash-lg")
      .style("color", secondaryColor);
    ttpLegendGroupItem
      .append("p")
      .attr("class", "tooltip-label")
      .attr("font-size", "var(--sl-font-size-small)")
      .attr("color", secondaryColor)
      .text("Percent Positive Tests");
  }
}

function getAggregationPeriodDays(timeFrame) {
  return {
    weekly: 7,
    monthly: 28,
    yearly: 52 * 7,
  }[timeFrame] || 7;
}

function getAggregationTimeLabels(timeFrame) {
  return {
    weekly: { adjective: "Weekly", noun: "Week" },
    monthly: { adjective: "Monthly", noun: "Month" },
    yearly: { adjective: "Yearly", noun: "Year" },
  }[timeFrame] || { adjective: "Weekly", noun: "Week" };
}

function getAggregationHistoryLimit(timeFrame) {
  return {
    weekly: 18 * 4 + 1,
    monthly: 18 + 1,
    yearly: 10,
  }[timeFrame] || 18 * 4 + 1;
}

function getAggregationPeriodRange(anchorDate, timeFrame) {
  const periodDays = getAggregationPeriodDays(timeFrame);
  return {
    start: d3.timeDay.offset(anchorDate, -(periodDays - 7)),
    end: d3.timeDay.offset(anchorDate, 6),
  };
}

function formatAggregationValue(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return "N/A";
  }
  if (mapRateSwitch.value == "rate") {
    return `${Math.round(numericValue * 1000) / 1000} (per 1000 people)`;
  }
  return `${numericValue}`;
}

function buildAggregationSubtitle(thisData, timeFrame, multiline = true) {
  const outcomeLabel = d3
    .select(mapOutcomeVariableSelector)
    .select(`*[value="${mapOutcomeVariableSelector.value}"]`)
    .html();
  const timeLabels = getAggregationTimeLabels(timeFrame);
  const dateFormat = d3.timeFormat("%b %d, %Y");
  const separator = multiline ? "<br/>" : " · ";

  if (!thisData.data.length) {
    return `${timeLabels.adjective} ${outcomeLabel}: N/A`;
  }

  const latestAnchorDate = parseDate(regionData.metadata.end_date);
  const firstAnchorDate = d3.timeDay.offset(
    latestAnchorDate,
    -getAggregationPeriodDays(timeFrame) * (thisData.data.length - 1),
  );
  const chartRange = getAggregationPeriodRange(firstAnchorDate, timeFrame);
  const latestRange = getAggregationPeriodRange(latestAnchorDate, timeFrame);

  return `${timeLabels.adjective} ${outcomeLabel} shown from ${dateFormat(
    chartRange.start,
  )} to ${dateFormat(chartRange.end)}${separator}Latest ${
    timeLabels.noun
  }: ${dateFormat(latestRange.start)} to ${dateFormat(
    latestRange.end,
  )}: ${formatAggregationValue(thisData.data.at(-1))}`;
}

function getSelectedOptionLabel(selector, value) {
  const selectedOption = d3.select(selector).select(`*[value="${value}"]`);
  if (selectedOption.empty()) {
    return value;
  }

  return selectedOption.text().trim() || selectedOption.html() || value;
}

function formatTitleCase(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return value
    .toString()
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function getRegionTooltipLines(feature) {
  const properties = feature.properties || {};
  const regionLabel =
    mapRegionSelector.value == "zcta"
      ? "ZCTA"
      : getSelectedOptionLabel(mapRegionSelector, mapRegionSelector.value);
  const identifier =
    properties.identifier ||
    properties.id ||
    properties.ZCTA ||
    properties.NAME ||
    properties.Region ||
    "N/A";
  const lines = [`${regionLabel}: ${identifier}`];

  if (mapRegionSelector.value == "zcta" && properties.county) {
    lines.push(`County: ${formatTitleCase(properties.county)}`);
  }

  return lines;
}

function formatPercentChangeValue(feature, timeFrame) {
  const latest = Number(getLatestDatum(feature, timeFrame).data);
  const previous = Number(getLastWeekDatum(feature, timeFrame).data);
  const outcomeLabel = getSelectedOptionLabel(
    mapOutcomeVariableSelector,
    mapOutcomeVariableSelector.value,
  );

  if (!Number.isFinite(latest) || !Number.isFinite(previous)) {
    return "N/A";
  }
  if (previous === 0 && latest === 0) {
    return "0%";
  }
  if (previous === 0 && latest > 0) {
    return `New ${outcomeLabel}`;
  }

  const percentChange = ((latest - previous) / Math.abs(previous)) * 100;
  const rounded = Math.round(percentChange * 10) / 10;
  const sign = rounded >= 0 ? "+" : "";
  return `${sign}${rounded}%`;
}

function getCurrentMapTooltipMetric(feature, timeFrame) {
  const outcomeLabel = getSelectedOptionLabel(
    mapOutcomeVariableSelector,
    mapOutcomeVariableSelector.value,
  );

  if (mapRateSwitch.value == "percent") {
    return {
      label: "Percent Change",
      value: formatPercentChangeValue(feature, timeFrame),
    };
  }

  return {
    label: mapRateSwitch.value == "rate" ? `${outcomeLabel} Rate` : outcomeLabel,
    value: formatAggregationValue(getLatestDatum(feature, timeFrame).data),
  };
}

function getCurrentMapTooltipDateLabel(timeFrame) {
  const dateFormat = d3.timeFormat("%b %d, %Y");
  const latestRange = getAggregationPeriodRange(
    parseDate(regionData.metadata.end_date),
    timeFrame,
  );

  return `${getAggregationTimeLabels(timeFrame).noun}: ${dateFormat(
    latestRange.start,
  )} to ${dateFormat(latestRange.end)}`;
}

function clampTooltipPosition(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function getFeatureIdentifier(feature) {
  const properties = feature?.properties || {};
  return (
    properties.identifier ||
    properties.id ||
    properties.ZCTA ||
    properties.NAME ||
    properties.Region ||
    undefined
  );
}

function setHoverRegion(feature) {
  const currentIdentifier = getFeatureIdentifier(selectedItems.hoverRegion);
  const nextIdentifier = getFeatureIdentifier(feature);

  if (currentIdentifier === nextIdentifier) {
    return;
  }

  selectedItems.hoverRegion = feature;
  redraw(false);
}

function positionSimpleGeoTooltip(tooltip, info) {
  const parent = mapDiv.parentElement || tooltip.parentElement;
  const parentRect = parent.getBoundingClientRect();
  const mapRect = mapDiv.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();
  const margin = 6;
  const gap = 28;
  const left =
    mapRect.left - parentRect.left + info.x - tooltipRect.width / 2;
  const top = mapRect.top - parentRect.top + info.y - tooltipRect.height - gap;

  tooltip.style.left = `${clampTooltipPosition(
    left,
    margin,
    parentRect.width - tooltipRect.width - margin,
  )}px`;
  tooltip.style.top = `${clampTooltipPosition(
    top,
    margin,
    parentRect.height - tooltipRect.height - margin,
  )}px`;
}

function showSimpleGeoTooltip(info) {
  const tooltip = document.getElementById("geo-tooltip");

  if (!tooltip) {
    return;
  }

  if (!info?.picked || !info.object) {
    tooltip.style.display = "none";
    setHoverRegion(undefined);
    return;
  }

  setHoverRegion(info.object);

  const timeFrame = mapTimeSwitch.value;
  const metric = getCurrentMapTooltipMetric(info.object, timeFrame);
  const tooltipLines = [
    ...getRegionTooltipLines(info.object),
    getCurrentMapTooltipDateLabel(timeFrame),
    `${metric.label}: ${metric.value}`,
  ];

  tooltip.innerText = tooltipLines.join("\n");
  tooltip.style.display = "block";
  tooltip.style.whiteSpace = "pre-line";
  tooltip.style.maxWidth = "min(360px, calc(100% - 12px))";
  positionSimpleGeoTooltip(tooltip, info);
}

function drawAggregation() {
  // Resize events may arrive before the initial data request finishes.
  if (!stateFeature || !regionData) return;
  var diseases = selectedItems.diseases;

  if (diseases.length > 0) {
    d3.select(aggregatedDiseaseHistoryContainer).style("display", "initial");
    const timeFrame = mapTimeSwitch.value;
    var thisData = getData(stateFeature, timeFrame);

    aggregatedDiseaseHistoryTitle.innerHTML = `State Wide ${d3
      .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
      .html()}`;

    var aggSVG = d3.select(aggregatedDiseaseHistory);
    aggSVG.html("");

    const aggregationHistoryLimit = getAggregationHistoryLimit(timeFrame);
    thisData.data = thisData.data.slice(-aggregationHistoryLimit);
    thisData.other = thisData.other.slice(-aggregationHistoryLimit);
    aggregatedDiseaseHistorySubtitle.innerHTML = buildAggregationSubtitle(
      thisData,
      timeFrame,
      true,
    );

    createBarGraph(aggSVG, thisData, regionData.metadata, { timeFrame });
  } else {
    d3.select(aggregatedDiseaseHistoryContainer).style("display", "none");
  }
}

function updateDiseaseCountDisplay() {
  // 1) grab all disease keys
  const diseases = d3
    .selectAll(".disease-checkbox")
    .nodes()
    .map((d) => d.getAttribute("disease"));

  let allCount = 0,
    allPrev = 0;

  // 2) compute & render each disease's count/rate plus percent-change
  diseases.forEach((disease) => {
    // current & previous raw totals
    let val = stateFeature.properties.data[disease][mapTimeSwitch.value].at(-1);
    let prevVal =
      stateFeature.properties.data[disease][mapTimeSwitch.value].at(-2) || 0;

    // apply "per 1000" if in rate mode
    if (mapRateSwitch.value === "rate") {
      val /= stateFeature.properties.population / 1000;
      prevVal /= stateFeature.properties.population / 1000;
    }

    allCount += val;
    allPrev += prevVal;

    // round display of val
    const dispPrevVal = Math.round(prevVal * 1000) / 1000;
    const dispVal = Math.round(val * 1000) / 1000;

    if (prevVal || !val) {
      // always compute percent-change
      const rawPct =
        prevVal !== 0 ? ((val - prevVal) / Math.abs(prevVal)) * 100 : 0;
      const pct = Math.round(rawPct * 10) / 10; // one decimal
      const sign = pct >= 0 ? "+" : ""; // prefix for positives

      // show "(value, +pct%)" in every mode
      d3.select(`#map-${disease}-count`).html(
        `(<tspan class="disease-last-week-value">${dispPrevVal}</tspan>, <tspan class="disease-current-week-value">${dispVal}</tspan>, <tspan class="disease-current-week-value">${sign}${pct}%</tspan>)`,
      );
    } else {
      d3.select(`#map-${disease}-count`).html(
        `(<tspan class="disease-last-week-value">${dispPrevVal}</tspan>, <tspan class="disease-current-week-value">${dispVal}</tspan>, <tspan class="disease-current-week-value">New ${d3
          .select(mapOutcomeVariableSelector)
          .select(`*[value="${mapOutcomeVariableSelector.value}"]`)
          .html()}</tspan>)`,
      );
    }
  });

  // 3) Same for "All Diseases"
  const rawAll =
    allPrev !== 0 ? ((allCount - allPrev) / Math.abs(allPrev)) * 100 : 0;
  const pctAll = Math.round(rawAll * 10) / 10;
  const signAll = pctAll >= 0 ? "+" : "";
  const dispPrevAll = Math.round(allPrev * 1000) / 1000;
  const dispAll = Math.round(allCount * 1000) / 1000;

  d3.select("#map-all-count").html(
    `(<tspan class="disease-last-week-value">${dispPrevAll}</tspan>, <tspan class="disease-current-week-value">${dispAll}</tspan>, <tspan class="disease-current-week-value">${signAll}${pctAll}%</tspan>)`,
  );
}

function getLatestDatum(feature, timeFrame = "weekly") {
  var diseases = selectedItems.diseases;
  var thisData = {
    data: NaN,
    other: NaN,
    population: feature.properties.population,
  };

  if (diseases.length > 0) {
    // 1a) Filter to only the selected diseases that actually have data for this timeframe
    var dataDicts = Object.entries(feature.properties.data)
      .filter(
        ([disease, obj]) =>
          diseases.includes(disease) && obj[timeFrame].length > 0,
      )
      .map(([_, obj]) => obj);

    var otherDicts = Object.entries(feature.properties.other)
      .filter(
        ([disease, obj]) =>
          diseases.includes(disease) && obj[timeFrame].length > 0,
      )
      .map(([_, obj]) => obj);

    // 1b) Sum up the "latest" values (last entry in each array)
    if (dataDicts.length > 0) {
      thisData.data = 0;
      thisData.other = 0;
      for (var obj of dataDicts) {
        thisData.data += obj[timeFrame].at(-1);
      }
      for (var obj of otherDicts) {
        thisData.other += obj[timeFrame].at(-1);
      }
    }
    // If dataDicts is empty, thisData.data/other remain NaN.
  }

  // 2) Apply "rate" conversion at the very end—but do NOT do "|| 0"
  if (mapRateSwitch.value === "rate" && !isNaN(thisData.data)) {
    thisData.data = parseFloat(thisData.data) / (thisData.population / 1000.0);
  }
  if (mapRateSwitch.value === "rate" && !isNaN(thisData.other)) {
    thisData.other =
      parseFloat(thisData.other) / (thisData.population / 1000.0);
  }

  return thisData;
}

function getLastWeekDatum(feature, timeFrame = "weekly") {
  var diseases = selectedItems.diseases;
  var thisData = {
    data: NaN,
    other: NaN,
    population: feature.properties.population,
  };

  if (diseases.length > 0) {
    var dataDicts = Object.entries(feature.properties.data)
      .filter(
        ([disease, obj]) =>
          diseases.includes(disease) && obj[timeFrame].length > 0,
      )
      .map(([_, obj]) => obj);

    var otherDicts = Object.entries(feature.properties.other)
      .filter(
        ([disease, obj]) =>
          diseases.includes(disease) && obj[timeFrame].length > 0,
      )
      .map(([_, obj]) => obj);

    if (dataDicts.length > 0) {
      thisData.data = 0;
      thisData.other = 0;
      for (var obj of dataDicts) {
        // "last week" means the second‐to‐last entry (index -2)
        thisData.data += obj[timeFrame].at(-2);
      }
      for (var obj of otherDicts) {
        thisData.other += obj[timeFrame].at(-2);
      }
    }
    // If dataDicts empty, thisData.data/other remain NaN.
  }

  // Apply rate only if not NaN:
  if (mapRateSwitch.value === "rate" && !isNaN(thisData.data)) {
    thisData.data = parseFloat(thisData.data) / (thisData.population / 1000.0);
  }
  if (mapRateSwitch.value === "rate" && !isNaN(thisData.other)) {
    thisData.other =
      parseFloat(thisData.other) / (thisData.population / 1000.0);
  }

  return thisData;
}

function getData(feature, timeFrame = "weekly") {
  var diseases = selectedItems.diseases;
  var thisData = {
    data: [],
    other: [],
    population: feature.properties.population,
  };

  if (diseases.length > 0) {
    // one/many diseases
    var dataDicts = Object.entries(feature.properties.data).filter(
      (d) => diseases.includes(d[0]) && d[1][timeFrame].length > 0,
    );
    dataDicts = dataDicts.map((d) => d[1]);
    var otherDicts = Object.entries(feature.properties.other).filter(
      (d) => diseases.includes(d[0]) && d[1][timeFrame].length > 0,
    );
    otherDicts = otherDicts.map((d) => d[1]);

    if (dataDicts.length > 0) {
      thisData.data = new Array(dataDicts[0][timeFrame].length).fill(0);
      for (var data of dataDicts) {
        for (var i = 0; i < data[timeFrame].length; i++) {
          thisData.data[i] += data[timeFrame][i];
        }
      }
      thisData.other = new Array(dataDicts[0][timeFrame].length).fill(0);
      for (var other of otherDicts) {
        for (var i = 0; i < other[timeFrame].length; i++) {
          thisData.other[i] += other[timeFrame][i];
        }
      }
    }
  }

  // rate applied at end
  if (mapRateSwitch.value == "rate") {
    thisData.data = thisData.data.map(
      (val) => (parseFloat(val) / thisData.population) * 1000.0,
    );
    thisData.other = thisData.other.map(
      (val) => (parseFloat(val) / thisData.population) * 1000.0,
    );
  }

  return thisData;
}

function drawLargeTooltip(dataObject) {
  // 1) If nothing is selected or the popup is closed, remove and bail:
  if (!dataObject) {
    return;
  }
  const timeFrame = mapTimeSwitch.value;

  // 2) Compute "latest" and "previous" values (for percent‐change),
  const latestDatum = getLatestDatum(dataObject, timeFrame).data;
  const prevDatum = getLastWeekDatum(dataObject, timeFrame).data;

  // 3) Build a percent‐change label
  let percentLabel;
  if (isNaN(latestDatum) || isNaN(prevDatum)) {
    percentLabel = "Change: N/A";
  } else if (prevDatum === 0 && latestDatum === 0) {
    percentLabel = "Change: 0 %";
  } else if (prevDatum === 0 && latestDatum > 0) {
    percentLabel = "Change: New cases";
  } else {
    const rawPct = ((latestDatum - prevDatum) / Math.abs(prevDatum)) * 100;
    const rounded = Math.round(rawPct * 10) / 10; // one decimal place
    const sign = rounded >= 0 ? "+" : "";
    percentLabel = `Change: ${sign}${rounded} %`;
  }

  // 4) Grab the selected time series for the bar chart.
  const thisData = getData(dataObject, timeFrame);

  // 5) Build the "Encounters ... from X to Y: N" string
  let encounterString = d3
    .select(mapOutcomeVariableSelector)
    .select(`*[value="${mapOutcomeVariableSelector.value}"]`)
    .html();
  encounterString += " from ";

  const endDate = parseDate(regionData.metadata.end_date);
  const fmt = d3.timeFormat("%b %d, %Y");

  if (mapTimeSwitch.value === "weekly") {
    // If the user has "Week" selected, show exactly that 7‐day window
    encounterString += `${fmt(endDate)} to ${fmt(
      d3.timeDay.offset(endDate, 6),
    )}`;
  } else if (mapTimeSwitch.value === "monthly") {
    // If the user has "Month" selected, still show the last four weeks (28 days)
    const startDate = d3.timeDay.offset(endDate, -4 * 7);
    encounterString += `${fmt(startDate)} to ${fmt(
      d3.timeDay.offset(endDate, 6),
    )}`;
  } else {
    // If the user has "Year" selected, still show the last 52 weeks
    const startDate = d3.timeDay.offset(endDate, -52 * 7);
    encounterString += `${fmt(startDate)} to ${fmt(
      d3.timeDay.offset(endDate, 6),
    )}`;
  }
  encounterString += ": ";

  var lastVal = parseFloat(
    getData(dataObject, mapTimeSwitch.value).data.at(-1),
  );
  if (mapRateSwitch.value === "rate") {
    encounterString += `${Math.round(lastVal * 1000) / 1000} (per 1000 people)`;
  } else {
    encounterString += lastVal;
  }
  encounterString = buildAggregationSubtitle(thisData, timeFrame, false);

  // 6) Prepare dimensions and clear existing tooltip
  // Use a fixed, compact size for large tooltip
  const maxWidth = Math.max(600, mapDiv.clientWidth * 0.75);
  const maxHeight = Math.max(350, mapDiv.clientHeight * 0.75);
  const ttpWidth = maxWidth;
  // Add extra bottom margin for slanted x-axis labels
  const ttpHeight = maxHeight + 40;

  const ttpDiv = d3
    .select("#map-tooltip-large-div")
    .style("display", "initial")
    .style("border-style", "none")
    .html(""); // wipe it clean

  //
  // ─── HEADER: "Zip Code: XXX"  (on left)  +  "Change: ±N%"  (on right) ───
  //
  const headerContainer = ttpDiv.append("div").attr("class", "tooltip-header");
  const leftHeaderCol = headerContainer
    .append("div")
    .attr("class", "tooltip-left-col");
  leftHeaderCol
    .append("p")
    .attr("class", "tooltip-title")
    .html(
      `${d3.select(`sl-option[value="${mapRegionSelector.value}"]`).html()}: ${
        dataObject.properties.identifier
      }`,
    );
  if (mapRegionSelector.value == "zcta") {
    ttpDiv
      .append("p")
      .attr("class", "tooltip-subtitle")
      .html(
        `County: ${
          dataObject.properties.county[0].toUpperCase() +
          dataObject.properties.county.slice(1)
        }`,
      );
  }
  if (thisData.data.length < 1) {
    ttpDiv.append("p").html("No Data");
    return;
  }
  const rightHeaderCol = headerContainer
    .append("div")
    .attr("class", "tooltip-right-col");
  rightHeaderCol
    .append("p")
    .attr("class", "tooltip-percent-change")
    .html(percentLabel);
  ttpDiv.append("p").attr("class", "tooltip-subtitle").html(encounterString);
  // SVG with extra bottom margin
  const ttpSVG = ttpDiv
    .append("svg")
    .attr("id", "map-tooltip-large-svg")
    .attr("class", "tooltip-outer-svg");
  createBarGraph(ttpSVG, thisData, regionData.metadata, {
    isLargeTooltip: true,
    timeFrame,
    showInternalLabels: false,
  });

  var ttpLegend = ttpDiv.append("div").attr("id", "large-tooltip-legend");
  var ttpLegendGroupItem = ttpLegend
    .append("div")
    .attr("class", `tooltip-legend-group-item`);
  ttpLegendGroupItem
    .append("sl-icon")
    .attr("name", "square-fill")
    .style("color", BAR_CHART_FILL);
  ttpLegendGroupItem
    .append("p")
    .attr("class", "tooltip-label")
    .attr("font-size", "var(--sl-font-size-large)")
    .style("color", BAR_CHART_LABEL)
    .text(
      d3
        .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
        .html(),
    );

  if (mapOutcomeVariableSelector.value == "positive_tests") {
    ttpLegendGroupItem = ttpLegend
      .append("div")
      .attr("class", `tooltip-legend-group-item`);
    ttpLegendGroupItem
      .append("sl-icon")
      .attr("name", "dash-lg")
      .style("color", secondaryColor);
    ttpLegendGroupItem
      .append("p")
      .attr("class", "tooltip-label")
      .attr("font-size", "var(--sl-font-size-large)")
      .attr("color", secondaryColor)
      .text("Percent Positive Tests");
  }
}

function drawLargeAggregation() {
  if (!stateFeature || !regionData) return;
  const timeFrame = mapTimeSwitch.value;
  var thisData = getData(stateFeature, timeFrame);

  aggregatedDiseaseHistoryLargeTitle.innerHTML = `State Wide ${d3
    .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
    .html()}`;

  aggregatedDiseaseHistoryLargeSubtitle.innerHTML = buildAggregationSubtitle(
    thisData,
    timeFrame,
    false,
  );

  var svg = d3.select(aggregatedDiseaseHistoryLargeSvg);
  svg.html("");

  createBarGraph(svg, thisData, regionData.metadata, {
    isLargeTooltip: true,
    timeFrame,
  });
}

async function changeDataColumn() {
  d3.select("#map-loading-div").style("visibility", "visible");
  d3.selectAll("#map-loading-div circle").classed("animate", true);

  const requestId = ++latestDataRequest;
  const region = mapRegionSelector.value;
  const outcome = mapOutcomeVariableSelector.value;
  const dataVersion = metadata.data_version;
  const isCurrentRequest = () => requestId === latestDataRequest &&
    region === mapRegionSelector.value &&
    outcome === mapOutcomeVariableSelector.value &&
    dataVersion === metadata.data_version;
  // The prefetch is only eligible for the first request and matching controls.
  const prefetch = initialDataRequest;
  initialDataRequest = null;

  let requestedData;
  try {
    if (
      prefetch && prefetch.region === region && prefetch.outcome === outcome &&
      prefetch.dataVersion === dataVersion
    ) {
      const result = await prefetch.promise;
      if (!isCurrentRequest()) return;
      // Retry through the normal path if the speculative request failed.
      requestedData = !result.ok
        ? await requestOutbreakData(region, outcome, dataVersion)
        : result.data;
    } else {
      requestedData = await requestOutbreakData(region, outcome, dataVersion);
    }
  } catch (error) {
    if (isCurrentRequest()) throw error;
    return;
  }
  // A slower response must never replace a newer control selection.
  if (!isCurrentRequest()) return;
  regionData = requestedData;

  stateFeature = regionData.features.find(
    (d) => d.properties.identifier == "state",
  );

  if (selectedItems.region) {
    selectedItems.region = regionData.features.find(
      (d) =>
        d.properties.identifier == selectedItems.region.properties.identifier,
    );
  }
  selectedItems.hoverRegion = undefined;

  update();
}

function update() {
  selectedItems.dataVersion++;
  drawTooltip(selectedItems.region);
  updateDiseaseCountDisplay();
  drawAggregation();
  drawLargeAggregation();
  drawLegend();
  updateMapTitle();
  redraw();
}

function updateMapTitle() {
  var titleStart = `${d3
    .select(mapRateSwitch)
    .select(`*[value="${mapRateSwitch.value}"]`)
    .html()} `;
  titleStart += `of ${d3
    .select(mapTimeSwitch)
    .select(`*[value="${mapTimeSwitch.value}"]`)
    .html()}ly `;
  titleStart += `${d3
    .select(mapOutcomeVariableSelector)
    .select(`*[value="${mapOutcomeVariableSelector.value}"]`)
    .html()} `;

  var titleEnd = "in Prisma and MUSC Health Systems ";
  if (mapRegionSelector.value != "state") {
    titleEnd += "by ";
    if (mapRegionSelector.value == "zcta") {
      titleEnd += "ZCTA";
    } else {
      titleEnd += d3
        .select(mapRegionSelector)
        .select(`*[value="${mapRegionSelector.value}"]`)
        .html();
    }
  }

  switch (mapRateSwitch.value) {
    case "count":
      mapTitle.innerHTML = titleStart + titleEnd;
      break;
    case "rate":
      mapTitle.innerHTML = titleStart + "(per 1000 people) " + titleEnd;
      break;
    case "percent":
      mapTitle.innerHTML =
        titleStart +
        "from Last " +
        d3
          .select(mapTimeSwitch)
          .select(`*[value="${mapTimeSwitch.value}"]`)
          .html() +
        " " +
        titleEnd;
      break;
    default:
      mapTitle.innerHTML = titleStart + titleEnd;
      break;
  }
}
