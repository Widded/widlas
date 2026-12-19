import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  X,
  Bus,
  MapPin,
  RefreshCw,
  LocateFixed,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Map as MapIcon,
  Search,
  Check
} from 'lucide-react';
import { etusLines, allStopsDB } from '../data/db';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { arrivalTimesForStop, haversineMeters, mergeOfficialEta } from '../lib/liveEta';
import { getLineBuses, getNearestBus } from '../services/kentkart';
import './nerede-live.css';

const fmtDistance = (m) => {
  if (m == null || !Number.isFinite(m)) return '';
  return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`;
};

const fmtTime = (ts) => {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
};

const normalize = (value) =>
  String(value || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const destOf = (headSign) => {
  const parts = String(headSign || '').split(' - ');
  return parts.length > 1 ? parts[parts.length - 1] : String(headSign || '');
};

const formatHeadSign = (headSign) =>
  String(headSign || '')
    .split(' - ')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' → ');

const stopsTextOf = (stopDiff) => {
  if (stopDiff == null) return '';
  if (stopDiff <= 0) return 'Durakta';
  return `${stopDiff} durak ötede`;
};

const lineSortValue = (code) => {
  const n = parseInt(code, 10);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
};

const shortTerminalName = (value) => {
  const name = String(value || '').trim();
  if (!name) return '';
  const words = name.split(/\s+/);
  const acronym = name.match(/\b[A-ZÇĞİÖŞÜ]{2,5}\b/);
  if (acronym && words.length > 2) return acronym[0];
  return name
    .replace(/^Sultan \d+\.\s*Murat\s+/i, '')
    .replace(/^Edirne\s+/i, '')
    .replace(/^Trakya Üni\.\s*/i, '')
    .trim();
};

const ALL_STOPS = Object.values(allStopsDB).filter(
  (stop) => stop && Number.isFinite(stop.lat) && Number.isFinite(stop.lon)
);

// Aynı adlı durak kayıtları (ör. "1. Kent 1" / "1. Kent 2") tek mantıksal durağın yön platformlarıdır.
const STOP_GROUPS = (() => {
  const byName = new Map();
  ALL_STOPS.forEach((member) => {
    const key = normalize(member.name);
    if (!byName.has(key)) {
      byName.set(key, { id: key, name: member.name, members: [], routes: [] });
    }
    const group = byName.get(key);
    group.members.push(member);
    (member.routes || []).forEach((code) => {
      if (!group.routes.includes(code)) group.routes.push(code);
    });
  });
  return [...byName.values()];
})();
const STOP_GROUP_BY_KEY = new Map(STOP_GROUPS.map((group) => [group.id, group]));

const distanceToGroup = (group, pos) => {
  if (!group || !pos) return null;
  let best = Infinity;
  group.members.forEach((member) => {
    const distance = haversineMeters(pos.lat, pos.lon, member.lat, member.lon);
    if (distance < best) best = distance;
  });
  return Number.isFinite(best) ? best : null;
};

const findNearestStop = (pos) => {
  if (!pos) return null;
  let best = null;
  STOP_GROUPS.forEach((group) => {
    const distance = distanceToGroup(group, pos);
    if (distance == null) return;
    if (!best || distance < best.distance) best = { stop: group, distance };
  });
  return best;
};

const resolveTargetStop = (targetDir, pos) => {
  if (!targetDir) return null;
  const list = targetDir.targetStops?.length
    ? targetDir.targetStops
    : targetDir.targetStop
      ? [targetDir.targetStop]
      : [];
  if (!list.length) return null;
  if (list.length === 1 || !pos) return list[0];
  let best = list[0];
  let bestDistance = Infinity;
  list.forEach((member) => {
    const distance = haversineMeters(pos.lat, pos.lon, member.lat, member.lon);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = member;
    }
  });
  return best;
};

const OPPOSITE_PLATFORM_MAX_METERS = 100;

// Durakta duran hatları, her hattın mantıksal duraktan geçen yönleriyle gruplar.
// Karşı yönün durağı farklı adla (ör. Gazimihal ↔ Cumhuriyet İlk Okulu) yakındaysa onu da eşler.
const directionGroupsForStop = (stopGroup) => {
  if (!stopGroup?.members?.length) return [];
  const groups = [];
  Object.values(etusLines).forEach((line) => {
    const lineDirs = line.directions || [];
    const directions = [];
    lineDirs.forEach((dir, idx) => {
      const ids = dir.stopIds || [];
      let targetStops = stopGroup.members.filter((member) =>
        ids.some((sid) => String(sid) === String(member.id))
      );
      if (!targetStops.length) {
        const oppositeServes = lineDirs.some(
          (otherDir, otherIdx) =>
            otherIdx !== idx &&
            (otherDir.stopIds || []).some((sid) =>
              stopGroup.members.some((member) => String(member.id) === String(sid))
            )
        );
        if (!oppositeServes) return;
        let nearest = null;
        ids.forEach((sid) => {
          const candidate = allStopsDB[String(sid)];
          if (!candidate || !Number.isFinite(candidate.lat) || !Number.isFinite(candidate.lon)) {
            return;
          }
          stopGroup.members.forEach((member) => {
            const distance = haversineMeters(member.lat, member.lon, candidate.lat, candidate.lon);
            if (
              distance <= OPPOSITE_PLATFORM_MAX_METERS &&
              (!nearest || distance < nearest.distance)
            ) {
              nearest = { stop: candidate, distance };
            }
          });
        });
        if (!nearest) return;
        targetStops = [nearest.stop];
      }
      const headSign = dir.headSign || '';
      directions.push({
        key: `${line.code}_${idx}`,
        groupId: stopGroup.id,
        code: line.code,
        direction: String(idx),
        dirIdx: idx,
        dest: destOf(headSign) || `Hat ${line.code}`,
        headSignText: formatHeadSign(headSign),
        color: getLineColor(line.code, line.color),
        targetStops,
        targetStop: targetStops[0]
      });
    });
    if (!directions.length) return;

    const endpoints = [];
    (line.directions || []).forEach((dir) => {
      const endpoint = destOf(dir.headSign);
      if (endpoint && !endpoints.some((e) => normalize(e) === normalize(endpoint))) {
        endpoints.push(endpoint);
      }
    });
    const stopNorm = normalize(stopGroup.name);
    const stopIdx = endpoints.findIndex((ep) => {
      const epNorm = normalize(ep);
      return (
        epNorm === stopNorm ||
        stopNorm.includes(epNorm) ||
        epNorm.includes(stopNorm) ||
        shortTerminalName(ep) === shortTerminalName(stopGroup.name)
      );
    });
    if (stopIdx > 0) {
      const [stopEndpoint] = endpoints.splice(stopIdx, 1);
      endpoints.push(stopEndpoint);
    }
    const title =
      endpoints.length > 1
        ? endpoints.slice(0, 2).map(shortTerminalName).join(' — ')
        : shortTerminalName(endpoints[0] || stopGroup.name);

    groups.push({
      key: line.code,
      code: line.code,
      color: getLineColor(line.code, line.color),
      title,
      directions,
      activeCount: directions.length
    });
  });
  return groups.sort(
    (a, b) => lineSortValue(a.code) - lineSortValue(b.code) || a.code.localeCompare(b.code, 'tr')
  );
};

export default function NeredeLiveModal({
  isOpen,
  onClose,
  userLocation,
  onShowLiveVehicles,
  onOpenCanli
}) {
  const [position, setPosition] = useState(
    userLocation?.lat && userLocation?.lon
      ? { lat: userLocation.lat, lon: userLocation.lon }
      : null
  );
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [selectedStopId, setSelectedStopId] = useState(null);
  const [chosenDir, setChosenDir] = useState(null); // { stopId, key }
  const [dirQuery, setDirQuery] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const silentInFlightRef = useRef(false);
  const activeLoadKeyRef = useRef(null);
  const positionRef = useRef(position);

  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  useEffect(() => {
    if (userLocation?.lat && userLocation?.lon) {
      // oxlint-disable-next-line react/set-state-in-effect
      setPosition({ lat: userLocation.lat, lon: userLocation.lon });
    }
  }, [userLocation?.lat, userLocation?.lon]);

  const autoStop = useMemo(
    () => (position ? findNearestStop(position) : null),
    [position]
  );
  const stop = selectedStopId ? STOP_GROUP_BY_KEY.get(selectedStopId) || null : autoStop?.stop || null;
  const stopIdStr = stop?.id != null ? String(stop.id) : null;
  const stopDistance = stop && position ? distanceToGroup(stop, position) : null;

  const directionGroups = useMemo(() => directionGroupsForStop(stop), [stop]);
  const directionOptions = useMemo(
    () => directionGroups.flatMap((group) => group.directions),
    [directionGroups]
  );
  const selectedDir = useMemo(() => {
    if (!stopIdStr) return null;
    const match =
      chosenDir && chosenDir.stopId === stopIdStr
        ? directionOptions.find((opt) => opt.key === chosenDir.key)
        : null;
    if (match) return match;
    return directionOptions.length === 1 ? directionOptions[0] : null;
  }, [chosenDir, directionOptions, stopIdStr]);

  const filteredGroups = useMemo(() => {
    const q = normalize(dirQuery.trim());
    if (!q) return directionGroups;
    const matched = [];
    directionGroups.forEach((group) => {
      if (normalize(`${group.code} ${group.title}`).includes(q)) {
        matched.push(group);
        return;
      }
      const dirs = group.directions.filter((opt) =>
        normalize(`${opt.dest} yönü ${opt.headSignText}`).includes(q)
      );
      if (dirs.length) matched.push({ ...group, directions: dirs });
    });
    return matched;
  }, [directionGroups, dirQuery]);

  const requestLocation = useCallback(() => {
    if (!window.isSecureContext) {
      setGeoError('Konum için HTTPS gerekli. Canlı site veya localhost kullan.');
      return;
    }
    if (!navigator.geolocation) {
      setGeoError('Bu cihaz/tarayıcı konum desteklemiyor.');
      return;
    }
    setLocating(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err?.code === 1
            ? 'Konum izni verilmedi. Tarayıcı ayarlarından izin verip tekrar dene.'
            : 'Konum alınamadı. İnternetini kontrol edip tekrar dene.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  }, []);

  const loadDirection = useCallback(
    async (targetDir, { silent = false, soft = false } = {}) => {
      if (!targetDir) return;
      const targetStop = resolveTargetStop(targetDir, positionRef.current);
      if (!targetStop) return;
      const key = `${targetDir.groupId}_${targetDir.key}`;
      const dirIdx = Number(targetDir.direction);
      if (silent) {
        if (silentInFlightRef.current) return;
        silentInFlightRef.current = true;
      } else {
        setLoading(true);
        setError('');
        if (!soft) {
          setRows([]);
          setUpdatedAt(null);
        }
      }

      try {
        const line = etusLines[targetDir.code];
        const dirData = line?.directions?.[dirIdx];
        if (!line || !dirData) throw new Error('no-direction');

        const [lineResult, nearResult] = await Promise.all([
          getLineBuses({ code: targetDir.code, direction: dirIdx })
            .then((value) => ({ value }))
            .catch((error) => ({ error })),
          getNearestBus({
            stopId: targetStop.id,
            lat: targetStop.lat,
            lng: targetStop.lon
          })
            .then((value) => ({ value }))
            .catch((error) => ({ error }))
        ]);
        if (activeLoadKeyRef.current !== key) return;
        if (lineResult.error && nearResult.error) throw lineResult.error;

        const lineBuses = Array.isArray(lineResult.value) ? lineResult.value : [];
        const nearestBuses = Array.isArray(nearResult.value?.busList)
          ? nearResult.value.busList
          : [];
        const merged = mergeOfficialEta(lineBuses, nearestBuses, targetDir.code, dirIdx);
        const arrivals = arrivalTimesForStop({
          buses: merged,
          path: dirData.path,
          targetStop,
          stopCount: dirData.stopIds?.length || 20
        });

        // Güzergâh listesinde görünmeyen ama resmi nearest/bus'ta olan araçları da ekle.
        const linePlates = new Set(
          lineBuses.map((bus) => String(bus.plateNumber || bus.plate || '').trim()).filter(Boolean)
        );
        const officialOnly = [];
        nearestBuses.forEach((bus, idx) => {
          if (String(bus.displayRouteCode) !== String(targetDir.code)) return;
          if (String(bus.direction) !== String(dirIdx)) return;
          const etaRaw = Number(bus.timeDiff);
          if (!Number.isFinite(etaRaw) || etaRaw < 0) return;
          const plate = String(bus.plate || bus.plateNumber || '').trim();
          if (plate && linePlates.has(plate)) return;
          const stopDiffRaw = Number(bus.stopDiff);
          officialOnly.push({
            ...bus,
            busId: bus.busId || `official_${idx}`,
            plateNumber: plate,
            eta: Math.max(0, Math.round(etaRaw)),
            stopsLeft:
              Number.isFinite(stopDiffRaw) && stopDiffRaw >= 0 ? Math.round(stopDiffRaw) : null
          });
        });

        const parsed = [...arrivals, ...officialOnly]
          .map((bus, idx) => {
            const etaRaw = Number(bus.eta);
            if (!Number.isFinite(etaRaw)) return null;
            const stopsRaw = Number(bus.stopsLeft ?? bus.stopDiff);
            return {
              key: `${targetDir.code}_${targetDir.direction}_${
                bus.busId || bus.plateNumber || bus.plate || idx
              }`,
              plate: String(bus.plateNumber || bus.plate || '').trim(),
              eta: Math.max(0, Math.round(etaRaw)),
              stopDiff:
                Number.isFinite(stopsRaw) && stopsRaw >= 0 ? Math.round(stopsRaw) : null
            };
          })
          .filter(Boolean);
        parsed.sort((a, b) => a.eta - b.eta || (a.stopDiff ?? 99) - (b.stopDiff ?? 99));

        setRows(parsed);
        setUpdatedAt(Date.now());
        setError('');
      } catch (e) {
        if (!silent && activeLoadKeyRef.current === key) {
          setError(
            e?.message === 'signer-unavailable'
              ? 'Canlı veri motoru yüklenemedi. Sayfayı yenileyip tekrar dene.'
              : 'Canlı veri alınamadı. İnternetini kontrol edip tekrar dene.'
          );
        }
      } finally {
        if (silent) silentInFlightRef.current = false;
        else setLoading(false);
      }
    },
    []
  );

  // Modal kapanınca seçili durak/yön ve listeyi sıfırla.
  useEffect(() => {
    if (!isOpen) {
      // oxlint-disable-next-line react/set-state-in-effect
      setSelectedStopId(null);
      setChosenDir(null);
      setDirQuery('');
      setRows([]);
      setUpdatedAt(null);
      setLoading(false);
      setError('');
      setPickerOpen(false);
      setStopQuery('');
    }
  }, [isOpen]);

  // Seçili durak + yön için 5 saniyede bir yaklaşan araçları yenile.
  useEffect(() => {
    const key = isOpen && selectedDir ? `${selectedDir.groupId}_${selectedDir.key}` : null;
    activeLoadKeyRef.current = key;
    if (!key) return undefined;
    // oxlint-disable-next-line react/set-state-in-effect
    loadDirection(selectedDir);
    const timer = setInterval(() => loadDirection(selectedDir, { silent: true }), 5000);
    return () => clearInterval(timer);
  }, [isOpen, selectedDir, loadDirection]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (pickerOpen) {
        setPickerOpen(false);
        setStopQuery('');
      } else {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pickerOpen, onClose]);

  const pickerStops = useMemo(() => {
    const q = normalize(stopQuery.trim());
    return STOP_GROUPS.map((group) => {
      const names = [group.name, ...group.members.map((m) => m.fullName || m.name)].map(normalize);
      const score = !q
        ? 0
        : names.some((name) => name.startsWith(q))
          ? 0
          : names.some((name) => name.includes(q))
            ? 1
            : 2;
      return {
        stop: group,
        dist: position ? distanceToGroup(group, position) : null,
        score
      };
    })
      .filter((entry) => !q || entry.score < 2)
      .sort((a, b) => {
        if (q && a.score !== b.score) return a.score - b.score;
        if (!q) {
          if (a.dist != null && b.dist != null) return a.dist - b.dist;
          if ((a.dist != null) !== (b.dist != null)) return a.dist != null ? -1 : 1;
        }
        return a.stop.name.localeCompare(b.stop.name, 'tr');
      });
  }, [stopQuery, position]);

  const openPicker = () => {
    setStopQuery('');
    setPickerOpen(true);
  };

  const closePicker = () => {
    setPickerOpen(false);
    setStopQuery('');
  };

  const resetBoard = () => {
    setRows([]);
    setUpdatedAt(null);
    setLoading(false);
    setError('');
  };

  const pickStop = (id) => {
    setSelectedStopId(id == null ? null : String(id));
    setChosenDir(null);
    setDirQuery('');
    resetBoard();
    setPickerOpen(false);
    setStopQuery('');
  };

  const pickNearest = () => {
    if (!position) {
      requestLocation();
      setPickerOpen(false);
      return;
    }
    pickStop(null);
  };

  const pickDirection = (opt) => {
    if (!stop) return;
    setChosenDir({ stopId: String(stop.id), key: opt.key });
    setDirQuery('');
    resetBoard();
  };

  const openDirectionChooser = () => {
    if (!stop || directionOptions.length <= 1) return;
    setChosenDir(null);
    setDirQuery('');
    resetBoard();
  };

  const openLiveForSelected = () => {
    if (!selectedDir) return;
    onShowLiveVehicles?.({
      code: selectedDir.code,
      color: selectedDir.color,
      direction: selectedDir.direction,
      dest: selectedDir.dest
    });
  };

  if (!isOpen) return null;

  const hero = rows[0] || null;
  const others = rows.slice(1);
  const initialLoading = loading && updatedAt == null && !error;
  const statusTime = updatedAt
    ? fmtTime(updatedAt)
    : error
      ? 'Bağlanamadı'
      : loading
        ? 'Güncelleniyor…'
        : 'Bağlanıyor…';
  const selectedDirLabel = selectedDir
    ? String(selectedDir.headSignText || '')
        .split(' → ')
        .map((part) => shortTerminalName(part))
        .filter(Boolean)
        .join(' → ') || `${selectedDir.dest} yönü`
    : '';
  // Otobüs konumu: güzergâhtaki toplam durağa göre kalan durak oranı (20 durakta 15 kaldıysa %25).
  const routeStopCount = selectedDir
    ? etusLines[selectedDir.code]?.directions?.[Number(selectedDir.direction)]?.stopIds?.length || 0
    : 0;
  const heroProgress = hero
    ? hero.stopDiff != null && routeStopCount > 0
      ? Math.max(0.06, Math.min(0.94, 1 - hero.stopDiff / routeStopCount))
      : 0.5
    : 0.5;

  return (
    <div className="nerede-backdrop" onClick={onClose}>
      <div
        className="nerede-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={stop ? `${stop.name} — Nerede?` : 'Nerede?'}
        onClick={(e) => e.stopPropagation()}
      >
        {stop ? (
          <>
            <div className="nerede-topbar">
              <button
                type="button"
                className="nerede-icon-btn"
                onClick={onClose}
                aria-label="Kapat"
                title="Kapat"
              >
                <ChevronLeft size={22} />
              </button>
              <button
                type="button"
                className="nerede-canli-btn"
                onClick={onOpenCanli}
                aria-label="Canlı haritayı aç"
              >
                <MapIcon size={15} />
                Canlı
              </button>
            </div>
            <div className="nerede-stop-heading">
              <h2 className="nerede-stop-title">{stop.name}</h2>
              <div className="nerede-stop-meta">
                {stopDistance != null && (
                  <>
                    <span>{fmtDistance(stopDistance)} uzakta</span>
                    <span className="nerede-meta-dot" aria-hidden="true">·</span>
                  </>
                )}
                <button
                  type="button"
                  className="nerede-change-link"
                  onClick={openPicker}
                  aria-label="Durak değiştir"
                >
                  Durak değiştir
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="nerede-header">
            <button
              type="button"
              className="nerede-icon-btn"
              onClick={onClose}
              aria-label="Kapat"
              title="Kapat"
            >
              <ChevronLeft size={22} />
            </button>
            <div className="nerede-heading">
              <span className="nerede-eyebrow">Otobüs Varış Panosu</span>
              <h2 className="nerede-title">Nerede?</h2>
            </div>
            <button
              type="button"
              className="nerede-canli-btn"
              onClick={onOpenCanli}
              aria-label="Canlı haritayı aç"
            >
              <MapIcon size={15} />
              Canlı
            </button>
          </div>
        )}

        <div className="nerede-content">
          {!stop ? (
            <div className="nerede-location-card">
              <span className="nerede-location-icon">
                <MapPin size={24} />
              </span>
              <h3>Bulunduğun durağı seç</h3>
              <p>
                Yaklaşan otobüsleri ve varış dakikalarını görmek için konumunu kullan ya da
                listeden bir durak seç.
              </p>
              {geoError && <div className="nerede-geo-error">{geoError}</div>}
              <button
                type="button"
                className="nerede-primary-btn"
                onClick={requestLocation}
                disabled={locating}
              >
                <Crosshair size={15} />
                {locating ? 'Konum alınıyor…' : 'Konumumu Kullan'}
              </button>
              <button type="button" className="nerede-secondary-btn" onClick={openPicker}>
                <MapPin size={15} />
                Durak Seç
              </button>
            </div>
          ) : (
            <>
              {!selectedDir ? (
                <div className="nerede-scroll nerede-dir-scroll">
                  <div className="nerede-dir-search">
                    <Search size={17} />
                    <input
                      type="text"
                      value={dirQuery}
                      onChange={(e) => setDirQuery(e.target.value)}
                      placeholder="Hat veya yön ara..."
                      aria-label="Hat veya yön ara"
                      autoCorrect="off"
                      autoCapitalize="none"
                    />
                    {dirQuery.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDirQuery('')}
                        aria-label="Aramayı temizle"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  <div className="nerede-dir-section-head">
                    <span className="nerede-section-title">Hangi yöne gideceksin?</span>
                    <span className="nerede-dir-count">{filteredGroups.length} hat</span>
                  </div>
                  {filteredGroups.length > 0 ? (
                    <div className="nerede-line-groups">
                      {filteredGroups.map((group) => (
                        <div className="nerede-line-group" key={group.key}>
                          <div className="nerede-line-group-head">
                            <span
                              className="nerede-line-badge"
                              style={{
                                backgroundColor: group.color,
                                color: getLineInk(group.color)
                              }}
                            >
                              {group.code}
                            </span>
                            <span className="nerede-line-group-main">
                              <span className="nerede-line-group-title">{group.title}</span>
                              <span className="nerede-line-group-sub">
                                {group.activeCount} yön aktif
                              </span>
                            </span>
                          </div>
                          <div className="nerede-line-group-dirs">
                            {group.directions.map((opt) => (
                              <button
                                type="button"
                                key={opt.key}
                                className="nerede-group-dir"
                                onClick={() => pickDirection(opt)}
                                aria-label={`${group.code} ${opt.dest} yönü`}
                              >
                                {Number(opt.direction) === 0 ? (
                                  <ArrowRight size={17} aria-hidden="true" />
                                ) : (
                                  <ArrowLeft size={17} aria-hidden="true" />
                                )}
                                <span className="nerede-group-dir-label">
                                  {opt.dest} yönü
                                </span>
                                <ChevronRight size={16} aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="nerede-empty">
                      <span className="nerede-empty-icon">
                        <Search size={20} />
                      </span>
                      <h3>Yön bulunamadı</h3>
                      <p>“{dirQuery}” aramasına uyan bir hat veya yön yok.</p>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="nerede-selected-dir"
                    onClick={openDirectionChooser}
                    aria-label={`Seçili yön: ${selectedDir.code} ${selectedDirLabel}${
                      directionOptions.length > 1 ? '. Yön değiştir' : ''
                    }`}
                  >
                    <span
                      className="nerede-selected-badge"
                      style={{
                        backgroundColor: selectedDir.color,
                        color: getLineInk(selectedDir.color)
                      }}
                    >
                      {selectedDir.code}
                    </span>
                    <span className="nerede-selected-main">
                      <span className="nerede-selected-eyebrow">Seçili Yön</span>
                      <span className="nerede-selected-title">{selectedDirLabel}</span>
                    </span>
                    <span
                      className={`nerede-selected-change${
                        directionOptions.length > 1 ? '' : ' is-static'
                      }`}
                    >
                      {directionOptions.length > 1 ? 'Değiştir' : 'Tek yön'}
                    </span>
                  </button>

                  <div className="nerede-status-row">
                    <span className="nerede-live-dot" aria-hidden="true" />
                    <span className="nerede-status-label">Canlı</span>
                    <span className="nerede-status-time" aria-live="polite">{statusTime}</span>
                    <button
                      type="button"
                      className="nerede-refresh-btn"
                      onClick={() => loadDirection(selectedDir, { soft: true })}
                      disabled={loading}
                      aria-label="Yaklaşan araçları yenile"
                    >
                      <RefreshCw size={14} className={loading ? 'nerede-spin' : ''} />
                      Yenile
                    </button>
                  </div>

                  {error && updatedAt != null && (
                    <div className="nerede-inline-error" role="status">{error}</div>
                  )}

                  <div className="nerede-scroll">
                    {initialLoading ? (
                      <div
                        className="nerede-skeleton"
                        role="status"
                        aria-label="Otobüsler getiriliyor"
                      >
                        {[0, 1, 2].map((i) => (
                          <div className="nerede-sk-row" key={i}>
                            <span className="nerede-sk-badge" />
                            <span className="nerede-sk-main">
                              <span className="nerede-sk-line" />
                              <span className="nerede-sk-line short" />
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : error && updatedAt == null ? (
                      <div className="nerede-state" role="alert">
                        <span>{error}</span>
                        <button
                          type="button"
                          className="nerede-retry-btn"
                          onClick={() => loadDirection(selectedDir)}
                        >
                          Tekrar dene
                        </button>
                      </div>
                    ) : hero ? (
                      <>
                        <div className="nerede-hero-card">
                          <div className="nerede-hero-top">
                            <span
                              className="nerede-badge-lg"
                              style={{
                                backgroundColor: selectedDir.color,
                                color: getLineInk(selectedDir.color)
                              }}
                            >
                              {selectedDir.code}
                            </span>
                            <div className="nerede-hero-main">
                              <span className="nerede-hero-eyebrow">Yaklaşan İlk Araç</span>
                              {hero.plate && <span className="nerede-hero-plate">{hero.plate}</span>}
                            </div>
                            <div className="nerede-hero-eta">
                              <b>{hero.eta <= 0 ? '<1' : hero.eta}</b>
                              <span>dk</span>
                            </div>
                          </div>

                          <div className="nerede-timeline">
                            <div className="nerede-track" aria-hidden="true">
                              <span className="nerede-track-base" />
                              <span
                                className="nerede-track-fill"
                                style={{
                                  left: `${heroProgress * 100}%`,
                                  backgroundColor: selectedDir.color
                                }}
                              />
                              <span className="nerede-track-start" />
                              <span className="nerede-track-end" />
                              <span
                                className="nerede-track-bus"
                                style={{
                                  left: `${heroProgress * 100}%`,
                                  backgroundColor: selectedDir.color,
                                  color: getLineInk(selectedDir.color)
                                }}
                              >
                                <Bus size={14} />
                              </span>
                            </div>
                            <div className="nerede-track-labels">
                              <span>{stopsTextOf(hero.stopDiff) || 'Yaklaşıyor'}</span>
                              <span className="nerede-track-target">Bu durak</span>
                            </div>
                          </div>

                          <div className="nerede-hero-divider" />

                          <button
                            type="button"
                            className="nerede-map-btn"
                            onClick={openLiveForSelected}
                            aria-label={`${selectedDir.code} ${selectedDir.dest} yönü. Canlı haritada gör`}
                          >
                            <LocateFixed size={16} />
                            <span>Canlı haritada gör</span>
                            <ChevronRight size={17} />
                          </button>
                        </div>

                        {others.length > 0 && (
                          <div className="nerede-others">
                            <div className="nerede-section-head">
                              <span className="nerede-section-title">Sıradaki Araçlar</span>
                              <span className="nerede-count">{others.length} araç</span>
                            </div>
                            <div className="nerede-list">
                              {others.map((row) => (
                                <button
                                  type="button"
                                  key={row.key}
                                  className="nerede-next-row"
                                  onClick={openLiveForSelected}
                                  aria-label={`${selectedDir.code} ${
                                    selectedDir.dest
                                  } yönü, ${
                                    row.eta <= 0 ? '1 dakikadan az' : `${row.eta} dakika`
                                  }. Canlı haritada gör`}
                                >
                                  <span className="nerede-next-main">
                                    <span className="nerede-next-stops">
                                      {stopsTextOf(row.stopDiff) || 'Yaklaşıyor'}
                                    </span>
                                    {row.plate && (
                                      <span className="nerede-next-plate">{row.plate}</span>
                                    )}
                                  </span>
                                  <span className="nerede-next-eta">
                                    {row.eta <= 0 ? '<1' : row.eta} dk
                                  </span>
                                  <ChevronRight size={16} aria-hidden="true" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : updatedAt != null ? (
                      <div className="nerede-empty">
                        <span className="nerede-empty-icon">
                          <Bus size={22} />
                        </span>
                        <h3>Yaklaşan araç yok</h3>
                        <p>
                          {selectedDir.code} hattının {selectedDir.dest} yönünde bu durağa
                          yaklaşan canlı otobüs görünmüyor. Pano 5 saniyede bir otomatik
                          güncellenir.
                        </p>
                        {directionOptions.length > 1 && (
                          <button
                            type="button"
                            className="nerede-secondary-btn"
                            onClick={openDirectionChooser}
                          >
                            Başka yön seç
                          </button>
                        )}
                      </div>
                    ) : (
                      <div
                        className="nerede-skeleton"
                        role="status"
                        aria-label="Otobüsler getiriliyor"
                      >
                        {[0, 1, 2].map((i) => (
                          <div className="nerede-sk-row" key={i}>
                            <span className="nerede-sk-badge" />
                            <span className="nerede-sk-main">
                              <span className="nerede-sk-line" />
                              <span className="nerede-sk-line short" />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {pickerOpen && (
          <div className="nerede-picker" role="dialog" aria-modal="true" aria-label="Durak değiştir">
            <div className="nerede-picker-head">
              <div>
                <div className="nerede-picker-title">Durak değiştir</div>
                <div className="nerede-picker-sub">
                  {stopQuery
                    ? `${pickerStops.length} sonuç`
                    : position
                      ? 'Yakınındaki duraklar üstte'
                      : 'Tüm duraklar'}
                </div>
              </div>
              <button
                type="button"
                className="nerede-picker-close"
                onClick={closePicker}
                aria-label="Kapat"
              >
                <X size={18} />
              </button>
            </div>

            <div className="nerede-picker-search">
              <Search size={16} />
              <input
                type="text"
                value={stopQuery}
                onChange={(e) => setStopQuery(e.target.value)}
                placeholder="Durak adı ara…"
                aria-label="Durak ara"
                autoCorrect="off"
                autoCapitalize="none"
              />
              {stopQuery.length > 0 && (
                <button
                  type="button"
                  className="nerede-picker-clear"
                  onClick={() => setStopQuery('')}
                  aria-label="Aramayı temizle"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="nerede-picker-list">
              <button
                type="button"
                className={`nerede-picker-row ${!selectedStopId ? 'active' : ''}`}
                onClick={pickNearest}
                aria-label="Konumuma en yakın durak"
              >
                <span className="nerede-picker-icon nearest">
                  <LocateFixed size={15} />
                </span>
                <span className="nerede-picker-main">
                  <span className="nerede-picker-name">Konumuma en yakın durak</span>
                  {autoStop?.distance != null && (
                    <span className="nerede-picker-sub">
                      {fmtDistance(autoStop.distance)} uzakta
                    </span>
                  )}
                </span>
                {!selectedStopId && <Check size={17} className="nerede-picker-check" />}
              </button>

              {pickerStops.map(({ stop: pickerStop, dist }) => {
                const selected = String(selectedStopId) === String(pickerStop.id);
                const codes = [...new Set(pickerStop.routes || [])].slice(0, 6);
                return (
                  <button
                    type="button"
                    key={pickerStop.id}
                    className={`nerede-picker-row ${selected ? 'active' : ''}`}
                    onClick={() => pickStop(pickerStop.id)}
                    aria-label={`${pickerStop.fullName || pickerStop.name}${
                      dist != null ? `, ${Math.round(dist)} metre` : ''
                    }`}
                  >
                    <span className={`nerede-picker-icon ${selected ? 'selected' : ''}`}>
                      <MapPin size={15} />
                    </span>
                    <span className="nerede-picker-main">
                      <span className="nerede-picker-name">
                        {pickerStop.fullName || pickerStop.name}
                      </span>
                      {codes.length > 0 && (
                        <span className="nerede-picker-sub">{codes.join(' · ')}</span>
                      )}
                    </span>
                    {dist != null && <span className="nerede-picker-dist">{fmtDistance(dist)}</span>}
                    {selected && <Check size={17} className="nerede-picker-check" />}
                  </button>
                );
              })}

              {pickerStops.length === 0 && (
                <div className="nerede-picker-empty">
                  <Search size={20} />
                  <span>“{stopQuery}” için durak bulunamadı.</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
