import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  MapPin,
  ArrowUpDown,
  Bus,
  Bookmark,
  Clock,
  ChevronRight,
  Crosshair
} from 'lucide-react';
import { searchPlacesOnline } from '../services/api';
import { POPULAR_PLACES } from '../data/popularPlaces';
import { etusLines } from '../data/db';
import { getLineColor } from '../lib/lineColors';
import { loadSavedPlaces } from '../lib/savedPlaces';
import { loadRecentPlaces } from '../lib/recentPlaces';

const quickPickHints = (focus) => ({
  konumum:
    focus === 'to'
      ? 'Varış noktasını mevcut konumun yapar'
      : 'Kalkış noktasını mevcut konumun yapar',
  harita:
    focus === 'to'
      ? 'Haritada varış noktası seçersin'
      : 'Haritada kalkış noktası seçersin'
});

const PLACEHOLDER_QUERIES = ['Konumunuz', 'Mevcut Konumunuz', 'Mevcut Konum', 'Mevcut Konumum', 'Konumum'];
const isPlaceholderQuery = (query) =>
  !query || query.trim().length < 2 || PLACEHOLDER_QUERIES.includes(query);

export default function SearchModal({
  isOpen,
  onClose,
  targetType = 'to',
  fromLocation,
  toLocation,
  onSelectLocation,
  onUseMyLocation,
  onSelectFromMap,
  onSwapLocations,
  onSelectLine,
  userLocation
}) {
  const [activeTab, setActiveTab] = useState(targetType);
  const [fromQuery, setFromQuery] = useState(fromLocation?.name || '');
  const [toQuery, setToQuery] = useState(toLocation?.name || '');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState([]);
  const [recentPlaces, setRecentPlaces] = useState([]);
  // Odaklı alan ('from' | 'to' | null) — hızlı seçim butonlarının hedefi ve görsel vurgu için.
  const [focusedField, setFocusedField] = useState(targetType);

  const toInputRef = useRef(null);
  const fromInputRef = useRef(null);
  // Sheet ve viewport: klavye açılınca sheet, görünür alana göre daraltılıp yükseltilir
  const sheetRef = useRef(null);
  // Live truth: hangi input odaklı? (focus'ta set, blur'da temizlenir)
  const focusedFieldRef = useRef(targetType);
  // Quick-pick'te kullanılacak anlık değer (pointerdown, blur'dan önce yakalanır)
  const quickPickTargetRef = useRef(targetType);
  const debounceTimer = useRef(null);
  const abortRef = useRef(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!isOpen) return;

    // oxlint-disable-next-line react/set-state-in-effect
    setActiveTab(targetType);
    quickPickTargetRef.current = targetType;
    focusedFieldRef.current = targetType;
    // oxlint-disable-next-line react/set-state-in-effect
    setFocusedField(targetType);
    setFromQuery(fromLocation?.name || '');
    setToQuery(toLocation?.name || '');
    setSearchResults([]);
    setIsSearching(false);
    // Klavyenin ilk dokunuşta açılabilmesi için programatik odak ertelenmez;
    // input'a autoFocus verildi, burada yalnızca state senkronize edilir.
    // Prop değerleri yalnızca modal açılırken senkronize edilmeli; açıkken
    // "Konumum" seçimi formu sıfırlamasın.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, targetType]);

  useEffect(() => {
    if (!isOpen) return;
    // oxlint-disable-next-line react/set-state-in-effect
    setSavedPlaces(loadSavedPlaces());
    // oxlint-disable-next-line react/set-state-in-effect
    setRecentPlaces(loadRecentPlaces());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const activeQuery = activeTab === 'from' ? fromQuery : toQuery;
  const hasQuery = !isPlaceholderQuery(activeQuery);
  const lineQuery = String(activeQuery || '').trim().toLocaleLowerCase('tr');
  const lineMatches = activeTab === 'to' && /^[0-9k][0-9a-z]{0,3}$/.test(lineQuery)
    ? Object.values(etusLines)
        .filter((line) => line.code.toLocaleLowerCase('tr').startsWith(lineQuery))
        .slice(0, 5)
    : [];

  const handleInputFocus = (field) => {
    focusedFieldRef.current = field;
    quickPickTargetRef.current = field;
    setFocusedField(field);
    setActiveTab(field);
  };

  const handleInputBlur = () => {
    // Odak gitti; tıklama sırasında hedef snapshot'ı pointerdown'da alındı.
    focusedFieldRef.current = null;
    setFocusedField(null);
  };

  const captureQuickPickTarget = () => {
    quickPickTargetRef.current = focusedFieldRef.current;
  };

  // Klavye açıldığında sheet görünür alan (visualViewport) içinde kalsın.
  useEffect(() => {
    if (!isOpen) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const backdrop = sheetRef.current?.parentElement;
    const sheet = sheetRef.current;
    if (!backdrop || !sheet) return;

    const apply = () => {
      // Sheet ve arka plan tamamen görünür alan içinde kalır; altında harita görünmez.
      const visibleH = vv.height;
      sheet.style.maxHeight = `${visibleH}px`;
      backdrop.style.height = `${visibleH}px`;
      document.documentElement.style.setProperty('--kb-offset', `${Math.max(0, window.innerHeight - visibleH)}px`);
    };

    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
      sheet.style.maxHeight = '';
      backdrop.style.height = '';
      document.documentElement.style.setProperty('--kb-offset', '0px');
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    abortRef.current?.abort();
    const requestId = ++requestIdRef.current;

    if (isPlaceholderQuery(activeQuery)) {
      // oxlint-disable-next-line react/set-state-in-effect
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsSearching(true);

    debounceTimer.current = setTimeout(async () => {
      try {
        const results = await searchPlacesOnline(activeQuery, {
          signal: controller.signal,
          userLocation
        });
        if (controller.signal.aborted || requestId !== requestIdRef.current) return;
        setSearchResults(results);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        console.error('Search error:', err);
        if (requestId === requestIdRef.current) setSearchResults([]);
      } finally {
        if (requestId === requestIdRef.current) setIsSearching(false);
      }
    }, 280);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      controller.abort();
    };
    // Koordinat değişimine göre yeniden ara; userLocation objesi her GPS
    // güncellemesinde yeni referans olduğu için objeyi bağımlılık yapmıyoruz.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuery, activeTab, isOpen, userLocation?.lat, userLocation?.lon]);

  if (!isOpen) return null;

  const handleSwap = () => {
    const tempF = fromQuery;
    setFromQuery(toQuery);
    setToQuery(tempF);
    setActiveTab((prev) => (prev === 'from' ? 'to' : 'from'));

    // Sadece metni değil, gerçek kalkış/varış noktalarını da değiştir.
    // Aksi halde rota ters çevrilmiş gibi görünür ama aynı durak/koordinatlar kullanılır.
    if (onSwapLocations && fromLocation?.lat && fromLocation?.lon && toLocation?.lat && toLocation?.lon) {
      onClose();
      onSwapLocations();
    }
  };

  const handleSelectPlace = (place) => {
    onSelectLocation(place, activeTab);
    onClose();
  };

  const handleSelectLine = (line) => {
    onSelectLine?.(line);
    onClose();
  };

  const handleUseMyLocation = async () => {
    if (isLocating || !onUseMyLocation) return;
    setIsLocating(true);
    // Odak yoksa (null) kalkışı, odaklı alan varsa o inputu ayarlar.
    // Pointerdown anındaki değer kullanılır (blur zaten state'i düşürmüş olabilir).
    const target = quickPickTargetRef.current;
    const place = await onUseMyLocation(target);
    setIsLocating(false);

    if (!place) return;

    if (target === 'to') {
      onClose();
    } else {
      setFromQuery(place.name || 'Mevcut Konumum');
      if (target === 'from') {
        onClose();
      }
    }
  };

  const handleSelectFromMap = () => {
    if (!onSelectFromMap) return;
    // Odaklı alan varsa haritada o nokta seçilir; odak yoksa kalkış varsayılan.
    const mapTarget = quickPickTargetRef.current || 'from';
    onSelectFromMap(mapTarget);
    onClose();
  };

  // Konum seçimi olduğu için hat sonuçlarını listede gösterme.
  const locationResults = searchResults.filter((item) => item.type !== 'line');

  const handleInputKeyDown = (event) => {
    if (event.key === 'Enter') {
      const first = locationResults[0];
      if (first) {
        event.preventDefault();
        handleSelectPlace(first);
        return;
      }
      if (lineMatches[0]) {
        event.preventDefault();
        handleSelectLine(lineMatches[0]);
      }
    }
  };

  const renderResult = (item, idx) => (
    <button
      type="button"
      key={`res_${idx}_${item.name}`}
      className="search-result-item"
      style={{ animationDelay: `${Math.min(idx, 8) * 24}ms` }}
      onClick={() => handleSelectPlace(item)}
    >
      <span
        className="search-item-badge-icon"
        style={{ backgroundColor: 'rgba(255, 255, 255, 0.06)', color: 'var(--text-muted)' }}
      >
        {item.type === 'stop' ? <Bus size={17} /> : <MapPin size={17} />}
      </span>

      <span className="search-item-info">
        <span className="search-item-name">{item.name}</span>
        <span className="search-item-sub">
          {item.detail || (item.type === 'stop' ? 'ETUS Durağı' : 'Edirne')}
        </span>
      </span>

      <ChevronRight size={16} className="search-item-arrow" />
    </button>
  );

  return (
    <div className="search-modal-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="search-modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Konum ara"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="search-modal-grabber-box">
          <div className="search-modal-grabber" />
        </div>

        <div className="search-modal-header">
          <div className="search-modal-heading">
            <span className="search-modal-eyebrow">
              {/* Odaklı alana göre başlık değişir; odak yoksa modal açılış hedefi */}
              {focusedField === 'to' ? 'Varış' : focusedField === 'from' ? 'Kalkış' : (activeTab === 'from' ? 'Kalkış' : 'Varış')}
            </span>
            <h2 className="search-modal-title">
              {focusedField === 'to' ? 'Nereye?' : focusedField === 'from' ? 'Nereden?' : (activeTab === 'from' ? 'Nereden?' : 'Nereye?')}
            </h2>
          </div>
          <button className="search-modal-close-btn" onClick={onClose} title="Kapat" aria-label="Kapat">
            <X size={19} />
          </button>
        </div>

        <div className="search-inputs-stack">
          <div className={`search-input-pill ${focusedField === 'from' ? 'is-active' : ''}`}>
            <span className="search-input-dot origin-dot" />
            <div className="search-input-body">
              <label className="search-input-label" htmlFor="search-from-input">Nereden</label>
              <input
                id="search-from-input"
                ref={fromInputRef}
                type="text"
                autoFocus={targetType === 'from'}
                placeholder="Başlangıç noktası"
                value={fromQuery}
                onChange={(e) => {
                  setFromQuery(e.target.value);
                  setActiveTab('from');
                }}
                onFocus={() => handleInputFocus('from')}
                onBlur={handleInputBlur}
                onKeyDown={handleInputKeyDown}
                className="search-text-input"
                autoComplete="off"
              />
            </div>
            {fromQuery && (
              <button
                className="search-clear-input-btn"
                onClick={() => setFromQuery('')}
                aria-label="Kalkış noktasını temizle"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <button
            className="search-swap-fab"
            onClick={handleSwap}
            title="Yer değiştir"
            aria-label="Kalkış ve varışı yer değiştir"
          >
            <ArrowUpDown size={14} />
          </button>

          <div className={`search-input-pill ${focusedField === 'to' ? 'is-active' : ''}`}>
            <span className="search-input-dot dest-dot" />
            <div className="search-input-body">
              <label className="search-input-label" htmlFor="search-to-input">Nereye</label>
              <input
                id="search-to-input"
                ref={toInputRef}
                type="text"
                autoFocus={targetType === 'to'}
                placeholder="Durak, yer veya hat ara"
                value={toQuery}
                onChange={(e) => {
                  setToQuery(e.target.value);
                  setActiveTab('to');
                }}
                onFocus={() => handleInputFocus('to')}
                onBlur={handleInputBlur}
                onKeyDown={handleInputKeyDown}
                className="search-text-input"
                autoComplete="off"
              />
            </div>
            {toQuery && (
              <button
                className="search-clear-input-btn"
                onClick={() => setToQuery('')}
                aria-label="Varış noktasını temizle"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="search-results-container">
          {isSearching && (
            <div className="search-skeleton-list" aria-hidden="true">
              {[0, 1].map((i) => (
                <div className="search-skeleton-row" key={i}>
                  <span className="search-skeleton-icon" />
                  <div className="search-skeleton-lines">
                    <span className="search-skeleton-line w1" />
                    <span className="search-skeleton-line w2" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isSearching && lineMatches.length > 0 && (
            <div className="search-line-section">
              <div className="search-default-label">Hatlar</div>
              <div className="search-results-list">
                {lineMatches.map((line) => (
                  <button
                    type="button"
                    key={`line_${line.code}`}
                    className="search-result-item"
                    onClick={() => handleSelectLine(line)}
                  >
                    <span
                      className="search-line-badge"
                      style={{ backgroundColor: getLineColor(line.code, line.color) }}
                    >
                      {line.code}
                    </span>
                    <span className="search-item-info">
                      <span className="search-item-name">{line.directions?.[0]?.headSign || `Hat ${line.code}`}</span>
                      <span className="search-item-sub">
                        {line.directions?.length || 1} yön · Güzergahı haritada gör
                      </span>
                    </span>
                    <ChevronRight size={16} className="search-item-arrow" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isSearching && hasQuery && locationResults.length > 0 && (
            <div className="search-results-list">
              {locationResults.map(renderResult)}
            </div>
          )}

          {!isSearching && hasQuery && locationResults.length === 0 && lineMatches.length === 0 && (
            <div className="search-empty-state">
              <div className="search-empty-icon">
                <Search size={24} />
              </div>
              <p className="search-empty-title">Sonuç bulunamadı</p>
              <p className="search-empty-sub">
                Farklı bir isim deneyin veya haritadan bir noktaya dokunun.
              </p>
            </div>
          )}

          {!isSearching && !hasQuery && lineMatches.length === 0 && (
            <div className="search-default-state">
              {savedPlaces.length > 0 && (
                <div className="search-chip-section">
                  <div className="search-default-label">Kaydedilenler</div>
                  <div className="search-chip-row">
                    {savedPlaces.slice(0, 6).map((place, idx) => (
                      <button
                        type="button"
                        key={`saved_${idx}_${place.name}`}
                        className="search-chip"
                        onClick={() => handleSelectPlace(place)}
                        title={place.name}
                      >
                        <Bookmark size={12} />
                        <span>{place.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {recentPlaces.length > 0 && (
                <div className="search-chip-section">
                  <div className="search-default-label">Son aramalar</div>
                  <div className="search-chip-row">
                    {recentPlaces
                      .filter((place) => !savedPlaces.some((saved) => saved.name === place.name))
                      .slice(0, 6)
                      .map((place, idx) => (
                        <button
                          type="button"
                          key={`recent_${idx}_${place.name}`}
                          className="search-chip"
                          onClick={() => handleSelectPlace(place)}
                          title={place.name}
                        >
                          <Clock size={12} />
                          <span>{place.name}</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              <div className="search-default-label">Popüler noktalar</div>
              <div className="search-quick-picks">
                <button
                  type="button"
                  className="search-quick-pick"
                  onPointerDown={captureQuickPickTarget}
                  onClick={handleUseMyLocation}
                  disabled={isLocating}
                >
                  <span className="search-quick-pick-icon">
                    {isLocating ? <span className="search-spinner" /> : <Crosshair size={18} />}
                  </span>
                  <span className="search-quick-pick-text">
                    <b>{isLocating ? 'Konum alınıyor…' : 'Konumum'}</b>
                    <small>{quickPickHints(focusedField).konumum}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="search-quick-pick"
                  onPointerDown={captureQuickPickTarget}
                  onClick={handleSelectFromMap}
                >
                  <span className="search-quick-pick-icon">
                    <MapPin size={18} />
                  </span>
                  <span className="search-quick-pick-text">
                    <b>Haritadan Seç</b>
                    <small>{quickPickHints(focusedField).harita}</small>
                  </span>
                </button>
              </div>

              <div className="search-results-list">
                {POPULAR_PLACES.map((place, idx) => (
                  <button
                    type="button"
                    key={place.id}
                    className="search-result-item"
                    style={{ animationDelay: `${idx * 24}ms` }}
                    onClick={() => handleSelectPlace(place)}
                  >
                    <span className="search-item-badge-icon recent-icon">
                      <MapPin size={17} />
                    </span>
                    <span className="search-item-info">
                      <span className="search-item-name">{place.name}</span>
                      <span className="search-item-sub">{place.subtitle}</span>
                    </span>
                    <ChevronRight size={16} className="search-item-arrow" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
