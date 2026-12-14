import { getNearestDateIndex } from "./utils/time_utils.js";

export const unitHeight = 40;
export function highlightSmallMultipleUnit(smallMultipleID) {
  let selection = d3.select(smallMultipleID);

  deHighlightSmallMultipleUnit();

  if (!selection.empty()) {
    let container = selection.node().parentNode;
    container.scrollIntoView({ behavior: "instant", block: "start" });

    selection.style("box-shadow", "0 0.2rem 0.2rem #F56600");

    selection
      .select("text")
      .style("font-weight", "bold")
      .style("fill", "#F56600");
  }
}

export function deHighlightSmallMultipleUnit() {
  d3.selectAll(".small-multiple-unit").style("box-shadow", "none");
  d3.selectAll(".small-multiple-unit")
    .select("text")
    .style("font-weight", "normal")
    .style("fill", "black");
}

export const pin_icon_path =
  "M9.828.722a.5.5 0 0 1 .354.146l4.95 4.95a.5.5 0 0 1 0 .707c-.48.48-1.072.588-1.503.588-.177 0-.335-.018-.46-.039l-3.134 3.134a5.927 5.927 0 0 1 .16 1.013c.046.702-.032 1.687-.72 2.375a.5.5 0 0 1-.707 0l-2.829-2.828-3.182 3.182c-.195.195-1.219.902-1.414.707-.195-.195.512-1.22.707-1.414l3.182-3.182-2.828-2.829a.5.5 0 0 1 0-.707c.688-.688 1.673-.767 2.375-.72a5.922 5.922 0 0 1 1.013.16l3.134-3.133a2.772 2.772 0 0 1-.04-.461c0-.43.108-1.022.589-1.503a.5.5 0 0 1 .353-.146zm.122 2.112v-.002.002zm0-.002v.002a.5.5 0 0 1-.122.51L6.293 6.878a.5.5 0 0 1-.511.12H5.78l-.014-.004a4.507 4.507 0 0 0-.288-.076 4.922 4.922 0 0 0-.765-.116c-.422-.028-.836.008-1.175.15l5.51 5.509c.141-.34.177-.753.149-1.175a4.924 4.924 0 0 0-.192-1.054l-.004-.013v-.001a.5.5 0 0 1 .12-.512l3.536-3.535a.5.5 0 0 1 .532-.115l.096.022c.087.017.208.034.344.034.114 0 .23-.011.343-.04L9.927 2.028c-.029.113-.04.23-.04.343a1.779 1.779 0 0 0 .062.46z";

export function getCombinedBBox(...nodes) {
  // nodes: array of D3 selections or DOM/SVG nodes
  const bboxes = nodes.map((n) => (n.node ? n.node().getBBox() : n.getBBox()));

  const minX = Math.min(...bboxes.map((b) => b.x));
  const maxX = Math.max(...bboxes.map((b) => b.x + b.width));
  const minY = Math.min(...bboxes.map((b) => b.y));
  const maxY = Math.max(...bboxes.map((b) => b.y + b.height));

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function moveSmallMultipleUnitToROI(smallMultipleROI, featureID) {
  const key = featureID.replaceAll(" ", "-");

  // 1) Original wrapper div (DOM node)
  const originalWrapper = smallMultipleROI.node().parentNode;

  // 2) Clone wrapper + its children (deep clone)
  const clonedWrapper = originalWrapper.cloneNode(true);

  // Mark clone so we can distinguish it from the original
  clonedWrapper.classList.add("roi-clone");

  // 3) Optionally give the cloned SVG a new id
  d3.select(clonedWrapper)
    .select("svg")
    .attr("id", `cloned-small-multiple-${key}`);

  // 4) Append cloned block into ROI container
  const roiContainer = document.getElementById(
    "respiratory-smallMultiples-region-of-interest"
  );
  roiContainer.appendChild(clonedWrapper);

  // 5) Now: access ORIGINAL vs CLONE separately

  // Original: inside the main container, NOT a clone
  const originalSelection = d3.select(`#small-multiple-${key}`);

  // Clone: inside the ROI container, has .roi-clone
  const cloneSelection = d3.select(`#cloned-small-multiple-${key}`);

  originalSelection.select(".pin-feature").attr("stroke", "red");
  cloneSelection
    .on("mouseover", () => {
      originalSelection.node().dispatchEvent(new MouseEvent("mouseover"));
    })
    .on("mouseout", () => {
      originalSelection.node().dispatchEvent(new MouseEvent("mouseout"));
    }); // disable hover effect on clone
  cloneSelection.select(".pin-feature").attr("stroke", "red");

  cloneSelection.select(".pin-button").on("click", function () {
    // resetSmallMultipleUnitPosition(featureID);
    originalSelection
      .select(".pin-button")
      .node()
      .dispatchEvent(new MouseEvent("click"));
  });

  let numberOfChildren = roiContainer.childElementCount;
  document.getElementById(
    "respiratory-smallMultiples-container"
  ).style.height = `calc(82% - ${numberOfChildren * unitHeight}px)`;
}

export function resetSmallMultipleUnitPosition(featureID) {
  const key = featureID.replaceAll(" ", "-");

  // Remove the cloned element from ROI container
  const roiContainer = document.getElementById(
    "respiratory-smallMultiples-region-of-interest"
  );
  const clonedElement = document.querySelector(`#cloned-small-multiple-${key}`);
  if (clonedElement) {
    roiContainer.removeChild(clonedElement.parentNode);
  }

  // Reset original element
  const originalSelection = d3.select(`#small-multiple-${key}`);
  originalSelection.select(".pin-feature").attr("stroke", "gray");
  originalSelection.attr("isROI", "false");

  let numberOfChildren = roiContainer.childElementCount;
  document.getElementById(
    "respiratory-smallMultiples-container"
  ).style.height = `calc(82% - ${numberOfChildren * unitHeight}px)`;
}

export function returnSortedData(dataBySpace) {
  if (!Array.isArray(dataBySpace)) return dataBySpace;

  const listOrder = document.getElementById("sortSelecter")?.value || "";
  const selectedValueType =
    document.getElementById("map-type-switch")?.value || "count";
  const selectedDate =
    window.respiratoryAnimationDate ||
    window.respiratoryTimelineCurrentDate ||
    window.currentDate;
  const comparisonOffset = selectedValueType === "percentDifference" ? 1 : 4;
  const sortableValue = (data) => {
    const values = data?.valueSeriesByType?.[selectedValueType] || data?.data;
    if (!Array.isArray(values) || !values.length) return null;

    const index = getNearestDateIndex(data?.dates, selectedDate);
    const value = values[index];
    return Number.isFinite(value) ? value : null;
  };
  const sortableChangeValue = (data) => {
    const values = data?.valueSeriesByType?.[selectedValueType] || data?.data;
    if (!Array.isArray(values) || !values.length) return null;

    const index = getNearestDateIndex(data?.dates, selectedDate);
    const currentValue = values[index];
    const previousValue = values[index - comparisonOffset];

    if (!Number.isFinite(currentValue) || !Number.isFinite(previousValue)) {
      return null;
    }

    if (selectedValueType === "count") {
      if (previousValue === 0) return null;
      return ((currentValue - previousValue) / Math.abs(previousValue)) * 100;
    }

    return currentValue - previousValue;
  };
  const sortByCachedValue = (getValue, direction) => {
    const sortValues = new Map(
      dataBySpace.map((data) => [data, getValue(data)])
    );

    dataBySpace.sort((a, b) => {
      const aValue = sortValues.get(a);
      const bValue = sortValues.get(b);
      const aHasValue = Number.isFinite(aValue);
      const bHasValue = Number.isFinite(bValue);

      if (!aHasValue && !bHasValue) return a.name.localeCompare(b.name);
      if (!aHasValue) return 1;
      if (!bHasValue) return -1;

      return direction === "desc" ? bValue - aValue : aValue - bValue;
    });

    return dataBySpace;
  };

  if (listOrder === "alphabetical-high") {
    dataBySpace.sort((a, b) => {
      return b.name.localeCompare(a.name);
    });
    return dataBySpace;
  }
  if (listOrder === "alphabetical-low") {
    dataBySpace.sort((a, b) => {
      return a.name.localeCompare(b.name);
    });
    return dataBySpace;
  }
  if (listOrder === "value-high") {
    return sortByCachedValue(sortableValue, "desc");
  }
  if (listOrder === "value-low") {
    return sortByCachedValue(sortableValue, "asc");
  }
  if (listOrder === "change-high") {
    return sortByCachedValue(sortableChangeValue, "desc");
  }
  if (listOrder === "change-low") {
    return sortByCachedValue(sortableChangeValue, "asc");
  }

  return dataBySpace;
}

export function returnFilteredDataByName(dataBySpace) {
  const filterText = document.getElementById("filterInput").value.toLowerCase();

  if (filterText === "") {
    return dataBySpace;
  } else {
    const filteredData = dataBySpace.filter(
      (d) => d.name.toLowerCase().indexOf(filterText) == 0
    );
    return filteredData;
  }
}
