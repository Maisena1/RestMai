import { useContext } from 'react';
import { LocationContext } from './LocationContext';

export function useLocationSettings() {
  const context = useContext(LocationContext);
  if (!context) {
    throw new Error('useLocationSettings debe usarse dentro de LocationProvider');
  }
  return context;
}
