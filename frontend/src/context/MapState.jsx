import { createContext, useContext, useState } from 'react';

const MapStateContext = createContext(null);

const initialState = {
  selectedCommuneCode: null,
  selectedHazard: null,
  layers: { communes: true, rivers: true },
  opacity: { rivers: 75 },
  basemap: 'topographic',
  territoryFocus: true,
  bounds: null,
  dateRange: { start: null, end: null },
};

export function MapStateProvider({ children }) {
  const [state, setState] = useState(initialState);
  const [conversation, setConversation] = useState([]);

  return (
    <MapStateContext.Provider value={{ state, setState, conversation, setConversation }}>
      {children}
    </MapStateContext.Provider>
  );
}

export function useMapState() {
  const context = useContext(MapStateContext);
  if (!context) throw new Error('Map state requires MapStateProvider.');
  return context;
}
