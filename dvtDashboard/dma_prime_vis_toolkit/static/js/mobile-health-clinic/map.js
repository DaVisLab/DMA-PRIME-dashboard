const {DeckGL, GeoJsonLayer, IconLayer, FlyToInterpolator} = deck;

var mobileHealthClinics = [
]

let dataVersion = 0

// Boundaries are bundled map assets; reuse each successful request across redraws.
const mapBoundaryRequests = new Map();
function getMapBoundary(geographicUnit) {
  if (!mapBoundaryRequests.has(geographicUnit)) {
    const request = d3.json(`/data/map/${geographicUnit}`).catch((error) => {
      mapBoundaryRequests.delete(geographicUnit);
      throw error;
    });
    mapBoundaryRequests.set(geographicUnit, request);
  }
  return mapBoundaryRequests.get(geographicUnit);
}

const deckgl = new DeckGL({
    container: document.getElementById("map-div"),
    mapStyle: 'https://basemaps.cartocdn.com/gl/positron-nolabels-gl-style/style.json',
  initialViewState: {
    longitude: -80.75,
    latitude: 33.8,
    zoom: 7
  },
  controller: true,
  pickingRadius: 10,
});

redraw();

function redraw(highlightIndex=-1) {
  hIndex = highlightIndex == null ? deckgl.layerManager.layers[0].props.highlightedObjectIndex : highlightIndex
  deckgl.setProps({
    layers: [
    new GeoJsonLayer({
      id: 'state_outline',
      pickable: false,
      data: getMapBoundary('state'),
      stroked: true,
      filled: false,
      lineWidthMinPixels: 2,
      getLineWidth: 40,
      getLineColor: [64, 64, 64],
    }),
    new GeoJsonLayer({
      id: 'county_outline',
      pickable: false,
      data: getMapBoundary('county'),
      stroked: true,
      filled: false,
      lineWidthMinPixels: 1,
      getLineWidth: 20,
      getLineColor: [64, 64, 64],
    }),
    new IconLayer({
      id: 'mobile-health-clinic',
      data: d3.json(`/data/mobile-health-clinic-events?data_version=${metadata.data_version}&${parseInt(Math.random()*9999999999)}`).then(data => {
        data.forEach((datum, index) => {
          try {
            data[index].event_date = dayjs.tz(data[index].event_date) 
          } catch (RangeError) {
            console.log(data[index].event_date, "was not able to be parsed")
          }  
        })
        return data
      }),
      iconAtlas: '/data/icon-pack/png',
      iconMapping: '/data/icon-pack/json',
      getPosition: d => {return [+d.site_lon, +d.site_lat]},
      getColor: [255, 0, 0],
      getIcon: d => 'mobile_health_clinic',      
      getSize: getSize,
      highlightedObjectIndex: hIndex,
      highlightColor: [255, 200, 0],
      pickable: true,
      parameters: {
        depthTest: false
      },
      onClick: function(info, event) {redraw(info.index); mobileClinicClick(info.object)},
      updateTriggers: {
        getPosition: {dataVersion}
      },
      
    })
      ]})
    return true
}

function getSize(d) {
  var size = 15
  if (isNaN(+d.site_lon) || isNaN(+d.site_lat)){
    size = 0
  }
  if (mapTimeframeSelector.value !== "all" && currentDate.subtract(1, mapTimeframeSelector.value).isAfter(dayjs.tz(d.event_date))) {
    size = 0
  }

  return size
}
