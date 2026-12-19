import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import MapView, { Marker, Polygon, Polyline } from 'react-native-maps';
import { Search, Bus, RefreshCw, ArrowLeftRight, ChevronRight } from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { OfflineBanner, ErrorState, SkeletonList, NoBusState } from '../components/StateViews';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines } from '../data/db';
import { getLineBuses } from '../services/kentkart';
import { getLineColor } from '../lib/lineColors';
import { buildHeadingCone, coneRadiusForDelta } from '../lib/locationCone';
import { mapProvider, mapCustomStyle } from '../lib/mapStyle';
import useCompassHeading from '../hooks/useCompassHeading';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const normalize = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');

const LINES = Object.values(etusLines).sort((a, b) => {
  const na = parseInt(a.code, 10) || 999;
  const nb = parseInt(b.code, 10) || 999;
  return na - nb || a.code.localeCompare(b.code, 'tr');
});

export default function LiveScreen() {
  const router = useRouter();
  const [code, setCode] = useState(null);
  const [dirIdx, setDirIdx] = useState(0);
  const [query, setQuery] = useState('');
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapDelta, setMapDelta] = useState(0.06);
  const { liveLocation } = useApp();
  const compassHeading = useCompassHeading();
  const offline = useNetworkStatus();
  const mapRef = useRef(null);

  const coneCoords = useMemo(() => {
    if (!liveLocation) return [];
    const heading = Number.isFinite(compassHeading) ? compassHeading : 0;
    return buildHeadingCone(
      liveLocation.lat,
      liveLocation.lon,
      heading,
      coneRadiusForDelta(mapDelta)
    );
  }, [liveLocation, compassHeading, mapDelta]);

  const line = code ? etusLines[code] : null;
  const dir = line?.directions?.[dirIdx] || line?.directions?.[0];
  const color = line ? getLineColor(line.code, line.color) : '#3B82F6';

  const pathCoords = useMemo(
    () => (dir?.path || []).map(([lat, lon]) => ({ latitude: lat, longitude: lon })),
    [dir]
  );

  const filteredLines = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return LINES;
    return LINES.filter(
      (l) =>
        normalize(l.code).includes(q) ||
        (l.directions || []).some((d) => normalize(d.headSign).includes(q))
    );
  }, [query]);

  const loadBuses = useCallback(
    async (silent = false) => {
      if (!code) return;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const list = await getLineBuses({ code, direction: dirIdx });
        setBuses(list || []);
        setUpdatedAt(Date.now());
        setError('');
      } catch (e) {
        if (!silent) {
          setError(
            e?.message === 'api-origin-missing'
              ? 'Canlı veri adresi tanımlı değil (EXPO_PUBLIC_API_ORIGIN).'
              : 'Canlı veri alınamadı.'
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [code, dirIdx]
  );

  useEffect(() => {
    if (!code) return undefined;
    setBuses([]);
    setUpdatedAt(null);
    loadBuses();
    const timer = setInterval(() => loadBuses(true), 20000);
    return () => clearInterval(timer);
  }, [code, dirIdx, loadBuses]);

  const fitPath = useCallback(() => {
    if (!mapReady || !mapRef.current || pathCoords.length < 2) return;
    mapRef.current.fitToCoordinates(pathCoords, {
      edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
      animated: true
    });
  }, [mapReady, pathCoords]);

  useEffect(() => {
    fitPath();
  }, [fitPath, dirIdx]);

  if (!code || !line) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Otobüs Nerede?" subtitle="KENTKART · CANLI" />
        <View style={styles.searchWrap}>
          <Search size={16} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Hat kodu veya yön ara…"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
          />
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {filteredLines.map((l) => (
            <Pressable
              key={l.code}
              style={styles.lineCard}
              onPress={() => {
                setCode(l.code);
                setDirIdx(0);
              }}
            >
              <View style={[styles.badge, { backgroundColor: getLineColor(l.code, l.color) }]}>
                <Text style={styles.badgeText}>{l.code}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.lineTitle} numberOfLines={1}>
                  {l.directions?.[0]?.headSign || `Hat ${l.code}`}
                </Text>
                <Text style={styles.lineSub}>{l.directions?.length || 1} yön · canlı takip</Text>
              </View>
              <ChevronRight size={16} color={colors.dim} />
            </Pressable>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={`${line.code} · Canlı`}
        subtitle={dir?.headSign || 'KENTKART'}
        right={
          <Pressable style={styles.changeBtn} onPress={() => setCode(null)}>
            <Text style={styles.changeBtnText}>Hat değiştir</Text>
          </Pressable>
        }
      />

      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={styles.map}
          initialRegion={{
            latitude: 41.6771,
            longitude: 26.5557,
            latitudeDelta: 0.06,
            longitudeDelta: 0.06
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
          {coneCoords.length > 2 && (
            <Polygon
              coordinates={coneCoords}
              fillColor="rgba(96, 165, 250, 0.22)"
              strokeColor="rgba(96, 165, 250, 0.2)"
              strokeWidth={1}
            />
          )}
          {pathCoords.length > 1 && (
            <>
              <Polyline
                coordinates={pathCoords}
                strokeColor="rgba(15, 23, 42, 0.85)"
                strokeWidth={7}
                lineCap="round"
                lineJoin="round"
              />
              <Polyline
                coordinates={pathCoords}
                strokeColor={color}
                strokeWidth={4}
                lineCap="round"
                lineJoin="round"
              />
            </>
          )}
          {buses.map((bus, idx) => {
            const lat = Number(bus.lat);
            const lng = Number(bus.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return (
              <Marker
                key={`bus_${bus.busId || idx}`}
                coordinate={{ latitude: lat, longitude: lng }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
              >
                <View style={[styles.busMarker, { backgroundColor: color }]}>
                  <Bus size={12} color={colors.white} />
                </View>
              </Marker>
            );
          })}
          {liveLocation && (
            <Marker
              coordinate={{ latitude: liveLocation.lat, longitude: liveLocation.lon }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View style={styles.userPuck}>
                <View style={styles.userPuckInner} />
              </View>
            </Marker>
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

      {offline && (
        <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
          <OfflineBanner text="Çevrimdışısın — canlı araçlar güncellenmiyor." />
        </View>
      )}

      <View style={styles.infoRow}>
        <Text style={styles.infoText}>
          {buses.length} araç canlı
          {updatedAt
            ? ` · ${new Date(updatedAt).toLocaleTimeString('tr-TR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
              })}`
            : ''}
        </Text>
        <Pressable style={styles.refreshBtn} onPress={() => loadBuses()} hitSlop={8}>
          {loading ? (
            <ActivityIndicator size="small" color={colors.muted} />
          ) : (
            <RefreshCw size={14} color={colors.muted} />
          )}
          <Text style={styles.refreshText}>Yenile</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.busList}>
        {loading && buses.length === 0 ? (
          <SkeletonList count={3} />
        ) : error && buses.length === 0 ? (
          <ErrorState message={error} onRetry={() => loadBuses()} />
        ) : buses.length === 0 ? (
          updatedAt ? (
            <NoBusState
              title="Şu an otobüs yok"
              description="Bu yönde şu an canlı araç görünmüyor. Sefer saatleri dışında olabilir; biraz sonra tekrar dene."
              primaryLabel="Tekrar Dene"
              onPrimary={() => loadBuses()}
              secondaryLabel="Hat Değiştir"
              secondaryIcon={Bus}
              onSecondary={() => setCode(null)}
            />
          ) : (
            <SkeletonList count={3} />
          )
        ) : (
          buses.map((bus, idx) => {
            const eta =
              bus.timeDiff !== '' && Number.isFinite(Number(bus.timeDiff))
                ? Math.round(Number(bus.timeDiff))
                : null;
            return (
              <View key={`busrow_${bus.busId || idx}`} style={styles.busRow}>
                <View style={[styles.badgeSmall, { backgroundColor: color }]}>
                  <Bus size={13} color={colors.white} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.busPlate}>{bus.plateNumber || 'ETUS aracı'}</Text>
                  <Text style={styles.busSub} numberOfLines={1}>
                    {bus.busLabel || dir?.headSign || ''}
                  </Text>
                </View>
                <Text style={styles.busEta}>{eta != null ? `${eta} dk` : 'Yolda'}</Text>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    height: 48,
    marginHorizontal: 14,
    paddingHorizontal: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.04)'
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  list: { padding: 14, gap: 8 },
  lineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  badge: { minWidth: 46, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  badgeSmall: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  lineTitle: { color: colors.text, fontSize: 13.5, fontWeight: '700' },
  lineSub: { color: colors.muted, fontSize: 11, marginTop: 3 },
  changeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border
  },
  changeBtnText: { color: colors.text, fontSize: 11, fontWeight: '600' },
  mapWrap: {
    height: 250,
    marginHorizontal: 14,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border
  },
  map: { flex: 1 },
  busMarker: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.white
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
  dirRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingTop: 10 },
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
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 9
  },
  infoText: { color: colors.dim, fontSize: 10.5 },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  refreshText: { color: colors.muted, fontSize: 11.5, fontWeight: '600' },
  errorText: { color: '#F87171', fontSize: 11.5, paddingHorizontal: 18, paddingBottom: 6 },
  busList: { paddingHorizontal: 14, paddingBottom: 30, gap: 8 },
  busRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  busPlate: { color: colors.text, fontSize: 13, fontWeight: '700' },
  busSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  busEta: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
  emptyText: { color: colors.muted, fontSize: 12.5, textAlign: 'center', paddingVertical: 20 }
});
