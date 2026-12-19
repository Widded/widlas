import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

// Eski /stop-live bağlantıları artık tek durak ekranı olan /live'a gider.
export default function StopLiveRedirect() {
  const params = useLocalSearchParams();
  const rawStopId = params.stopId;
  const stopId = Array.isArray(rawStopId) ? rawStopId[0] : rawStopId;
  return (
    <Redirect
      href={{
        pathname: '/live',
        params: stopId ? { stopId: String(stopId) } : {}
      }}
    />
  );
}
