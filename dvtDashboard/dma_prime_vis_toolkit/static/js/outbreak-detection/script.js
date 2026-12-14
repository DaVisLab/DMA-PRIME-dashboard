var unknownColor = d3.hsl("#CCCCCC");
var secondaryColor = "#d6604d";

function parseDate(datestring) {
  return dayjs(datestring, "YYYY-MM-DD").toDate();
}

function getBoundsOfCoords(coordinates) {
  var bounds = new maplibregl.LngLatBounds();
  function addCoordToBounds(bounds, arr) {
    if (Array.isArray(arr[0])) {
      arr.forEach((a) => {
        addCoordToBounds(bounds, a);
      });
    } else {
      bounds.extend(arr);
      return;
    }
  }
  addCoordToBounds(bounds, coordinates);
  return bounds;
}

function getCenter(feature) {
  var coordinates = [feature.properties.INTPTLON, feature.properties.INTPTLAT];

  if (!(coordinates[0] && coordinates[1])) {
    coordinates = getBoundsOfCoords(feature.geometry.coordinates).getCenter();
    coordinates = [coordinates.lng, coordinates.lat];
  } else {
    coordinates[0] = fixCoord(coordinates[0]);
    coordinates[1] = fixCoord(coordinates[1]);
  }
  return coordinates;
}

function fixCoord(coord) {
  while (coord[1] == "0") {
    coord = coord[0] + coord.slice(2);
  }
  return parseFloat(coord);
}

function createBarGraph(svg, data, metadata, options = {}) {
  const optionBag =
    options && typeof options === "object" && !Array.isArray(options)
      ? options
      : {};
  const isLargeTooltip = optionBag.isLargeTooltip;
  const timeFrame = optionBag.timeFrame || "weekly";
  const showInternalLabels = optionBag.showInternalLabels !== false;
  const periodDaysByTimeFrame = {
    weekly: 7,
    monthly: 28,
    yearly: 52 * 7,
  };
  const periodDays = periodDaysByTimeFrame[timeFrame] || 7;
  const barFill = "#8a929b";
  const barHoverFill = "#5f6b76";
  var panelType = mapRateSwitch.value;

  var height = svg.node().clientHeight;
  var width = svg.node().clientWidth;

  svg.attr("class", "tooltip-graph-svg");

  // 2) Use the same svg as your drawing surface
  const graphSVG = svg.append("g");

  // 3) Now append your axes and bars onto graphSVG:
  const yAxis = svg.append("g").attr("class", "y-axis");
  const xAxis = svg.append("g").attr("class", "x-axis");
  var dataPointTTP = svg.append("g").attr("class", "data-point-ttp");

  function createDataPointTooltip(event, groupStartDate) {
    dataPointTTP.html("");

    // console.log(event);
    let thisDataPointShape = event.target;
    let dataShapeBBox = thisDataPointShape.getBBox();

    // console.log(groupStartDate);
    let anchorDate = d3.timeDay.offset(
      groupStartDate,
      periodDays *
        [...event.target.parentElement.childNodes].findIndex(
          (d) => d == event.target
        )
    );
    let date = d3.timeDay.offset(anchorDate, -(periodDays - 7));

    let dateStr = d3.timeFormat(
      timeFrame === "yearly" ? "%b %d, %Y" : "%b %d",
    )(date);
    let endDateSte = d3.timeFormat("%b %d, %Y")(
      d3.timeDay.offset(anchorDate, 7 - 1)
    );

    let value = d3.select(thisDataPointShape).datum();
    let valueStr, valueTypeStr;
    switch (panelType) {
      case "count":
        valueTypeStr = "Count";
        valueStr = `${value}`;
        break;
      case "rate":
        valueTypeStr = "Rate";
        valueStr = `${value.toFixed(2)} per 1000`;
        break;
      case "percent":
        // valueTypeStr = "Percent Change"
        // valueStr = `${value.toFixed(2)}`
        valueTypeStr = "Count";
        valueStr = `${value}`;
        break;
      default:
        valueTypeStr = "Count";
        break;
    }

    var dataPointTTPBackground = dataPointTTP.append("rect");

    var dataPointTTPDate = dataPointTTP
      .append("text")
      .text(`Date: ${dateStr} - ${endDateSte}`);
    //   .attr("x", boxWidth/2)
    //   .attr("transform", `translate(0, ${-0.25 * em})`);

    var dataPointTTPCount = dataPointTTP
      .append("text")
      .text(`${valueTypeStr}: ${valueStr}`);
    //   .attr("x", boxWidth/2)
    //   .attr("transform", `translate(0, ${0.75 * em})`);

    let boxWidth = Math.max(
      dataPointTTPDate.node().getBBox().width,
      dataPointTTPCount.node().getBBox().width
    );

    dataPointTTPDate.attr("x", boxWidth / 2);
    dataPointTTPCount
      .attr("x", boxWidth / 2)
      .attr("transform", `translate(0, ${0.75 * em})`);

    let boxHeight =
      dataPointTTPDate.node().getBBox().height +
      dataPointTTPCount.node().getBBox().height +
      10;

    dataPointTTPBackground
      .attr("height", boxHeight)
      .attr("width", boxWidth + 10)
      .attr("rx", 2)
      .attr("fill", "#ffffff")
      .attr("stroke", "#8a929b")
      .attr("stroke-width", 1)
      .attr("opacity", 0.96)
      .attr("transform", `translate(-5, ${-0.75 * em - 2.5})`);

    const tooltipWidth = Number(dataPointTTPBackground.attr("width"));
    const tooltipTopOffset = -0.75 * em - 2.5;
    const tooltipPadding = 4;
    const [mouseX, mouseY] = d3.pointer(event, svg.node());
    const tooltipGap = 8;
    const rawX = mouseX - tooltipWidth / 2;
    const maxX = Math.max(tooltipPadding, width - tooltipWidth + 5);
    const tooltipX = Math.min(Math.max(rawX, tooltipPadding), maxX);

    const rawY = mouseY - tooltipGap - boxHeight - tooltipTopOffset;
    const minY = tooltipPadding - tooltipTopOffset;
    const maxY = Math.max(minY, height - boxHeight - tooltipTopOffset - 4);
    const tooltipY = Math.min(Math.max(rawY, minY), maxY);

    dataPointTTP.attr(
      "transform",
      `translate(${tooltipX}, ${tooltipY})`
    );
  }

  // Margins and scale definitions
  var margins = {
    top: 0.5 * em,
    bottom: 2 * em,
    left: 1 * em,
    right: 0.5 * em,
  };

  var minMaxVal = panelType == "rate" ? 1000.0 / data.population : 1;
  var numericData = data.data.map((d) => +d).filter(Number.isFinite);
  var minVal = d3.min(numericData);
  var maxVal = d3.max(numericData);
  var yMin = Math.min(0, minVal ?? 0);
  var yMax = Math.max(minMaxVal, maxVal ?? minMaxVal);

  var yScale = d3
    .scaleLinear()
    .domain([yMin, yMax])
    .nice()
    .range([height - margins.bottom, margins.top]);

  // figure out how much space is needed for the y-axis text
  var tempLeft = svg
    .append("text")
    .text(d3.format(".2r")(yScale.domain()[1]))
    .attr("x", 0)
    .attr("y", 0)
    .attr("fill", "rgba(0, 0, 0, 0)");

  var tempRight = svg
    .append("text")
    .text(d3.format(".0%")(1))
    .attr("x", 0)
    .attr("y", 0)
    .attr("fill", "rgba(0, 0, 0, 0)");

  margins.left += Math.max(20, tempLeft.node().getBBox().width + 6);
  if (mapOutcomeVariableSelector.value == "positive_tests") {
    var percentages = data.data.map(
      (pos_test, i) => pos_test / Math.max(data.other[i], 1)
    );
    margins.right +=
      Math.max(10, tempRight.node().getBBox().width) +
      (isLargeTooltip ? 1.25 * em : 0.5 * em) +
      6;
  }

  var end_date = parseDate(metadata.end_date);
  // console.log(metadata);
  // console.log(end_date);

  // console.log(start_date);
  var start_date = d3.timeDay.offset(
    end_date,
    -(periodDays * (data.data.length - 1))
  );
  const plotWidth = Math.max(0, width - (margins.left + margins.right));
  const barCellWidth = data.data.length > 0 ? plotWidth / data.data.length : 0;
  const barUnitWidth = Math.max(0, barCellWidth * 0.82);
  const xRangeStart = margins.left + barCellWidth / 2;
  const xRangeEnd = width - margins.right - barCellWidth / 2;
  var xScale = d3
    .scaleTime()
    .domain([start_date, end_date])
    .range([xRangeStart, xRangeEnd])
    .nice();

  const zeroY = yScale(0);

  graphSVG
    .append("g")
    .selectAll("rect")
    .data(data.data)
    .enter()
    .append("rect")
    .attr("x", (d, i) => {
      // console.log(d3.timeDay.offset(start_date, 7 * i));
      return (
        xScale(d3.timeDay.offset(start_date, periodDays * i)) -
        barUnitWidth / 2
      );
    })
    .attr("y", (d) => {
      const value = Number.isFinite(+d) ? +d : 0;
      return Math.min(yScale(value), zeroY);
    })
    .attr("height", (d) => {
      const value = Number.isFinite(+d) ? +d : 0;
      return Math.max(0, Math.abs(zeroY - yScale(value)));
    })
    .attr("width", barUnitWidth)
    .attr("rx", Math.min(2, Math.max(0, barUnitWidth / 4)))
    .attr("fill", barFill)
    .on("mouseover", function (event, d) {
      if (!isNaN(d)) {
        createDataPointTooltip(event, start_date);
      }

      d3.select(this)
        .attr("fill", barHoverFill)
        .style("stroke", "#3f4852")
        .style("stroke-width", "1px");
    })
    .on("mousemove", function (event, d) {
      if (!isNaN(d)) {
        createDataPointTooltip(event, start_date);
      }
    })
    .on("mouseout", function () {
      dataPointTTP.html("");

      d3.select(this)
        .attr("fill", barFill)
        .style("stroke", "#3f4852")
        .style("stroke-width", "0px");
      // dataPointTTP.html("")
    });

  // // ────────────────────────────────────────────────
  // // Replace the single-axis call with filtering-out duplicate labels:
  // // ────────────────────────────────────────────────

  // // 1) Ask D3 for up to 8 "nice" tick values for a balanced axis (applies to both small and large tooltips)
  let rawTicks = yScale.ticks(8); // Up to 8 ticks for balance

  // 2) Choose a formatting function based on how large maxVal is
  let formatTick;
  if (maxVal >= 100) {
    formatTick = d3.format(",.0f"); // e.g. "1,234"
  } else if (maxVal >= 1) {
    formatTick = d3.format(",.1f"); // e.g. "12.3"
  } else {
    formatTick = d3.format(".2f"); // e.g. "0.12"
  }

  // 3) Filter out any tick whose formatted label duplicates the previous
  const filteredTicks = [];
  rawTicks.forEach((v, i) => {
    const label = formatTick(v);
    if (i === 0 || label !== formatTick(rawTicks[i - 1])) {
      filteredTicks.push(v);
    }
  });

  // 4) Draw only those unique-label ticks
  const yTickGroup = yAxis
    .append("g")
    .attr("transform", `translate(${margins.left},0)`)
    .call(d3.axisLeft(yScale).tickValues(filteredTicks).tickSize(4));
  yTickGroup
    .selectAll("text")
    .attr("class", "tooltip-label")
    .attr("fill", "var(--sl-color-neutral-1000)");
  // Dynamically offset left y-axis label just outside widest tick label
  var leftLabelOffset;
  if (isLargeTooltip) {
    leftLabelOffset = 0.25 * em;
  } else {
    leftLabelOffset = 0.5 * em;
  }

  if (showInternalLabels) {
    yAxis
      .append("text")
      .attr(
        "transform",
        `translate(${leftLabelOffset},${
          (yScale.range()[0] + yScale.range()[1]) / 2
        })rotate(-90)`
      )
      .attr("text-anchor", "middle")
      .attr("fill", "var(--sl-color-neutral-1000)")
      .text(
        d3
          .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
          .html()
      );
  }

  // Keep x-axis labels readable for the temporal resolution being plotted.
  let ticks = d3.timeMonth.every(1);
  let ticksFormat = d3.timeFormat("%b %y");
  if (timeFrame === "yearly" || isLargeTooltip) {
    ticks = d3.timeYear.every(1);
    ticksFormat = d3.timeFormat("%Y");
  }

  xAxis
    .call(d3.axisBottom(xScale).ticks(ticks).tickFormat(ticksFormat))
    // .call(d3.axisBottom(xScale).ticks(ticks))
    .attr("transform", `translate(0, ${height - margins.bottom})`)
    .selectAll("text")
    .attr("transform", "rotate(-40)")
    .style("text-anchor", "end");

  if (mapOutcomeVariableSelector.value == "positive_tests") {
    var yScale2 = d3
      .scaleLinear()
      .domain([0, 1])
      .nice()
      .range([height - margins.bottom, margins.top]);

    var yAxis2 = svg.append("g").attr("class", "y-axis");

    var percentageGroup = graphSVG.append("g");

    const line = d3
      .line()
      .x((_, i) => xScale(d3.timeDay.offset(start_date, periodDays * i)))
      .y((d) => yScale2(d));

    percentageGroup
      .append("path")
      .attr("d", line(percentages))
      .attr("fill", "none")
      .attr("stroke-width", 2.5)
      .style("stroke", secondaryColor);

    // Right y-axis label (percent positive): fixed  padding from axis
    var rightLabelOffset;
    if (isLargeTooltip) {
      rightLabelOffset = 1.5 * em;
    } else {
      rightLabelOffset = 0.5 * em;
    }
    if (showInternalLabels) {
      yAxis2
        .append("text")
        .attr(
          "transform",
          `translate(${width - rightLabelOffset},${
            (yScale2.range()[0] + yScale2.range()[1]) / 2
          })rotate(90)`
        )
        .attr("text-anchor", "middle")
        .attr("fill", secondaryColor)
        .text("Percent Positive Tests");
    }

    // Restore the right y-axis with red ticks and percent labels
    var yAxis2Axis = yAxis2
      .append("g")
      .attr("transform", `translate(${xScale.range()[1]},0)`)
      .call(d3.axisRight(yScale2).ticks(5, ".0%").tickSize(4));
    yAxis2Axis
      .selectAll("text")
      .attr("class", "tooltip-label")
      .attr("fill", secondaryColor);
    yAxis2Axis.selectAll("line,path").style("stroke", secondaryColor);
  }

  if (showInternalLabels) {
    // Restore original legend position: top left, stacked vertically
    var legend = svg.append("g").attr("class", "legend");
    legend.attr("transform", `translate(${xScale.range()[0] + 0.5 * em}, 0)`);
    var posTest = legend.append("g");
    posTest
      .append("rect")
      .attr("height", 0.5 * em)
      .attr("width", 0.5 * em)
      .attr("x", 0)
      .attr("y", (0.5 * em) / 4)
      .attr("fill", barFill);
    posTest
      .append("text")
      .attr("x", 0.5 * 1.5 * em)
      .attr("y", em / 2)
      .attr("dominant-baseline", "middle")
      .attr("fill", "var(--sl-color-neutral-1000)")
      .text(
        d3
          .select(`sl-option[value="${mapOutcomeVariableSelector.value}"]`)
          .html()
      );

    if (mapOutcomeVariableSelector.value == "positive_tests") {
      var percentPosTest = legend.append("g");
      percentPosTest.attr("transform", `translate(0, ${em})`);
      percentPosTest
        .append("line")
        .attr("x1", 0)
        .attr("x2", 0.5 * em)
        .attr("y1", 0.5 * em)
        .attr("y2", 0.5 * em)
        .attr("stroke", secondaryColor);
      percentPosTest
        .append("text")
        .attr("x", 0.5 * 1.5 * em)
        .attr("y", em / 2)
        .attr("dominant-baseline", "middle")
        .attr("fill", secondaryColor)
        .text("Percent Positive Tests");
    }
  }

  tempLeft.remove();
  tempRight.remove();
}

function drawTooltip(dataObject) {
  var width = mapDiv.clientWidth;
  var mapTooltipWidth = Math.max(500, width * 0.3);
  var mapTooltipHeight = mapTooltipWidth * 0.65 + 30;
  const ttpSVG = ttpDiv
    .append("svg")
    .attr("id", "map-tooltip-svg")
    .attr("class", "tooltip-outer-svg")
    .attr("width", mapTooltipWidth)
    .attr("height", mapTooltipHeight);

  createBarGraph(
    ttpSVG,
    thisData,
    regionData.metadata,
    mapTooltipHeight,
    mapTooltipWidth
  );
}
