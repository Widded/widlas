import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  X,
  Bus,
  MapPin,
  RefreshCw,
  LocateFixed,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Map as MapIcon,
  Search,
  Check
} from 'lucide-react';
import { etusLines, allStopsDB } from '../data/db';
import { getLineColor, getLineInk } from '../lib/lineColors';
import { getNearestBus } from '../services/kentkart';
import './nerede-live.css';

const haversine = (lat1, lon1, lat2, lon2) => {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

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

const stopsTextOf = (stopDiff) => {
  if (stopDiff == null) return '';
  if (stopDiff <= 0) return 'Durakta';
  return `${stopDiff} durak ötede`;
};

const ALL_STOPS = Object.values(allStopsDB).filter(
  (stop) => stop && Number.isFinite(stop.lat) && Number.isFinite(stop.lon)
);

const findNearestStop = (pos) => {
  if (!pos) return null;
  let best = null;
  ALL_STOPS.forEach((stop) => {
    const distance = haversine(pos.lat, pos.lon, stop.lat, stop.lon);
    if (!best || distance < best.distance) best = { stop, distance };
  });
  return best;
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
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stopQuery, setStopQuery] = useState('');
  const silentInFlightRef = useRef(false);
  const activeStopIdRef = useRef(null);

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
  const stop = selectedStopId ? allStopsDB[selectedStopId] : autoStop?.stop || null;
  const stopDistance =
    stop && position ? haversine(position.lat, position.lon, stop.lat, stop.lon) : null;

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

  const loadStop = useCallback(async (targetStop, { silent = false, soft = false } = {}) => {
    if (!targetStop) return;
    const targetId = String(targetStop.id);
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
      const json = await getNearestBus({
        stopId: targetStop.id,
        lat: targetStop.lat,
        lng: targetStop.lon
      });
      if (activeStopIdRef.current !== targetId) return;

      const parsed = [];
      (json?.busList || []).forEach((bus, idx) => {
        const code = String(bus.displayRouteCode || '').trim();
        const etaRaw = Number(bus.timeDiff);
        if (!code || !Number.isFinite(etaRaw) || etaRaw < 0) return;
        const stopDiffRaw = Number(bus.stopDiff);
        const stopDiff =
          Number.isFinite(stopDiffRaw) && stopDiffRaw >= 0 ? Math.round(stopDiffRaw) : null;
        const head = bus.headSign || bus.displayName || '';
        parsed.push({
          key: `${code}_${bus.direction}_${bus.busId || idx}`,
          code,
          direction: String(bus.direction ?? '0'),
          dest: destOf(head) || `Hat ${code}`,
          eta: Math.max(0, Math.round(etaRaw)),
          stopDiff,
          plate: String(bus.plate || bus.plateNumber || '').trim()
        });
      });
      parsed.sort(
        (a, b) =>
          a.eta - b.eta ||
          (a.stopDiff ?? 99) - (b.stopDiff ?? 99) ||
          a.code.localeCompare(b.code, 'tr')
      );

      setRows(parsed);
      setUpdatedAt(Date.now());
      setError('');
    } catch (e) {
      if (!silent && activeStopIdRef.current === targetId) {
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
  }, []);

  // Modal kapanınca seçili durağı ve listeyi sıfırla.
  useEffect(() => {
    if (!isOpen) {
      // oxlint-disable-next-line react/set-state-in-effect
      setSelectedStopId(null);
      setRows([]);
      setUpdatedAt(null);
      setLoading(false);
      setError('');
      setPickerOpen(false);
      setStopQuery('');
    }
  }, [isOpen]);

  // Durak seçiliyken 5 saniyede bir yaklaşan araçları yenile.
  useEffect(() => {
    activeStopIdRef.current = isOpen && stop?.id != null ? String(stop.id) : null;
    if (!isOpen || !stop) return undefined;
    // oxlint-disable-next-line react/set-state-in-effect
    loadStop(stop);
    const timer = setInterval(() => loadStop(stop, { silent: true }), 5000);
    return () => clearInterval(timer);
  }, [isOpen, stop, loadStop]);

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
    const list = q
      ? ALL_STOPS.filter((s) => normalize(s.fullName || s.name).includes(q))
      : ALL_STOPS;
    return list
      .map((s) => ({
        stop: s,
        dist: position ? haversine(position.lat, position.lon, s.lat, s.lon) : null
      }))
      .sort((a, b) => {
        if (q) {
          const ai = normalize(a.stop.name).indexOf(q) >= 0 ? 0 : 1;
          const bi = normalize(b.stop.name).indexOf(q) >= 0 ? 0 : 1;
          if (ai !== bi) return ai - bi;
        } else if (a.dist != null && b.dist != null) {
          return a.dist - b.dist;
        } else if ((a.dist != null) !== (b.dist != null)) {
          return a.dist != null ? -1 : 1;
        }
        return a.stop.name.localeCompare(b.stop.name, 'tr');
      })
      .slice(0, 50);
  }, [stopQuery, position]);

  const openPicker = () => {
    setStopQuery('');
    setPickerOpen(true);
  };

  const closePicker = () => {
    setPickerOpen(false);
    setStopQuery('');
  };

  const pickStop = (id) => {
    setSelectedStopId(id == null ? null : String(id));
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

  const openLiveForRow = (row) => {
    if (!row?.code) return;
    onShowLiveVehicles?.({
      code: row.code,
      color: getLineColor(row.code, etusLines[row.code]?.color)
    });
  };

  if (!isOpen) return null;

  const hero = rows[0] || null;
  const others = rows.slice(1);
  const initialLoading = loading && updatedAt == null && !error;
  const routeCodes = stop ? [...new Set(stop.routes || [])] : [];
  const statusTime = updatedAt
    ? `· ${fmtTime(updatedAt)}`
    : error
      ? '· Bağlanamadı'
      : loading
        ? '· Güncelleniyor…'
        : '· Bağlanıyor…';

  return (
    <div className="nerede-backdrop" onClick={onClose}>
      <div
        className="nerede-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nerede-title"
        onClick={(e) => e.stopPropagation()}
      >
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
            <h2 className="nerede-title" id="nerede-title">Nerede?</h2>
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
              <button
                type="button"
                className="nerede-stop-card"
                onClick={openPicker}
                aria-label={`Durak: ${stop.name}. Durak değiştir`}
              >
                <span className="nerede-stop-pin">
                  <MapPin size={19} />
                </span>
                <span className="nerede-stop-main">
                  <span className="nerede-stop-eyebrow">
                    {selectedStopId ? 'Seçili Durak' : 'En Yakın Durak'}
                  </span>
                  <span className="nerede-stop-name">{stop.name}</span>
                  <span className="nerede-stop-sub">
                    {stopDistance != null ? `${fmtDistance(stopDistance)} uzakta` : 'Durak'}
                  </span>
                </span>
                <span className="nerede-change-pill">Değiştir</span>
              </button>

              <div className="nerede-status-row">
                <span className="nerede-live-dot" aria-hidden="true" />
                <span className="nerede-status-label">Canlı</span>
                <span className="nerede-status-time" aria-live="polite">{statusTime}</span>
                <button
                  type="button"
                  className="nerede-refresh-btn"
                  onClick={() => loadStop(stop, { soft: true })}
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
                  <div className="nerede-skeleton" role="status" aria-label="Otobüsler getiriliyor">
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
                      onClick={() => loadStop(stop)}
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
                            backgroundColor: getLineColor(hero.code, etusLines[hero.code]?.color),
                            color: getLineInk(getLineColor(hero.code, etusLines[hero.code]?.color))
                          }}
                        >
                          {hero.code}
                        </span>
                        <div className="nerede-hero-main">
                          <span className="nerede-hero-eyebrow">Yaklaşan İlk Araç</span>
                          <div className="nerede-hero-dest">{hero.dest}</div>
                        </div>
                        <div className="nerede-hero-eta">
                          <b>{hero.eta <= 0 ? '<1' : hero.eta}</b>
                          <span>dk</span>
                        </div>
                      </div>

                      <div className="nerede-hero-info">
                        <span className="nerede-hero-stops">
                          <Bus size={14} />
                          <span>{stopsTextOf(hero.stopDiff) || 'Yaklaşıyor'}</span>
                        </span>
                        {hero.plate && <span className="nerede-hero-plate">{hero.plate}</span>}
                      </div>

                      <div className="nerede-hero-divider" />

                      <button
                        type="button"
                        className="nerede-map-btn"
                        onClick={() => openLiveForRow(hero)}
                        aria-label={`${hero.code} ${hero.dest}. Canlı haritada gör`}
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
                          <span className="nerede-count">{others.length}</span>
                        </div>
                        <div className="nerede-list">
                          {others.map((row) => {
                            const color = getLineColor(row.code, etusLines[row.code]?.color);
                            return (
                              <button
                                type="button"
                                key={row.key}
                                className="nerede-row"
                                onClick={() => openLiveForRow(row)}
                                aria-label={`${row.code} ${row.dest}, ${
                                  row.eta <= 0 ? '1 dakikadan az' : `${row.eta} dakika`
                                }. Canlı haritada gör`}
                              >
                                <span
                                  className="nerede-badge"
                                  style={{ backgroundColor: color, color: getLineInk(color) }}
                                >
                                  {row.code}
                                </span>
                                <span className="nerede-row-main">
                                  <span className="nerede-row-dest">{row.dest}</span>
                                  <span className="nerede-row-sub">
                                    {[stopsTextOf(row.stopDiff), row.plate]
                                      .filter(Boolean)
                                      .join(' · ') || 'Yaklaşıyor'}
                                  </span>
                                </span>
                                <span className="nerede-eta-pill">
                                  {row.eta <= 0 ? '<1' : row.eta} dk
                                </span>
                                <ChevronRight size={16} aria-hidden="true" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                ) : updatedAt != null ? (
                  <>
                    <div className="nerede-empty">
                      <span className="nerede-empty-icon">
                        <Bus size={22} />
                      </span>
                      <h3>Yaklaşan araç yok</h3>
                      <p>
                        Bu durağa yaklaşan canlı otobüs görünmüyor. Pano 5 saniyede bir otomatik
                        güncellenir.
                      </p>
                    </div>
                    {routeCodes.length > 0 && (
                      <div className="nerede-routes">
                        <span className="nerede-section-title">Bu Duraktan Geçen Hatlar</span>
                        <div className="nerede-route-chips">
                          {routeCodes.map((code) => {
                            const color = getLineColor(code, etusLines[code]?.color);
                            return (
                              <button
                                type="button"
                                key={code}
                                className="nerede-route-chip"
                                onClick={() => openLiveForRow({ code })}
                                aria-label={`${code} hattını canlı haritada gör`}
                              >
                                <span
                                  className="nerede-badge"
                                  style={{ backgroundColor: color, color: getLineInk(color) }}
                                >
                                  {code}
                                </span>
                                Canlı haritada gör
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="nerede-skeleton" role="status" aria-label="Otobüsler getiriliyor">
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
                    aria-label={`${pickerStop.name}${dist != null ? `, ${Math.round(dist)} metre` : ''}`}
                  >
                    <span className={`nerede-picker-icon ${selected ? 'selected' : ''}`}>
                      <MapPin size={15} />
                    </span>
                    <span className="nerede-picker-main">
                      <span className="nerede-picker-name">{pickerStop.name}</span>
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
