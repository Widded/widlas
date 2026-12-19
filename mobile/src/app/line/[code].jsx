import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import MapView, { Circle, Marker, Polyline } from 'react-native-maps';
import { ChevronLeft, ArrowLeftRight } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { etusLines, allStopsDB } from '../../data/db';
import HeadingCone from '../../components/HeadingCone';
import { getLineColor } from '../../lib/lineColors';
import { mapProvider, mapCustomStyle } from '../../lib/mapStyle';
import { useApp } from '../../state/AppContext';
import { colors } from '../../theme';

// Resmi hat çizgisi ile durak koordinatı 20-25 m kayabiliyor; haritadaki durak
// işaretlerini en yakın çizgi noktasına oturt (veri ve çizgi resmi kalır).
const STOP_SNAP_MAX_METERS = 60;
const projectStopToPath = (stop, path) => {
  const fallback = { latitude: stop.lat, longitude: stop.lon };
  if (!Array.isArray(path) || path.length < 2) return fallback;
  const kx = Math.cos((stop.lat * Math.PI) / 180) * 111320;
  const ky = 110540;
  let best = null;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    if (![a[0], a[1], b[0], b[1]].every(Number.isFinite)) continue;
    const ax = (a[1] - stop.lon) * kx;
    const ay = (a[0] - stop.lat) * ky;
    const dx = (b[1] - stop.lon) * kx - ax;
    const dy = (b[0] - stop.lat) * ky - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx;
    const y = ay + t * dy;
    const d2 = x * x + y * y;
    if (!best || d2 < best.d2) {
      best = { d2, latitude: stop.lat + y / ky, longitude: stop.lon + x / kx };
    }
  }
  if (!best || Math.sqrt(best.d2) > STOP_SNAP_MAX_METERS) return fallback;
  return { latitude: best.latitude, longitude: best.longitude };
};

export default function LineDetailScreen() {
  const { code } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const line = etusLines[String(code || '')];
  const [dirIdx, setDirIdx] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [mapDelta, setMapDelta] = useState(0.05);
  const { liveLocation } = useApp();
  const mapRef = useRef(null);

  const dir = line?.directions?.[dirIdx] || line?.directions?.[0];
  const color = line ? getLineColor(line.code, line.color) : '#3B82F6';

  const pathCoords = useMemo(
    () => (dir?.path || []).map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
    [dir]
  );

  const stops = useMemo(
    () =>
      (dir?.stopIds || [])
        .map((id) => allStopsDB[id])
        .filter((s) => s && Number.isFinite(s.lat) && Number.isFinite(s.lon))
        .map((s) => ({ ...s, mapPos: projectStopToPath(s, dir?.path) })),
    [dir]
  );

  const fit = useCallback(() => {
    if (!mapReady || !mapRef.current || pathCoords.length < 2) return;
    mapRef.current.fitToCoordinates(pathCoords, {
      edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
      animated: true
    });
  }, [mapReady, pathCoords]);

  useEffect(() => {
    fit();
  }, [fit, dirIdx]);

  if (!line) {
    return (
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <Pressable style={styles.backBtn} onPress={() => router.back()}>
            <ChevronLeft size={20} color={colors.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Hat bulunamadı</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <ChevronLeft size={20} color={colors.text} />
        </Pressable>
        <View style={[styles.badge, { backgroundColor: color }]}>
          <Text style={styles.badgeText}>{line.code}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.eyebrow}>HAT</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {dir?.headSign || line.code}
          </Text>
        </View>
      </View>

      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={styles.map}
          initialRegion={{
            latitude: 41.6771,
            longitude: 26.5557,
            latitudeDelta: 0.05,
            longitudeDelta: 0.05
          }}
          provider={mapProvider}
          customMapStyle={mapCustomStyle}
          userInterfaceStyle="dark"
          showsCompass={false}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          onMapReady={() => setMapReady(true)}
          onRegionChangeComplete={(region) => setMapDelta(region.latitudeDelta)}
        >
          {pathCoords.length > 1 && (
            <>
              <Polyline
                coordinates={pathCoords}
                strokeColor="rgba(15, 23, 42, 0.85)"
                strokeWidth={8}
                lineCap="round"
                lineJoin="round"
              />
              <Polyline
                coordinates={pathCoords}
                strokeColor={color}
                strokeWidth={5}
                lineCap="round"
                lineJoin="round"
              />
            </>
          )}
          {stops.map((stop, idx) =>
            idx === 0 || idx === stops.length - 1 ? (
              <Marker
                key={`stop_marker_${stop.id}_${idx}`}
                coordinate={stop.mapPos}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View style={[styles.stopDot, { borderColor: color }]} />
              </Marker>
            ) : (
              <Circle
                key={`stop_circle_${stop.id}_${idx}`}
                center={stop.mapPos}
                radius={14}
                fillColor={colors.surface}
                strokeColor={color}
                strokeWidth={2}
              />
            )
          )}
          {liveLocation && (
            <>
              <HeadingCone
                latitude={liveLocation.lat}
                longitude={liveLocation.lon}
                mapDelta={mapDelta}
              />
              <Marker
                coordinate={{ latitude: liveLocation.lat, longitude: liveLocation.lon }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View style={styles.userPuck}>
                  <View style={styles.userPuckInner} />
                </View>
              </Marker>
            </>
          )}
        </MapView>
      </View>

      {line.directions?.length > 1 && (
        <View style={styles.dirRow}>
          {line.directions.map((d, idx) => (
            <Pressable
              key={`dir_${idx}`}
              style={[styles.dirBtn, dirIdx === idx && styles.dirBtnActive]}
              onPress={() => setDirIdx(idx)}
            >
              <ArrowLeftRight size={13} color={dirIdx === idx ? colors.text : colors.muted} />
              <Text
                style={[styles.dirText, dirIdx === idx && styles.dirTextActive]}
                numberOfLines={1}
              >
                {d.headSign}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}>
        {(dir?.stopIds || []).map((sid, idx) => {
          const stop = allStopsDB[sid];
          if (!stop) return null;
          const isFirst = idx === 0;
          const isLast = idx === dir.stopIds.length - 1;
          return (
            <View key={`${sid}_${idx}`} style={styles.stopRow}>
              <View style={[styles.stopNum, isFirst || isLast ? { backgroundColor: color } : null]}>
                <Text style={[styles.stopNumText, (isFirst || isLast) && { color: '#fff' }]}>
                  {idx + 1}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.stopName}>{stop.name}</Text>
                {isFirst && <Text style={styles.stopTag}>Biniş</Text>}
                {isLast && <Text style={styles.stopTag}>İniş</Text>}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 10
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badge: { minWidth: 42, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 10, alignItems: 'center' },
  badgeText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  eyebrow: { color: colors.dim, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.5 },
  headerTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  mapWrap: {
    height: 280,
    marginHorizontal: 14,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border
  },
  map: { flex: 1 },
  stopDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 3
  },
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
  dirRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingTop: 12 },
  dirBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.03)'
  },
  dirBtnActive: { backgroundColor: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.3)' },
  dirText: { flex: 1, color: colors.muted, fontSize: 10.5, fontWeight: '600' },
  dirTextActive: { color: colors.text },
  list: { flex: 1, marginTop: 8, paddingHorizontal: 14 },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle
  },
  stopNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  stopNumText: { color: colors.muted, fontSize: 10.5, fontWeight: '700' },
  stopName: { color: colors.text, fontSize: 13, fontWeight: '600' },
  stopTag: { color: colors.muted, fontSize: 10, marginTop: 1 }
});
