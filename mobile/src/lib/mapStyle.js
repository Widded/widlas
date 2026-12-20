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
  { elementType: 'geometry', stylers: [{ color: '#101716' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9aa9a5' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0d1413' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#243130' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#0e1514' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#131b1a' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#8fa39e' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#10221b' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#263130' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#35433f' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#c7d4d0' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#1a2423' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0c1b25' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5c7c88' }] }
];

export const mapProvider = Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined;
export const mapCustomStyle = Platform.OS === 'android' ? DARK_MAP_STYLE : undefined;
export const mapType = Platform.OS === 'ios' ? 'mutedStandard' : 'standard';
