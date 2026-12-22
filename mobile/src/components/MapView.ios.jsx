// iOS haritası: Apple Maps (react-native-maps). Android'de MapView.android.jsx (MapLibre) kullanılır.
// Ekranlardaki ortak kullanıma uygun API: MapView (fitToCoordinates / animateToRegion), Marker, Polyline, Polygon.
import React, { forwardRef } from 'react';
import { Pressable } from 'react-native';
import RNMapView, {
  Marker as RNMarker,
  Polyline as RNPolyline,
  Polygon as RNPolygon
} from 'react-native-maps';

const anchorFromProp = (anchor) => {
  if (!anchor) return { x: 0.5, y: 0.5 };
  if (typeof anchor === 'object') return anchor;
  const map = {
    center: { x: 0.5, y: 0.5 },
    top: { x: 0.5, y: 0 },
    bottom: { x: 0.5, y: 1 },
    left: { x: 0, y: 0.5 },
    right: { x: 1, y: 0.5 },
    'top-left': { x: 0, y: 0 },
    'top-right': { x: 1, y: 0 },
    'bottom-left': { x: 0, y: 1 },
    'bottom-right': { x: 1, y: 1 }
  };
  return map[anchor] || { x: 0.5, y: 0.5 };
};

const MapView = forwardRef(function MapView(
  { style, initialRegion, onMapReady, onPress, onRegionChangeComplete, children },
  ref
) {
  return (
    <RNMapView
      ref={ref}
      style={style}
      initialRegion={initialRegion}
      mapType="mutedStandard"
      userInterfaceStyle="dark"
      showsCompass={false}
      showsMyLocationButton={false}
      toolbarEnabled={false}
      onMapReady={onMapReady}
      onPress={onPress}
      onRegionChangeComplete={onRegionChangeComplete}
    >
      {children}
    </RNMapView>
  );
});

export function Marker({ coordinate, anchor, onPress, children }) {
  const lat = Number(coordinate?.latitude);
  const lon = Number(coordinate?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const items = React.Children.toArray(children).filter(Boolean);
  if (!items.length) return null;
  const node = items.length === 1 ? items[0] : <>{items}</>;
  const content = onPress ? (
    <Pressable onPress={() => onPress({ nativeEvent: {} })}>{node}</Pressable>
  ) : (
    node
  );
  return (
    <RNMarker
      coordinate={{ latitude: lat, longitude: lon }}
      anchor={anchorFromProp(anchor)}
      tracksViewChanges={false}
    >
      {content}
    </RNMarker>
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
  const coords = (coordinates || []).filter(
    (c) => Number.isFinite(Number(c?.latitude)) && Number.isFinite(Number(c?.longitude))
  );
  if (coords.length < 2) return null;
  return (
    <RNPolyline
      coordinates={coords}
      strokeColor={strokeColor}
      strokeWidth={strokeWidth}
      lineDashPattern={lineDashPattern}
      lineCap={lineCap}
      lineJoin={lineJoin}
    />
  );
}

export function Polygon({
  coordinates,
  fillColor = 'rgba(0, 0, 0, 0.2)',
  strokeColor = 'rgba(0, 0, 0, 0.2)',
  strokeWidth = 1
}) {
  const coords = (coordinates || []).filter(
    (c) => Number.isFinite(Number(c?.latitude)) && Number.isFinite(Number(c?.longitude))
  );
  if (coords.length < 3) return null;
  return (
    <RNPolygon
      coordinates={coords}
      fillColor={fillColor}
      strokeColor={strokeColor}
      strokeWidth={strokeWidth}
    />
  );
}

export default MapView;
