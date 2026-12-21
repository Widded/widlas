// MapLibre tabanlı açık kaynak harita sarmalayıcısı.
// Ekranlardaki eski react-native-maps kullanımına yakın bir API sunar:
// MapView (fitToCoordinates / animateToRegion), Marker, Polyline, Polygon.
import React, {
  forwardRef,
  useCallback,
  useId,
  useImperativeHandle,
  useMemo,
  useRef
} from 'react';
import { Dimensions, Pressable, View } from 'react-native';
import {
  Map,
  Camera,
  Marker as MLMarker,
  GeoJSONSource,
  Layer
} from '@maplibre/maplibre-react-native';

import mapStyle from '../lib/openMapStyle.json';

const zoomForDelta = (latDelta, lat) => {
  const delta = Number(latDelta);
  if (!Number.isFinite(delta) || delta <= 0) return 12;
  const height = Dimensions.get('window').height || 800;
  const cos = Math.cos(((Number(lat) || 41.67) * Math.PI) / 180);
  const zoom = Math.log2((height * 360 * cos) / (256 * delta));
  return Math.max(8, Math.min(19, zoom));
};

const anchorToML = (anchor) => {
  if (typeof anchor === 'string') return anchor;
  if (!anchor) return 'center';
  const { x = 0.5, y = 0.5 } = anchor;
  if (Math.abs(x - 0.5) < 0.01) {
    if (Math.abs(y - 0.5) < 0.01) return 'center';
    if (y >= 0.99) return 'bottom';
    if (y <= 0.01) return 'top';
  } else if (Math.abs(y - 0.5) < 0.01) {
    if (x <= 0.01) return 'left';
    if (x >= 0.99) return 'right';
  }
  return 'center';
};

const cleanId = (raw, prefix) => `${prefix}-${String(raw).replace(/[^a-zA-Z0-9]/g, '')}`;

const MapView = forwardRef(function MapView(
  { style, initialRegion, onPress, onRegionChangeComplete, onMapReady, children },
  ref
) {
  const cameraRef = useRef(null);
  const readyRef = useRef(false);

  useImperativeHandle(
    ref,
    () => ({
      fitToCoordinates(coords, opts = {}) {
        if (!cameraRef.current || !Array.isArray(coords) || !coords.length) return;
        let west = Infinity;
        let south = Infinity;
        let east = -Infinity;
        let north = -Infinity;
        for (const c of coords) {
          const lat = Number(c?.latitude);
          const lon = Number(c?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          if (lon < west) west = lon;
          if (lon > east) east = lon;
          if (lat < south) south = lat;
          if (lat > north) north = lat;
        }
        if (!Number.isFinite(west) || !Number.isFinite(south)) return;
        if (east - west < 0.0006) {
          west -= 0.0005;
          east += 0.0005;
        }
        if (north - south < 0.0006) {
          south -= 0.0005;
          north += 0.0005;
        }
        const pad = opts.edgePadding || {};
        const padding = {
          top: Math.max(0, Number(pad.top) || 0),
          right: Math.max(0, Number(pad.right) || 0),
          bottom: Math.max(0, Number(pad.bottom) || 0),
          left: Math.max(0, Number(pad.left) || 0)
        };
        cameraRef.current.fitBounds([west, south, east, north], {
          padding,
          duration: opts.animated === false ? 0 : 350
        });
      },
      animateToRegion(region, duration = 350) {
        if (!cameraRef.current || !region) return;
        const lat = Number(region.latitude);
        const lon = Number(region.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        cameraRef.current.easeTo({
          center: [lon, lat],
          zoom: zoomForDelta(region.latitudeDelta, lat),
          duration
        });
      }
    }),
    []
  );

  const initialViewState = useMemo(() => {
    const r = initialRegion || { latitude: 41.6771, longitude: 26.5557, latitudeDelta: 0.075 };
    return {
      center: [Number(r.longitude), Number(r.latitude)],
      zoom: zoomForDelta(r.latitudeDelta, r.latitude)
    };
  }, []);

  const handlePress = useCallback(
    (event) => {
      const ll = event?.nativeEvent?.lngLat;
      if (!ll) return;
      onPress?.({
        nativeEvent: { coordinate: { latitude: ll[1], longitude: ll[0] } }
      });
    },
    [onPress]
  );

  const handleRegionDidChange = useCallback(
    (event) => {
      const ev = event?.nativeEvent;
      const bounds = ev?.bounds;
      if (!bounds || !ev?.center) return;
      onRegionChangeComplete?.({
        latitude: ev.center[1],
        longitude: ev.center[0],
        latitudeDelta: bounds[3] - bounds[1],
        longitudeDelta: bounds[2] - bounds[0]
      });
    },
    [onRegionChangeComplete]
  );

  const handleStyleLoaded = useCallback(() => {
    if (readyRef.current) return;
    readyRef.current = true;
    onMapReady?.();
  }, [onMapReady]);

  return (
    <Map
      style={style}
      mapStyle={mapStyle}
      logo={false}
      attribution
      attributionPosition={{ bottom: 8, left: 8 }}
      compass={false}
      onPress={handlePress}
      onRegionDidChange={handleRegionDidChange}
      onDidFinishLoadingStyle={handleStyleLoaded}
    >
      <Camera
        ref={cameraRef}
        initialViewState={initialViewState}
        minZoom={8}
        maxZoom={19}
      />
      {children}
    </Map>
  );
});

export function Marker({ coordinate, anchor, offset, onPress, children }) {
  const lat = Number(coordinate?.latitude);
  const lon = Number(coordinate?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const items = React.Children.toArray(children).filter(Boolean);
  if (!items.length) return null;
  const node = items.length === 1 ? items[0] : <View>{items}</View>;
  const content = onPress ? (
    <Pressable onPress={() => onPress({ nativeEvent: {} })}>{node}</Pressable>
  ) : (
    node
  );
  return (
    <MLMarker
      lngLat={[lon, lat]}
      anchor={anchorToML(anchor)}
      offset={offset}
    >
      {content}
    </MLMarker>
  );
}

export function Polyline({
  coordinates,
  strokeColor = '#000000',
  strokeWidth = 3,
  lineDashPattern,
  lineCap = 'round',
  lineJoin = 'round'
}) {
  const rawId = useId();
  const sourceId = useMemo(() => cleanId(rawId, 'line'), [rawId]);
  const data = useMemo(() => {
    const coords = (coordinates || [])
      .map((c) => [Number(c?.longitude), Number(c?.latitude)])
      .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat));
    if (coords.length < 2) return null;
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: coords }
    };
  }, [coordinates]);
  if (!data) return null;
  const paint = {
    'line-color': strokeColor,
    'line-width': strokeWidth
  };
  if (Array.isArray(lineDashPattern) && lineDashPattern.length) {
    paint['line-dasharray'] = lineDashPattern;
  }
  return (
    <GeoJSONSource id={sourceId} data={data}>
      <Layer
        id={`${sourceId}-stroke`}
        type="line"
        source={sourceId}
        paint={paint}
        layout={{ 'line-cap': lineCap, 'line-join': lineJoin }}
      />
    </GeoJSONSource>
  );
}

export function Polygon({
  coordinates,
  fillColor = 'rgba(0, 0, 0, 0.2)',
  strokeColor = 'rgba(0, 0, 0, 0.2)',
  strokeWidth = 1
}) {
  const rawId = useId();
  const sourceId = useMemo(() => cleanId(rawId, 'poly'), [rawId]);
  const data = useMemo(() => {
    const ring = (coordinates || [])
      .map((c) => [Number(c?.longitude), Number(c?.latitude)])
      .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat));
    if (ring.length < 3) return null;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [ring] }
    };
  }, [coordinates]);
  if (!data) return null;
  return (
    <GeoJSONSource id={sourceId} data={data}>
      <Layer
        id={`${sourceId}-fill`}
        type="fill"
        source={sourceId}
        paint={{ 'fill-color': fillColor }}
      />
      <Layer
        id={`${sourceId}-stroke`}
        type="line"
        source={sourceId}
        paint={{ 'line-color': strokeColor, 'line-width': strokeWidth }}
      />
    </GeoJSONSource>
  );
}

export default MapView;
