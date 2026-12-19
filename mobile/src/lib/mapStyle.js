import { Platform } from 'react-native';
import { PROVIDER_GOOGLE } from 'react-native-maps';

export const INITIAL_REGION = {
  latitude: 41.6771,
  longitude: 26.5557,
  latitudeDelta: 0.075,
  longitudeDelta: 0.075
};

// Android Google Maps için koyu stil (iOS'ta Apple Maps userInterfaceStyle ile kararır).
export const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#161b22' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9aa3af' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#11151b' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#2b3340' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#141920' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#181f28' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#8b95a3' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#14231c' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#28313d' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3a4656' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#1e2631' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1a24' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5b7a8c' }] }
];

export const mapProvider = Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined;
export const mapCustomStyle = Platform.OS === 'android' ? DARK_MAP_STYLE : undefined;
export const mapType = Platform.OS === 'ios' ? 'mutedStandard' : 'standard';
