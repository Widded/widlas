import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import * as Location from 'expo-location';
import {
  ArrowUp,
  Bus,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  LocateFixed,
  Navigation
} from 'lucide-react-native';

import HeadingCone from '../components/HeadingCone';
import { getLineColor, getLineInk } from '../lib/lineColors';
import {
  bearingDegrees,
  distanceMeters,
  relativeArrowDegrees,
  walkingMinutes
} from '../lib/walkGuidance';
import { addMinutes, fmtClock } from '../lib/routeDisplay';
import { fetchWalkingRoute } from '../services/api';
import { getNearestBus } from '../services/kentkart';
import useCompassHeading from '../hooks/useCompassHeading';
import { useApp } from '../state/AppContext';
import { mapProvider, mapCustomStyle, mapType } from '../lib/mapStyle';

const BG = '#0F1413';
const CARD = '#1B2120';
const INNER = '#222726';
const TEXT = '#E6ECE9';
const SUB = '#BCC9C6';
const MUTED = '#8C9D9D';
const MINT = '#5EEAD4';
const DEST = '#F43F5E';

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
  const [mapDelta, setMapDelta] = useState(0.015);
  const [walkPath, setWalkPath] = useState([]);
  const [walkSteps, setWalkSteps] = useState([]);
  const [departIn, setDepartIn] = useState(null);
  const [clock, setClock] = useState(() => new Date());
  const compassHeading = useCompassHeading();
  const mapRef = useRef(null);
  const fittedRef = useRef(false);
  const autoFitDoneRef = useRef(false);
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
          edgePadding: {
            top: insets.top + 150,
            right: 50,
            bottom: insets.bottom + 220,
            left: 50
          },
          animated: !fittedRef.current
        }
      );
      fittedRef.current = true;
    },
    [insets.bottom, insets.top, mapReady, stop.lat, stop.lon, validStop, walkPathCoords]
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

  // Harita yalnızca ilk yürüyüş rotası gelince bir kez sığdırılır; sonraki konum
  // güncellemeleri kullanıcı haritayı kaydırmışsa onu geri çekmez.
  useEffect(() => {
    if (autoFitDoneRef.current || !position || walkPathCoords.length < 2) return;
    autoFitDoneRef.current = true;
    fittedRef.current = false;
    fitBoth(position);
  }, [position, walkPathCoords, fitBoth]);

  // Yürüyüş rotası: sokakları takip eden Mapbox yaya güzergâhı + manevra adımları (35 m'de bir güncellenir).
  useEffect(() => {
    if (!position || !validStop) return;
    const last = routeOriginRef.current;
    if (last && distanceMeters(position, last) < 35) return;
    routeOriginRef.current = { lat: position.lat, lon: position.lon };
    const id = ++requestIdRef.current;
    fetchWalkingRoute(position.lat, position.lon, stop.lat, stop.lon)
      .then(({ points, steps }) => {
        if (id === requestIdRef.current && Array.isArray(points) && points.length > 1) {
          setWalkPath(points);
          setWalkSteps(Array.isArray(steps) ? steps : []);
        }
      })
      .catch(() => {});
  }, [position, validStop, stop.lat, stop.lon]);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Hattın bu duraktaki canlı kalkış süresi (varsa "Kalkışa X dk" gösterilir).
  useEffect(() => {
    if (!validStop || walkMode || !lineCode) return undefined;
    let cancelled = false;
    const load = () => {
      getNearestBus({
        stopId: params.stopId ? String(params.stopId) : '',
        lat: stop.lat,
        lng: stop.lon
      })
        .then((json) => {
          if (cancelled) return;
          const times = (json?.busList || [])
            .filter(
              (bus) =>
                String(bus.displayRouteCode || '') === lineCode &&
                Number.isFinite(Number(bus.timeDiff)) &&
                Number(bus.timeDiff) >= 0
            )
            .map((bus) => Number(bus.timeDiff));
          setDepartIn(times.length ? Math.min(...times) : null);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [validStop, walkMode, lineCode, stop.lat, stop.lon, params.stopId]);

  const distance = position ? distanceMeters(position, stop) : null;
  const arrived = distance != null && distance < 25;
  const walkMins = distance != null ? walkingMinutes(distance) : null;
  const arrivalTime = walkMins != null ? fmtClock(addMinutes(clock, walkMins)) : null;
  const bearing = position ? bearingDegrees(position, stop) : null;
  const heading = compassHeading ?? position?.heading ?? NaN;
  const arrow = position ? relativeArrowDegrees(bearing, heading) : 0;
  const coneHeading = Number.isFinite(heading)
    ? heading
    : Number.isFinite(bearing)
      ? bearing
      : 0;
  const lineInk = getLineInk(lineColor);
  const stopLabel = walkMode || /Durağı$/i.test(stop.name) ? stop.name : `${stop.name} Durağı`;
  const walkSubtitle = walkMode
    ? `${stop.name} hedefine yürüyüş`
    : `${stopLabel}${/[aeıioöuü]$/i.test(stopLabel) ? 'na' : 'ne'} yürüyüş`;

  const stopLat = stop.lat;
  const stopLon = stop.lon;
  const instruction = useMemo(() => {
    const stopPoint = { lat: stopLat, lon: stopLon };
    if (!position) return { text: 'Konum alınıyor…', distanceText: '', icon: 'straight' };
    if (arrived) {
      return {
        text: walkMode ? 'Hedefe ulaştın' : 'Durağa ulaştın',
        distanceText: '',
        icon: 'arrive'
      };
    }
    const remaining = distanceMeters(position, stopPoint);
    if (walkPath.length < 2 || !walkSteps.length) {
      return {
        text: walkMode ? 'Hedefe doğru ilerle' : 'Durağa doğru ilerle',
        distanceText: `${Math.round(remaining)} m kaldı`,
        icon: 'straight'
      };
    }

    const cum = [0];
    for (let i = 1; i < walkPath.length; i += 1) {
      cum.push(
        cum[i - 1] +
          distanceMeters(
            { lat: walkPath[i - 1][0], lon: walkPath[i - 1][1] },
            { lat: walkPath[i][0], lon: walkPath[i][1] }
          )
      );
    }
    const nearestIndex = (lat, lon) => {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < walkPath.length; i += 1) {
        const d = distanceMeters(
          { lat, lon },
          { lat: walkPath[i][0], lon: walkPath[i][1] }
        );
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return { index: best, dist: bestD };
    };
    const cur = nearestIndex(position.lat, position.lon);
    const maneuvers = [];
    for (let i = 1; i < walkSteps.length; i += 1) {
      const step = walkSteps[i];
      const loc = step?.maneuver?.location;
      if (!Array.isArray(loc) || loc.length < 2) continue;
      const near = nearestIndex(loc[1], loc[0]);
      if (near.dist > 45) continue;
      maneuvers.push({ index: near.index, step });
    }
    const next = maneuvers.find((m) => m.index > cur.index + 1);
    if (!next) {
      const remPath = Math.max(0, cum[cum.length - 1] - cum[cur.index]);
      const rem = remPath > 5 ? remPath : remaining;
      return {
        text: walkMode ? 'Hedefe doğru ilerle' : 'Durağa doğru ilerle',
        distanceText: `${Math.round(rem)} m kaldı`,
        icon: 'straight'
      };
    }

    const step = next.step;
    const type = step.maneuver?.type || '';
    const modifier = step.maneuver?.modifier || '';
    const name = String(step.name || '').trim();
    let icon = 'straight';
    if (modifier.includes('right')) icon = 'right';
    else if (modifier.includes('left')) icon = 'left';

    let text;
    if (type === 'arrive') {
      text = walkMode ? 'Hedefe vardın' : 'Durağa vardın';
      icon = 'arrive';
    } else if (
      type === 'turn' ||
      type === 'end of road' ||
      type === 'fork' ||
      modifier.includes('left') ||
      modifier.includes('right')
    ) {
      text = name
        ? `${name} yönüne dön`
        : icon === 'right'
          ? 'Sağa dön'
          : icon === 'left'
            ? 'Sola dön'
            : 'Yönüne dön';
    } else if (type === 'continue' || type === 'new name' || type === 'depart') {
      text = name ? `${name} boyunca devam et` : 'Düz devam et';
    } else {
      text = name ? `${name} yönüne ilerle` : 'Yol boyunca ilerle';
    }
    const dist =
      Math.max(0, cum[next.index] - cum[cur.index]) ||
      distanceMeters(position, {
        lat: step.maneuver.location[1],
        lon: step.maneuver.location[0]
      });
    return { text, distanceText: dist >= 10 ? `${Math.round(dist)} m sonra` : 'Şimdi', icon };
  }, [arrived, position, walkMode, walkPath, walkSteps, stopLat, stopLon]);

  const InstructionIcon =
    instruction.icon === 'right'
      ? CornerUpRight
      : instruction.icon === 'left'
        ? CornerUpLeft
        : instruction.icon === 'arrive'
          ? Flag
          : ArrowUp;

  const endGuidance = () => (router.canGoBack() ? router.back() : router.replace('/'));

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
          mapType={mapType}
          userInterfaceStyle="dark"
          showsCompass={false}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          onMapReady={() => setMapReady(true)}
          onRegionChangeComplete={(region) => setMapDelta(region.latitudeDelta)}
        >
          {walkPathCoords.length > 1 && (
            <Polyline
              coordinates={walkPathCoords}
              strokeColor={MINT}
              strokeWidth={4}
              lineDashPattern={[2, 10]}
              lineCap="round"
              lineJoin="round"
            />
          )}
          {position && (
            <>
              <HeadingCone
                latitude={position.lat}
                longitude={position.lon}
                mapDelta={mapDelta}
                heading={coneHeading}
              />
              <Marker
                coordinate={{ latitude: position.lat, longitude: position.lon }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View collapsable={false} style={styles.userDot}>
                  <View style={styles.userDotInner} />
                </View>
              </Marker>
            </>
          )}
          <Marker
            coordinate={{ latitude: stop.lat, longitude: stop.lon }}
            anchor={{ x: 0.5, y: 0.78 }}
            tracksViewChanges={false}
          >
            <View collapsable={false} style={styles.stopMarkerWrap}>
              <View style={styles.stopLabel}>
                <Text style={styles.stopLabelText} numberOfLines={1}>
                  {stopLabel}
                </Text>
              </View>
              <View
                style={[
                  styles.stopBadge,
                  { backgroundColor: walkMode ? DEST : lineColor }
                ]}
              >
                {walkMode ? (
                  <Flag size={15} color="#FFFFFF" />
                ) : (
                  <Bus size={16} color={lineInk} />
                )}
              </View>
            </View>
          </Marker>
        </MapView>
      )}

      <View style={[styles.topWrap, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
        <Text style={styles.breadcrumb}>
          {walkMode ? 'Nerede? Hedefe Yürü' : 'Nerede? Durağa Yürü'}
        </Text>
        <View style={styles.instructionCard}>
          <View style={styles.instructionIcon}>
            <InstructionIcon size={20} color={MINT} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            {instruction.distanceText ? (
              <Text style={styles.instructionAhead}>{instruction.distanceText}</Text>
            ) : null}
            <Text style={styles.instructionText} numberOfLines={2}>
              {instruction.text}
            </Text>
          </View>
        </View>
      </View>

      {validStop && position && (
        <Pressable
          style={({ pressed }) => [
            styles.recenterBtn,
            { bottom: insets.bottom + 158 },
            pressed && styles.pressed
          ]}
          onPress={() => {
            fittedRef.current = false;
            autoFitDoneRef.current = true;
            fitBoth(position);
          }}
          accessibilityRole="button"
          accessibilityLabel="Haritayı konumuma ortala"
        >
          <LocateFixed size={18} color={MINT} />
        </Pressable>
      )}

      <View style={[styles.card, { paddingBottom: Math.max(insets.bottom, 12) + 2 }]}>
        {!validStop ? (
          <>
            <Text style={styles.errorText}>Durak bilgisi geçersiz.</Text>
            <Pressable style={styles.endBtnFull} onPress={endGuidance}>
              <Text style={styles.endBtnText}>Geri Dön</Text>
            </Pressable>
          </>
        ) : error ? (
          <>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.helper}>Konum izni olmadan yürüyüş rehberi çalışmaz.</Text>
            <Pressable style={styles.endBtnFull} onPress={endGuidance}>
              <Text style={styles.endBtnText}>Yönlendirmeyi Bitir</Text>
            </Pressable>
          </>
        ) : !position ? (
          <>
            <Text style={styles.helper}>Konum alınıyor…</Text>
            <Pressable style={styles.endBtnFull} onPress={endGuidance}>
              <Text style={styles.endBtnText}>Yönlendirmeyi Bitir</Text>
            </Pressable>
          </>
        ) : (
          <>
            <View style={styles.cardTop}>
              <View style={styles.cardTopLeft}>
                <Text style={styles.bigTime}>{arrived ? 'Vardın' : `${walkMins} dk`}</Text>
                <Text style={styles.metaText}>
                  {arrived ? stopLabel : `${Math.round(distance)} m · ${arrivalTime}`}
                </Text>
              </View>
              {lineCode ? (
                <View style={styles.cardTopRight}>
                  <View style={[styles.lineBadge, { backgroundColor: lineColor }]}>
                    <Text style={[styles.lineBadgeText, { color: lineInk }]}>{lineCode}</Text>
                  </View>
                  {departIn != null ? (
                    <Text style={styles.departText}>Kalkışa {Math.round(departIn)} dk</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
            <Text style={styles.walkSub} numberOfLines={1}>
              {arrived
                ? walkMode
                  ? 'Hedefe ulaştın.'
                  : 'Durağa ulaştın, otobüsü bekleyebilirsin.'
                : walkSubtitle}
            </Text>
            <View style={styles.actions}>
              <View style={styles.arrowCircle} accessibilityLabel="Durağın yönü">
                <Navigation
                  size={18}
                  color={MINT}
                  style={{ transform: [{ rotate: `${arrow}deg` }] }}
                />
              </View>
              <Pressable
                style={({ pressed }) => [styles.endBtn, pressed && styles.pressed]}
                onPress={endGuidance}
                accessibilityRole="button"
                accessibilityLabel="Yönlendirmeyi bitir"
              >
                <Text style={styles.endBtnText}>Yönlendirmeyi Bitir</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  pressed: { opacity: 0.82 },
  topWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 0
  },
  breadcrumb: {
    color: '#93A39D',
    fontSize: 12.5,
    fontWeight: '600',
    marginLeft: 4,
    marginBottom: 8
  },
  instructionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 20,
    backgroundColor: 'rgba(17, 23, 22, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  instructionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(94,234,212,0.12)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  instructionAhead: { color: MINT, fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  instructionText: { color: TEXT, fontSize: 15.5, fontWeight: '800', lineHeight: 20, marginTop: 2 },
  recenterBtn: {
    position: 'absolute',
    right: 14,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(17, 23, 22, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  card: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
    padding: 14,
    borderRadius: 22,
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)'
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10
  },
  cardTopLeft: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 },
  bigTime: { color: TEXT, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  metaText: { color: SUB, fontSize: 12.5, fontWeight: '600' },
  cardTopRight: { alignItems: 'flex-end', gap: 4 },
  lineBadge: {
    minWidth: 34,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center'
  },
  lineBadgeText: { fontSize: 11, fontWeight: '800' },
  departText: { color: MINT, fontSize: 11, fontWeight: '700' },
  walkSub: { color: SUB, fontSize: 13, fontWeight: '500', marginTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  arrowCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: INNER,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  endBtn: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    backgroundColor: INNER,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  endBtnFull: {
    marginTop: 12,
    height: 44,
    borderRadius: 999,
    backgroundColor: INNER,
    alignItems: 'center',
    justifyContent: 'center'
  },
  endBtnText: { color: TEXT, fontSize: 13.5, fontWeight: '700' },
  helper: { color: MUTED, fontSize: 13 },
  errorText: { color: '#F87171', fontSize: 13, fontWeight: '600' },
  userDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: MINT,
    alignItems: 'center',
    justifyContent: 'center'
  },
  userDotInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#0B100F' },
  stopMarkerWrap: { alignItems: 'center' },
  stopLabel: {
    width: 170,
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(13, 18, 17, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    marginBottom: 6
  },
  stopLabelText: { color: TEXT, fontSize: 11.5, fontWeight: '700' },
  stopBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(9, 13, 12, 0.6)'
  }
});
