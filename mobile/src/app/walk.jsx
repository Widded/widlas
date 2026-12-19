import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polygon, Polyline } from 'react-native-maps';
import * as Location from 'expo-location';
import { ChevronLeft, Navigation, MapPin } from 'lucide-react-native';

import { getLineColor } from '../lib/lineColors';
import { bearingDegrees, distanceMeters, relativeArrowDegrees, walkingMinutes } from '../lib/walkGuidance';
import { fetchWalkingPath } from '../services/api';
import { useApp } from '../state/AppContext';
import { mapProvider, mapCustomStyle } from '../lib/mapStyle';
import { colors } from '../theme';

const destinationPoint = (lat, lon, distance, bearingDeg) => {
  const R = 6371000;
  const d = Number(distance) / R;
  const brng = (Number(bearingDeg) * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
  return [(lat2 * 180) / Math.PI, (lon2 * 180) / Math.PI];
};

export default function WalkScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { liveLocation, ensureLocationPermission } = useApp();

  const stop = {
    lat: Number(params.lat),
    lon: Number(params.lon),
    name: String(params.name || 'Durak')
  };
  const lineCode = String(params.line || '');
  const lineColor = String(params.color || getLineColor(lineCode));
  const walkMode = params.mode === 'walk';
  const validStop = Number.isFinite(stop.lat) && Number.isFinite(stop.lon);

  const [position, setPosition] = useState(
    liveLocation ? { lat: liveLocation.lat, lon: liveLocation.lon, heading: null } : null
  );
  const [error, setError] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const [compassHeading, setCompassHeading] = useState(null);
  const [walkPath, setWalkPath] = useState([]);
  const mapRef = useRef(null);
  const fittedRef = useRef(false);
  const routeOriginRef = useRef(null);
  const requestIdRef = useRef(0);

  const walkPathCoords = useMemo(
    () => walkPath.map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
    [walkPath]
  );

  const fitBoth = useCallback(
    (pos) => {
      if (!mapReady || !mapRef.current || !pos || !validStop) return;
      mapRef.current.fitToCoordinates(
        walkPathCoords.length > 1
          ? walkPathCoords
          : [
              { latitude: pos.lat, longitude: pos.lon },
              { latitude: stop.lat, longitude: stop.lon }
            ],
        {
          edgePadding: { top: 90, right: 50, bottom: 260, left: 50 },
          animated: !fittedRef.current
        }
      );
      fittedRef.current = true;
    },
    [mapReady, stop.lat, stop.lon, validStop, walkPathCoords]
  );

  useEffect(() => {
    if (!validStop) return undefined;
    let sub = null;
    let cancelled = false;

    (async () => {
      try {
        const allowed = await ensureLocationPermission();
        if (!allowed) {
          if (!cancelled) setError('Konum izni verilmedi.');
          return;
        }
        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            distanceInterval: 2,
            timeInterval: 1500
          },
          (loc) => {
            if (cancelled) return;
            const heading = Number.isFinite(loc.coords.heading) && loc.coords.heading >= 0
              ? loc.coords.heading
              : null;
            setPosition({
              lat: loc.coords.latitude,
              lon: loc.coords.longitude,
              heading
            });
            setError('');
          }
        );
      } catch {
        if (!cancelled) setError('Konum alınamadı.');
      }
    })();

    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [validStop, ensureLocationPermission]);

  useEffect(() => {
    if (position) fitBoth(position);
  }, [position, fitBoth]);

  // Pusula: ok, telefonun baktığı yöne göre dönsün
  useEffect(() => {
    let cancelled = false;
    let sub = null;
    Location.watchHeadingAsync((h) => {
      if (cancelled) return;
      const value = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      if (Number.isFinite(value) && value >= 0) setCompassHeading(value);
    })
      .then((subscription) => {
        if (cancelled) subscription.remove();
        else sub = subscription;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  // Yürüyüş rotası: sokakları takip eden Mapbox yaya güzergâhı (35 m'de bir güncellenir).
  useEffect(() => {
    if (!position || !validStop) return;
    const last = routeOriginRef.current;
    if (last && distanceMeters(position, last) < 35) return;
    routeOriginRef.current = { lat: position.lat, lon: position.lon };
    const id = ++requestIdRef.current;
    fetchWalkingPath(position.lat, position.lon, stop.lat, stop.lon)
      .then((points) => {
        if (id === requestIdRef.current && Array.isArray(points) && points.length > 1) {
          setWalkPath(points);
        }
      })
      .catch(() => {});
  }, [position, validStop, stop.lat, stop.lon]);

  const distance = position ? distanceMeters(position, stop) : null;
  const bearing = position ? bearingDegrees(position, stop) : null;
  const heading = compassHeading ?? position?.heading ?? NaN;
  const arrow = position ? relativeArrowDegrees(bearing, heading) : 0;
  const arrived = distance != null && distance < 25;

  // Konum noktasından cihazın baktığı yöne doğru yön konisi.
  const coneCoords = useMemo(() => {
    if (!position) return [];
    const direction = Number.isFinite(heading) ? heading : Number.isFinite(bearing) ? bearing : 0;
    const points = [{ latitude: position.lat, longitude: position.lon }];
    const spread = 30;
    const steps = 8;
    for (let i = 0; i <= steps; i += 1) {
      const angle = direction - spread + (2 * spread * i) / steps;
      const [lat, lon] = destinationPoint(position.lat, position.lon, 32, angle);
      points.push({ latitude: lat, longitude: lon });
    }
    return points;
  }, [position, heading, bearing]);

  return (
    <View style={styles.root}>
      {validStop && (
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          initialRegion={{
            latitude: stop.lat,
            longitude: stop.lon,
            latitudeDelta: 0.02,
            longitudeDelta: 0.02
          }}
          provider={mapProvider}
          customMapStyle={mapCustomStyle}
          userInterfaceStyle="dark"
          showsCompass={false}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          onMapReady={() => setMapReady(true)}
        >
          {position && (
            <>
              {coneCoords.length > 2 && (
                <Polygon
                  coordinates={coneCoords}
                  fillColor="rgba(96, 165, 250, 0.22)"
                  strokeColor="rgba(96, 165, 250, 0.2)"
                  strokeWidth={1}
                />
              )}
              {walkPathCoords.length > 1 && (
                <>
                  <Polyline
                    coordinates={walkPathCoords}
                    strokeColor="rgba(15, 23, 42, 0.85)"
                    strokeWidth={7}
                    lineCap="round"
                    lineJoin="round"
                  />
                  <Polyline
                    coordinates={walkPathCoords}
                    strokeColor={lineColor}
                    strokeWidth={4}
                    lineCap="round"
                    lineJoin="round"
                  />
                </>
              )}
              <Marker
                coordinate={{ latitude: position.lat, longitude: position.lon }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View style={styles.userPuck}>
                  <View style={styles.userPuckInner} />
                </View>
              </Marker>
            </>
          )}
          <Marker
            coordinate={{ latitude: stop.lat, longitude: stop.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={[styles.stopDot, { borderColor: lineColor }]}>
              <MapPin size={13} color={colors.text} />
            </View>
          </Marker>
        </MapView>
      )}

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <ChevronLeft size={20} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.eyebrow}>{walkMode ? 'YÜRÜYEREK GİT' : 'DURAĞA YÜRÜ'}</Text>
          <Text style={styles.topTitle} numberOfLines={1}>
            {lineCode ? `${lineCode} · ` : ''}
            {stop.name}
          </Text>
        </View>
      </View>

      <View style={[styles.card, { paddingBottom: insets.bottom + 18 }]}>
        {!validStop ? (
          <Text style={styles.errorText}>Durak bilgisi geçersiz.</Text>
        ) : error ? (
          <>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.helper}>Konum izni olmadan yürüyüş rehberi çalışmaz.</Text>
          </>
        ) : !position ? (
          <Text style={styles.helper}>Konum alınıyor…</Text>
        ) : (
          <>
            <View style={styles.row}>
              <View style={[styles.arrowCircle, arrived && { backgroundColor: colors.text }]}>
                <Navigation
                  size={22}
                  color={arrived ? colors.bg : colors.text}
                  style={{ transform: [{ rotate: `${arrow}deg` }] }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.distance}>
                  {arrived
                    ? walkMode
                      ? 'Hedefe ulaştın'
                      : 'Durağa ulaştın'
                    : `${Math.round(distance)} m`}
                </Text>
                <Text style={styles.sub}>
                  {arrived
                    ? walkMode
                      ? 'Varış noktasındasın.'
                      : 'Otobüsü bekleyebilirsin.'
                    : `~${walkingMinutes(distance)} dk yürüme · ${stop.name}`}
                </Text>
              </View>
              <Pressable
                style={styles.recenterBtn}
                onPress={() => {
                  fittedRef.current = false;
                  fitBoth(position);
                }}
              >
                <Navigation size={16} color={colors.muted} />
              </Pressable>
            </View>
            {!arrived && (
              <Text style={styles.hint}>
                Ok yönünde yürü; harita konumunla birlikte güncellenir.
              </Text>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(17, 21, 27, 0.94)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  eyebrow: { color: colors.dim, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.6 },
  topTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  card: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
    padding: 16,
    borderRadius: 20,
    backgroundColor: 'rgba(13, 16, 22, 0.97)',
    borderWidth: 1,
    borderColor: colors.border
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrowCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  distance: { color: colors.text, fontSize: 22, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  recenterBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  hint: { color: colors.dim, fontSize: 11, marginTop: 12 },
  helper: { color: colors.muted, fontSize: 12.5 },
  errorText: { color: '#F87171', fontSize: 13, fontWeight: '600' },
  userPuck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(96,165,250,0.22)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  userPuckInner: {
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.surface
  },
  stopDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
