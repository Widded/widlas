import { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { useIsFocused } from 'expo-router';

// Sadece ekran odaktayken pusulayı dinler; açı değişimini ~90 ms'de bir yayınlar.
export default function useCompassHeading() {
  const focused = useIsFocused();
  const [heading, setHeading] = useState(null);
  const smoothRef = useRef(null);
  const lastAtRef = useRef(0);

  useEffect(() => {
    if (!focused) return undefined;
    let cancelled = false;
    let sub = null;

    Location.watchHeadingAsync((value) => {
      if (cancelled) return;
      const deg = value.trueHeading >= 0 ? value.trueHeading : value.magHeading;
      if (!Number.isFinite(deg) || deg < 0) return;
      const now = Date.now();
      if (smoothRef.current == null) {
        smoothRef.current = deg;
        lastAtRef.current = now;
        setHeading(deg);
        return;
      }
      const delta = ((deg - smoothRef.current + 540) % 360) - 180;
      // Büyük yön değişiminde anında dön, küçük titreşimleri yumuşat.
      if (Math.abs(delta) > 60) smoothRef.current = deg;
      else smoothRef.current = (smoothRef.current + delta * 0.45 + 360) % 360;
      // En fazla ~25 fps yayınla; JS/native harita güncellemesini boğmadan akıcı kalsın.
      if (now - lastAtRef.current >= 40) {
        lastAtRef.current = now;
        setHeading(smoothRef.current);
      }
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
  }, [focused]);

  return heading;
}
