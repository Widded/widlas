import React, { useMemo } from 'react';
import { Polygon } from 'react-native-maps';

import useCompassHeading from '../hooks/useCompassHeading';
import { buildHeadingCone, coneRadiusForDelta } from '../lib/locationCone';

// Kullanıcı konumunda cihazın baktığı yöne bakan koni. Kendi pusula aboneliğini yönetir;
// böylece yön güncellemeleri yalnızca bu katmanı yeniden çizer.
export default function HeadingCone({
  latitude,
  longitude,
  mapDelta,
  heading: headingProp,
  fallbackHeading = 0
}) {
  const compassHeading = useCompassHeading();
  const heading = Number.isFinite(headingProp)
    ? headingProp
    : Number.isFinite(compassHeading)
      ? compassHeading
      : fallbackHeading;

  const coords = useMemo(
    () =>
      buildHeadingCone(
        latitude,
        longitude,
        heading,
        coneRadiusForDelta(mapDelta)
      ),
    [latitude, longitude, heading, mapDelta]
  );

  if (coords.length <= 2) return null;
  return (
    <Polygon
      coordinates={coords}
      fillColor="rgba(96, 165, 250, 0.22)"
      strokeColor="rgba(96, 165, 250, 0.2)"
      strokeWidth={1}
    />
  );
}
