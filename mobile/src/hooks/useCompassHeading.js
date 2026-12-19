import { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { useIsFocused } from 'expo-router';

// Sadece ekran odaktayken pusulayı dinler; açı değişimini ~90 ms'de bir yayınlar.
export default function useCompassHeading() {
  const focused = useIsFocused();
  const [heading, setHeading] = useState(null);
  const lastRef = useRef({ value: null, at: 0 });

  useEffect(() => {
    if (!focused) return undefined;
    let cancelled = false;
    let sub = null;

    Location.watchHeadingAsync((value) => {
      if (cancelled) return;
      const deg = value.trueHeading >= 0 ? value.trueHeading : value.magHeading;
      if (!Number.isFinite(deg) || deg < 0) return;
      const now = Date.now();
      const last = lastRef.current;
      const diff = last.value == null ? 360 : Math.abs(((deg - last.value + 540) % 360) - 180);
      if (diff >= 2 || now - last.at >= 90) {
        lastRef.current = { value: deg, at: now };
        setHeading(deg);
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
