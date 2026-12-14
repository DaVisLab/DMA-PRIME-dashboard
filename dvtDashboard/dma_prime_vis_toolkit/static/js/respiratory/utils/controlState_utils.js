export function getSelectValue(element) {
  return element?.value || element?.getAttribute("value") || "";
}

export function getCurrentControlState({
  diseaseEl,
  geographicUnitEl,
  populationEl,
  outcomeEl,
}) {
  return {
    disease: getSelectValue(diseaseEl),
    geographicUnit: getSelectValue(geographicUnitEl),
    population: getSelectValue(populationEl),
    outcomeVariable: getSelectValue(outcomeEl),
  };
}

export function getControlStateKey(state) {
  return [
    state.disease,
    state.geographicUnit,
    state.population,
    state.outcomeVariable,
  ].join("|");
}

export function chooseAvailableValue(values, currentValue, preferredValues = []) {
  const preferredValue = preferredValues.find((value) => values.includes(value));

  if (preferredValue) return preferredValue;
  if (values.includes(currentValue)) return currentValue;

  return values[0] || "";
}

function uniqueValues(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

const GEOGRAPHIC_UNIT_DISPLAY_ORDER = [
  "state", "region", "hsa", "county", "facility",
];
const INFLUENZA_HSA_OUTCOME = "%_influenza-attributable_ed_visits";

export function sortGeographicUnitOptions(selectEl) {
  if (!selectEl) return;

  const options = Array.from(selectEl.querySelectorAll("sl-option")).filter(
    (option) => option.parentElement === selectEl,
  );
  const fallbackIndexStart = GEOGRAPHIC_UNIT_DISPLAY_ORDER.length;

  options
    .map((option, index) => ({
      option,
      index,
      orderIndex: GEOGRAPHIC_UNIT_DISPLAY_ORDER.indexOf(getSelectValue(option)),
    }))
    .sort((a, b) => {
      const aOrder =
        a.orderIndex === -1 ? fallbackIndexStart + a.index : a.orderIndex;
      const bOrder =
        b.orderIndex === -1 ? fallbackIndexStart + b.index : b.orderIndex;

      return aOrder - bOrder;
    })
    .forEach(({ option }) => selectEl.appendChild(option));
}

export function getAvailableGeographicUnits(metadata, disease) {
  const values = Object.keys(metadata.available_models?.[disease] ?? {});

  if (disease === "respiratory_diseases") {
    return uniqueValues([...values, "state", "facility", "region"]);
  }

  return values;
}

export function getAvailablePopulations(metadata, disease, geographicUnit) {
  const values = Object.keys(
    metadata.available_models?.[disease]?.[geographicUnit] ?? {},
  );

  if (disease === "respiratory_diseases") {
    if (geographicUnit === "state" || geographicUnit === "region") {
      return uniqueValues([...values, "general_population"]);
    }

    if (geographicUnit === "facility") {
      return uniqueValues([...values, "health_system"]);
    }
  }

  return values;
}

export function getAvailableOutcomeVariables(
  metadata,
  disease,
  geographicUnit,
  population,
) {
  const values =
    metadata.available_models?.[disease]?.[geographicUnit]?.[population] ?? [];

  if (disease === "respiratory_diseases") {
    if (
      (geographicUnit === "state" || geographicUnit === "region") &&
      population === "general_population"
    ) {
      return uniqueValues([...values, "inpatient_hospitalizations"]);
    }

    if (geographicUnit === "facility" && population === "health_system") {
      return uniqueValues([...values, "all_encounters"]);
    }
  }

  return values;
}

function setOptionVisibility(selectEl, visibleValues) {
  const visibleValueSet = new Set(visibleValues);

  selectEl.querySelectorAll("sl-option").forEach((option) => {
    const optionValue = getSelectValue(option);
    option.style.display = visibleValueSet.has(optionValue) ? "" : "none";
  });
}

function showAllOptions(selectEl) {
  selectEl.querySelectorAll("sl-option").forEach((option) => {
    option.style.display = "";
  });
}

export function applyRespiratoryOptionRestrictions({
  diseaseEl,
  geographicUnitEl,
  populationEl,
  outcomeEl,
}) {
  if (!diseaseEl || !geographicUnitEl || !populationEl || !outcomeEl) {
    return;
  }

  const disease = getSelectValue(diseaseEl);
  const geographicUnit = getSelectValue(geographicUnitEl);
  const population = getSelectValue(populationEl);
  const outcomeVariable = getSelectValue(outcomeEl);

  showAllOptions(diseaseEl);
  showAllOptions(geographicUnitEl);
  showAllOptions(populationEl);
  showAllOptions(outcomeEl);

  Array.from(document.getElementsByClassName("facility-option-container")).forEach(
    (element) => {
      element.style.display = geographicUnit === "facility" ? "" : "none";
    },
  );

  if (disease === "respiratory_diseases") {
    const isFacility = geographicUnit === "facility";

    setOptionVisibility(geographicUnitEl, ["state", "facility", "region"]);
    sortGeographicUnitOptions(geographicUnitEl);
    setOptionVisibility(
      populationEl,
      isFacility ? ["health_system"] : ["general_population"],
    );
    setOptionVisibility(
      outcomeEl,
      isFacility ? ["all_encounters"] : ["inpatient_hospitalizations"],
    );
    return;
  }

  setOptionVisibility(populationEl, ["general_population"]);

  const visibleGeographicUnits =
    disease === "influenza"
      ? ["state", "region", "hsa"]
      : population === "general_population" &&
          outcomeVariable === "inpatient_hospitalizations"
        ? ["state", "region"]
        : ["state"];
  setOptionVisibility(geographicUnitEl, visibleGeographicUnits);
  sortGeographicUnitOptions(geographicUnitEl);

  outcomeEl.querySelectorAll("sl-option").forEach((option) => {
    if (getSelectValue(option) === "all_hospitalizations") {
      option.style.display = "none";
    }
  });
}

export function resolveRespiratoryControlState(metadata, currentState) {
  const disease = currentState.disease || "";
  const availableGeographicUnits = getAvailableGeographicUnits(
    metadata,
    disease,
  );
  const preferredGeographicUnits =
    disease === "respiratory_diseases"
      ? currentState.geographicUnit === "state"
        ? ["state", "facility", "region"]
        : currentState.geographicUnit === "region"
          ? ["region", "facility", "state"]
          : ["facility", "region", "state"]
      : currentState.geographicUnit === "facility"
        ? ["state", "region"]
        : [];

  let geographicUnit = chooseAvailableValue(
    availableGeographicUnits,
    currentState.geographicUnit,
    preferredGeographicUnits,
  );

  let availablePopulations = getAvailablePopulations(
    metadata,
    disease,
    geographicUnit,
  );
  const preferredPopulations =
    disease === "respiratory_diseases"
      ? geographicUnit === "facility"
        ? ["health_system"]
        : ["general_population"]
      : ["general_population"];
  let population = chooseAvailableValue(
    availablePopulations,
    currentState.population,
    preferredPopulations,
  );

  let availableOutcomeVariables = getAvailableOutcomeVariables(
    metadata,
    disease,
    geographicUnit,
    population,
  );
  const preferredOutcomeVariables =
    disease === "influenza" && geographicUnit === "hsa"
      ? [INFLUENZA_HSA_OUTCOME]
      : disease === "respiratory_diseases"
        ? geographicUnit === "facility"
          ? ["all_encounters"]
          : ["inpatient_hospitalizations"]
        : ["inpatient_hospitalizations", "positive_tests"];
  let outcomeVariable =
    !(disease === "influenza" && geographicUnit === "hsa") &&
    availableOutcomeVariables.includes(currentState.outcomeVariable) &&
    currentState.outcomeVariable !== "all_hospitalizations"
      ? currentState.outcomeVariable
      : chooseAvailableValue(
          availableOutcomeVariables,
          currentState.outcomeVariable,
          preferredOutcomeVariables,
        );

  if (
    disease !== "respiratory_diseases" &&
    geographicUnit !== "state" &&
    !(
      disease === "influenza" &&
      geographicUnit === "hsa" &&
      outcomeVariable === INFLUENZA_HSA_OUTCOME
    ) &&
    outcomeVariable !== "inpatient_hospitalizations" &&
    availableGeographicUnits.includes("state")
  ) {
    geographicUnit = "state";
    availablePopulations = getAvailablePopulations(
      metadata,
      disease,
      geographicUnit,
    );
    population = chooseAvailableValue(
      availablePopulations,
      population,
      preferredPopulations,
    );
    availableOutcomeVariables = getAvailableOutcomeVariables(
      metadata,
      disease,
      geographicUnit,
      population,
    );
    outcomeVariable =
      availableOutcomeVariables.includes(outcomeVariable) &&
      outcomeVariable !== "all_hospitalizations"
        ? outcomeVariable
        : chooseAvailableValue(
            availableOutcomeVariables,
            outcomeVariable,
            preferredOutcomeVariables,
          );
  }

  return {
    disease,
    geographicUnit,
    population,
    outcomeVariable,
    availableGeographicUnits,
    availablePopulations,
    availableOutcomeVariables,
  };
}

export function isAvailableControlState(metadata, state) {
  return getAvailableOutcomeVariables(
    metadata,
    state.disease,
    state.geographicUnit,
    state.population,
  ).includes(state.outcomeVariable);
}

export function normalizeModelOutcome(outcomeVariable) {
  return outcomeVariable === "%_influenza-attributable_ed_visits"
    ? "attributable_ed_visits"
    : outcomeVariable;
}

export function getRespiratoryModelDataSrc({
  metadata,
  disease,
  geographicUnit,
  population,
  outcomeVariable,
  location,
  dataVersion,
}) {
  if (!location || !isAvailableControlState(metadata, {
    disease,
    geographicUnit,
    population,
    outcomeVariable,
  })) {
    return "";
  }

  const pathParts = [
    disease,
    geographicUnit,
    population,
    normalizeModelOutcome(outcomeVariable),
    location,
    dataVersion,
  ].map((value) => encodeURIComponent(String(value ?? "")));

  return `/data/respiratory/model/${pathParts.join("/")}`;
}

export function titleCaseWords(str) {
  return String(str)
    .toLowerCase()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function getLocationsForGeographicUnit(metadata, geographicUnit) {
  if (geographicUnit === "state") {
    return ["SC"];
  }

  return Array.from(metadata[geographicUnit] ?? [])
    .sort()
    .map(titleCaseWords);
}
