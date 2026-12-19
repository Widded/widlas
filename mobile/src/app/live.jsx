import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useIsFocused } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import {
  Search,
  Bus,
  RefreshCw,
  ArrowLeftRight,
  ChevronRight,
  LocateFixed,
  X
} from 'lucide-react-native';

import ScreenHeader from '../components/ScreenHeader';
import { OfflineBanner, ErrorState, SkeletonList, NoBusState } from '../components/StateViews';
import HeadingCone from '../components/HeadingCone';
import useNetworkStatus from '../hooks/useNetworkStatus';
import { etusLines } from '../data/db';
import { getLineBuses } from '../services/kentkart';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { mapProvider, mapCustomStyle } from '../lib/mapStyle';
import { useApp } from '../state/AppContext';
import { colors } from '../theme';

const LIVE_GREEN = '#22C55E';
const SUGGESTED_CODES = ['5B', '1A', '3A', '7A'];

const normalize = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');

const destOf = (headSign) => {
  const parts = String(headSign || '').split(' - ');
  return parts.length > 1 ? parts[parts.length - 1] : String(headSign || '');
};

const fmtTime = (ts) =>
  new Date(ts).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

const LINES = Object.values(etusLines).sort((a, b) => {
  const na = parseInt(a.code, 10) || 999;
  const nb = parseInt(b.code, 10) || 999;
  return na - nb || a.code.localeCompare(b.code, 'tr');
});

export default function LiveScreen() {
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState(null);
  const [dirIdx, setDirIdx] = useState(0);
  const [query, setQuery] = useState('');
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapDelta, setMapDelta] = useState(0.06);
  const [focusedBusKey, setFocusedBusKey] = useState(null);
  const { liveLocation } = useApp();
  const offline = useNetworkStatus();
  const mapRef = useRef(null);
  const inFlightRef = useRef(false);

  const line = code ? etusLines[code] : null;
  const dir = line?.directions?.[dirIdx] || line?.directions?.[0];
  const color = line ? getLineColor(line.code, line.color) : '#3B82F6';
  const inkColor = getLineInk(color);
  const dirDest = destOf(dir?.headSign) || 'Yön';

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
      if (inFlightRef.current) return;
      inFlightRef.current = true;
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
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [code, dirIdx]
  );

  // 5 sn'de bir sessiz yenile; sadece ekran odaktayken çalışır.
  useEffect(() => {
    if (!code || !isFocused) return undefined;
    setBuses([]);
    setUpdatedAt(null);
    loadBuses();
    const timer = setInterval(() => loadBuses(true), 5000);
    return () => clearInterval(timer);
  }, [code, dirIdx, isFocused, loadBuses]);

  const fitPath = useCallback(() => {
    if (!mapReady || !mapRef.current || pathCoords.length < 2) return;
    mapRef.current.fitToCoordinates(pathCoords, {
      edgePadding: { top: 36, right: 36, bottom: 36, left: 36 },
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
          <Search size={18} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Hat kodu veya yön ara…"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            selectionColor="#93C5FD"
            accessibilityLabel="Hat ara"
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={8}
              style={styles.clearBtn}
              accessibilityRole="button"
              accessibilityLabel="Aramayı temizle"
            >
              <X size={15} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Text style={styles.sectionTitle}>HATLAR</Text>
          <View style={styles.countPill}>
            <Text style={styles.countText}>{filteredLines.length}</Text>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {filteredLines.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Bus size={22} color={colors.muted} />
              </View>
              <Text style={styles.emptyTitle}>Hat bulunamadı</Text>
              <Text style={styles.emptySub}>
                “{query.trim()}” için bir hat veya yön bulamadık. Farklı bir kod ya da yön adı
                dene.
              </Text>
              <Pressable
                onPress={() => setQuery('')}
                style={({ pressed }) => [styles.emptyBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Aramayı temizle"
              >
                <X size={15} color={colors.bg} />
                <Text style={styles.emptyBtnText}>Aramayı temizle</Text>
              </Pressable>
              <Text style={styles.suggestLabel}>Hızlı seç</Text>
              <View style={styles.suggestRow}>
                {SUGGESTED_CODES.filter((c) => etusLines[c]).map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setQuery(c)}
                    style={({ pressed }) => [styles.suggestChip, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${c} hattını ara`}
                  >
                    <Text style={styles.suggestChipText}>{c}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            filteredLines.map((l) => {
              const lineColor = getLineColor(l.code, l.color);
              const dest = destOf(l.directions?.[0]?.headSign) || `Hat ${l.code}`;
              return (
                <Pressable
                  key={l.code}
                  style={({ pressed }) => [styles.lineCard, pressed && styles.rowPressed]}
                  onPress={() => {
                    setCode(l.code);
                    setDirIdx(0);
                    setFocusedBusKey(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${l.code} hattı, ${dest}. Canlı takip`}
                >
                  <View style={[styles.badge, { backgroundColor: lineColor }]}>
                    <Text style={[styles.badgeText, { color: getLineInk(lineColor) }]}>
                      {l.code}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.lineTitle} numberOfLines={1}>
                      {dest}
                    </Text>
                    <Text style={styles.lineSub}>
                      {l.directions?.length || 1} yön · Canlı takip
                    </Text>
                  </View>
                  <View style={styles.chevCircle}>
                    <ChevronRight size={17} color={colors.muted} />
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  }

  const mapStatusText =
    loading && updatedAt == null
      ? 'Araçlar aranıyor…'
      : buses.length > 0
        ? `${buses.length} araç canlı`
        : updatedAt
          ? 'Canlı araç yok'
          : 'Bağlanıyor…';
  const mapDotColor = buses.length > 0 ? LIVE_GREEN : offline || error ? '#FBBF24' : colors.dim;

  const focusBus = (bus, key) => {
    const lat = Number(bus.lat);
    const lng = Number(bus.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setFocusedBusKey(key);
    mapRef.current?.animateToRegion(
      {
        latitude: lat,
        longitude: lng,
        latitudeDelta: 0.016,
        longitudeDelta: 0.016
      },
      450
    );
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={`${line.code} · Canlı`}
        subtitle="KENTKART · CANLI"
        right={
          <Pressable
            style={({ pressed }) => [styles.changeBtn, pressed && styles.pressed]}
            onPress={() => {
              setFocusedBusKey(null);
              setCode(null);
            }}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Hat değiştir"
          >
            <Text style={styles.changeBtnText}>Hat değiştir</Text>
          </Pressable>
        }
      />

      {offline ? (
        <View style={styles.offlineWrap}>
          <OfflineBanner text="Çevrimdışısın — canlı araçlar güncellenmiyor." />
        </View>
      ) : null}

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
                  <Bus size={13} color={inkColor} />
                </View>
              </Marker>
            );
          })}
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

        <View style={styles.mapPill} pointerEvents="none" accessibilityLabel={mapStatusText}>
          <View style={[styles.mapDot, { backgroundColor: mapDotColor }]} />
          <Text style={styles.mapPillText} numberOfLines={1}>
            {mapStatusText}
          </Text>
        </View>

        <Pressable
          style={({ pressed }) => [styles.fitBtn, pressed && styles.pressed]}
          onPress={fitPath}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Güzergahı haritaya sığdır"
        >
          <LocateFixed size={18} color={colors.text} />
        </Pressable>
      </View>

      {line.directions?.length > 1 && (
        <View style={styles.dirRow} accessibilityRole="tablist">
          {line.directions.map((d, idx) => {
            const active = dirIdx === idx;
            const dest = destOf(d.headSign) || `Yön ${idx + 1}`;
            return (
              <Pressable
                key={`dir_${idx}`}
                style={({ pressed }) => [
                  styles.dirBtn,
                  active && styles.dirBtnActive,
                  pressed && styles.pressed
                ]}
                onPress={() => {
                  setFocusedBusKey(null);
                  setDirIdx(idx);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Yön: ${dest}`}
              >
                <ArrowLeftRight size={14} color={active ? colors.text : colors.muted} />
                <Text
                  style={[styles.dirText, active && styles.dirTextActive]}
                  numberOfLines={1}
                >
                  {dest}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={styles.statusRow}>
        <View style={[styles.statusDot, { backgroundColor: offline ? '#FBBF24' : LIVE_GREEN }]} />
        <Text style={styles.statusLabel}>{offline ? 'Çevrimdışı' : 'Canlı'}</Text>
        <Text style={styles.statusTime} numberOfLines={1} accessibilityLiveRegion="polite">
          {updatedAt
            ? `Son güncelleme ${fmtTime(updatedAt)}`
            : loading
              ? 'Araçlar getiriliyor…'
              : 'Bağlanıyor…'}
        </Text>
        <Pressable
          style={({ pressed }) => [styles.refreshBtn, pressed && styles.refreshBtnPressed]}
          onPress={() => loadBuses()}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Canlı araçları yenile"
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.muted} />
          ) : (
            <RefreshCw size={16} color={colors.muted} />
          )}
        </Pressable>
      </View>

      {error && buses.length > 0 ? <Text style={styles.inlineError}>{error}</Text> : null}

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.busList, { paddingBottom: insets.bottom + 24 }]}
        refreshControl={
          <RefreshControl
            refreshing={loading && buses.length > 0 && updatedAt != null}
            onRefresh={() => loadBuses()}
            tintColor={colors.muted}
            colors={[colors.muted]}
          />
        }
      >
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
          <>
            <View style={styles.listHead}>
              <Text style={styles.sectionTitle}>ARAÇLAR</Text>
              <View style={styles.countPill}>
                <Text style={styles.countText}>{buses.length}</Text>
              </View>
            </View>
            {buses.map((bus, idx) => {
              const key = `bus_${bus.busId || idx}`;
              const etaRaw = Number(bus.timeDiff);
              const eta =
                bus.timeDiff !== '' && Number.isFinite(etaRaw) ? Math.max(0, Math.round(etaRaw)) : null;
              const etaLabel = eta == null ? 'Yolda' : eta <= 0 ? '<1 dk' : `${eta} dk`;
              const plate = bus.plateNumber || 'ETUS aracı';
              const sub = bus.busLabel || dirDest;
              const focused = focusedBusKey === key;
              return (
                <Pressable
                  key={key}
                  style={({ pressed }) => [
                    styles.busRow,
                    focused && styles.busRowFocused,
                    pressed && styles.rowPressed
                  ]}
                  onPress={() => focusBus(bus, key)}
                  accessibilityRole="button"
                  accessibilityLabel={`${plate}, ${etaLabel}. Haritada odakla`}
                >
                  <View style={[styles.busIcon, { backgroundColor: color }]}>
                    <Bus size={17} color={inkColor} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.busPlate} numberOfLines={1}>
                      {plate}
                    </Text>
                    {sub ? (
                      <Text style={styles.busSub} numberOfLines={1}>
                        {sub}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.etaChip, eta == null && styles.etaChipMuted]}>
                    <Text style={[styles.etaText, eta == null && styles.etaTextMuted]}>
                      {etaLabel}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  pressed: { opacity: 0.82 },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.085)',
    borderColor: 'rgba(255,255,255,0.14)'
  },

  // Hat seçimi
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    marginHorizontal: 14,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.045)'
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600', paddingVertical: 0 },
  clearBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)'
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8
  },
  countPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  countText: { color: colors.muted, fontSize: 10.5, fontWeight: '800' },
  list: { paddingHorizontal: 14, gap: 8 },
  lineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 66,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  badge: {
    minWidth: 48,
    height: 40,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  badgeText: { fontSize: 13.5, fontWeight: '900' },
  lineTitle: { color: colors.text, fontSize: 14.5, fontWeight: '700' },
  lineSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  chevCircle: {
    width: 32,
    height: 32,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  empty: { alignItems: 'center', paddingTop: 26, paddingBottom: 16, paddingHorizontal: 10 },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10
  },
  emptyTitle: { color: colors.text, fontSize: 15.5, fontWeight: '800' },
  emptySub: {
    color: colors.muted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 280
  },
  emptyBtn: {
    marginTop: 14,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  emptyBtnText: { color: colors.bg, fontSize: 12.5, fontWeight: '800' },
  suggestLabel: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 18,
    marginBottom: 8
  },
  suggestRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  suggestChip: {
    minHeight: 44,
    minWidth: 58,
    paddingHorizontal: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.border
  },
  suggestChipText: { color: colors.text, fontSize: 13, fontWeight: '800' },

  // Seçili hat
  changeBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  changeBtnText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  offlineWrap: { paddingHorizontal: 14, paddingBottom: 8 },
  mapWrap: {
    height: 256,
    marginHorizontal: 14,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  map: { flex: 1 },
  mapPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '78%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(13,16,22,0.92)',
    borderWidth: 1,
    borderColor: colors.border
  },
  mapDot: { width: 7, height: 7, borderRadius: 4 },
  mapPillText: { color: colors.text, fontSize: 11.5, fontWeight: '700' },
  fitBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(13,16,22,0.92)',
    borderWidth: 1,
    borderColor: colors.border
  },
  busMarker: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
  dirRow: {
    flexDirection: 'row',
    gap: 4,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 4,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  dirBtn: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 12
  },
  dirBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)'
  },
  dirText: { flexShrink: 1, color: colors.muted, fontSize: 11.5, fontWeight: '700' },
  dirTextActive: { color: colors.text, fontWeight: '800' },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 7,
    minHeight: 46
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusLabel: { color: colors.text, fontSize: 11.5, fontWeight: '800' },
  statusTime: { flex: 1, color: colors.muted, fontSize: 11, fontWeight: '500', marginLeft: 2 },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  refreshBtnPressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  inlineError: {
    color: '#FCA5A5',
    fontSize: 11.5,
    fontWeight: '600',
    paddingHorizontal: 16,
    paddingBottom: 4
  },
  busList: { paddingHorizontal: 14, paddingTop: 2, gap: 8 },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: 2
  },
  busRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 64,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: 'rgba(255,255,255,0.035)'
  },
  busRowFocused: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderColor: 'rgba(255,255,255,0.24)'
  },
  busIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  busPlate: { color: colors.text, fontSize: 14.5, fontWeight: '800' },
  busSub: { color: colors.muted, fontSize: 11.5, fontWeight: '500', marginTop: 2 },
  etaChip: {
    minWidth: 56,
    height: 34,
    paddingHorizontal: 9,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)'
  },
  etaChipMuted: { backgroundColor: 'rgba(255,255,255,0.03)', borderColor: colors.borderSubtle },
  etaText: { color: colors.text, fontSize: 12.5, fontWeight: '800' },
  etaTextMuted: { color: colors.muted, fontSize: 11.5, fontWeight: '700' }
});
