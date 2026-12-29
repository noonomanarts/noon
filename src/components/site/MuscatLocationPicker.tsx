'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FiCheckCircle, FiCrosshair } from 'react-icons/fi';
import type { Map as MapLibreMap, Marker as MapLibreMarker, StyleSpecification } from 'maplibre-gl';

type DeliveryLocation = {
  lat: number;
  lng: number;
};

type MuscatLocationPickerProps = {
  locale: 'en' | 'ar';
  value: DeliveryLocation | null;
  onChange: (location: DeliveryLocation) => void;
  invalid?: boolean;
};

type MuscatBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

const MUSCAT_CENTER = {
  lng: 58.405922,
  lat: 23.588031,
} as const;

const MUSCAT_BOUNDS: MuscatBounds = {
  west: 58.03,
  south: 23.2,
  east: 58.95,
  north: 23.9,
};

const OSM_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap Contributors',
    },
  },
  layers: [
    {
      id: 'osm',
      type: 'raster',
      source: 'osm',
    },
  ],
};

function clampToMuscat(location: DeliveryLocation): DeliveryLocation {
  const lng = Math.min(MUSCAT_BOUNDS.east, Math.max(MUSCAT_BOUNDS.west, location.lng));
  const lat = Math.min(MUSCAT_BOUNDS.north, Math.max(MUSCAT_BOUNDS.south, location.lat));
  return { lat, lng };
}

function isInsideMuscat(location: DeliveryLocation): boolean {
  return (
    location.lng >= MUSCAT_BOUNDS.west &&
    location.lng <= MUSCAT_BOUNDS.east &&
    location.lat >= MUSCAT_BOUNDS.south &&
    location.lat <= MUSCAT_BOUNDS.north
  );
}

export function MuscatLocationPicker({ locale, value, onChange, invalid = false }: MuscatLocationPickerProps) {
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const valueRef = useRef(value);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<MapLibreMarker | null>(null);
  const maplibreRef = useRef<typeof import('maplibre-gl') | null>(null);
  const onChangeRef = useRef(onChange);

  onChangeRef.current = onChange;
  valueRef.current = value;

  const mapTexts = useMemo(() => {
    const isArabic = locale === 'ar';
    return {
      title: isArabic ? 'مكان التوصيل' : 'Delivery place',
      hint: isArabic ? 'اضغط الزر، أو اضغط على مكان بيتك في الخريطة.' : 'Press the button, or tap your home on the map.',
      useMine: isArabic ? 'استخدم موقعي الحالي' : 'Use my current location',
      locating: isArabic ? 'جاري تحديد موقعك...' : 'Finding your location...',
      selected: isArabic ? 'تم تحديد المكان' : 'Place selected',
      outside: isArabic ? 'موقعك الحالي خارج مسقط. اضغط على مكان التوصيل في الخريطة.' : 'You are outside Muscat now. Tap the delivery place on the map.',
      failed: isArabic ? 'لم نتمكن من معرفة موقعك. اضغط على بيتك في الخريطة.' : 'We could not find your location. Tap your home on the map.',
    };
  }, [locale]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return;
    }

    let active = true;

    const setupMap = async () => {
      const maplibregl = await import('maplibre-gl');
      if (!active || !mapContainerRef.current) return;

      maplibreRef.current = maplibregl;

      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: OSM_STYLE,
        center: [MUSCAT_CENTER.lng, MUSCAT_CENTER.lat],
        zoom: 10.6,
        minZoom: 9.7,
        maxZoom: 18,
        maxBounds: [
          [MUSCAT_BOUNDS.west, MUSCAT_BOUNDS.south],
          [MUSCAT_BOUNDS.east, MUSCAT_BOUNDS.north],
        ],
        attributionControl: false,
        dragRotate: false,
        touchPitch: false,
      });

      mapRef.current = map;

      const ensureMarker = (nextLocation: DeliveryLocation) => {
        const markerLocation = clampToMuscat(nextLocation);

        if (!markerRef.current) {
          const markerEl = document.createElement('div');
          markerEl.style.width = '18px';
          markerEl.style.height = '18px';
          markerEl.style.borderRadius = '9999px';
          markerEl.style.background = 'var(--noon-coral)';
          markerEl.style.border = '2px solid #ffffff';
          markerEl.style.boxShadow = '0 0 0 6px rgba(247, 125, 107, 0.28)';

          markerRef.current = new maplibregl.Marker({
            element: markerEl,
            draggable: true,
          })
            .setLngLat([markerLocation.lng, markerLocation.lat])
            .addTo(map);

          markerRef.current.on('dragend', () => {
            const dragged = markerRef.current?.getLngLat();
            if (!dragged) return;
            const clamped = clampToMuscat({ lat: dragged.lat, lng: dragged.lng });
            markerRef.current?.setLngLat([clamped.lng, clamped.lat]);
            onChangeRef.current(clamped);
          });
        } else {
          markerRef.current.setLngLat([markerLocation.lng, markerLocation.lat]);
        }

        onChangeRef.current(markerLocation);
      };

      map.on('click', (event) => {
        setLocateError(null);
        ensureMarker({ lat: event.lngLat.lat, lng: event.lngLat.lng });
      });

      // A place chosen before the map finished loading (restored draft or GPS).
      if (valueRef.current) {
        ensureMarker(valueRef.current);
        map.jumpTo({ center: [valueRef.current.lng, valueRef.current.lat], zoom: 14 });
      }
    };

    void setupMap();

    return () => {
      active = false;
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      maplibreRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl) return;

    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    const clamped = clampToMuscat(value);

    if (!markerRef.current) {
      const markerEl = document.createElement('div');
      markerEl.style.width = '18px';
      markerEl.style.height = '18px';
      markerEl.style.borderRadius = '9999px';
      markerEl.style.background = 'var(--noon-coral)';
      markerEl.style.border = '2px solid #ffffff';
      markerEl.style.boxShadow = '0 0 0 6px rgba(247, 125, 107, 0.28)';

      markerRef.current = new maplibregl.Marker({
        element: markerEl,
        draggable: true,
      })
        .setLngLat([clamped.lng, clamped.lat])
        .addTo(map);

      markerRef.current.on('dragend', () => {
        const dragged = markerRef.current?.getLngLat();
        if (!dragged) return;
        const next = clampToMuscat({ lat: dragged.lat, lng: dragged.lng });
        markerRef.current?.setLngLat([next.lng, next.lat]);
        onChangeRef.current(next);
      });
    } else {
      markerRef.current.setLngLat([clamped.lng, clamped.lat]);
    }
  }, [value]);

  const locateMe = () => {
    setLocateError(null);
    if (!navigator.geolocation) {
      setLocateError(mapTexts.failed);
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const next = { lat: position.coords.latitude, lng: position.coords.longitude };
        if (!isInsideMuscat(next)) {
          setLocateError(mapTexts.outside);
          return;
        }
        onChangeRef.current(next);
        mapRef.current?.easeTo({ center: [next.lng, next.lat], zoom: 15 });
      },
      () => {
        setLocating(false);
        setLocateError(mapTexts.failed);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="text-base font-semibold text-[color:var(--text)]">{mapTexts.title}</p>
        <p className="mt-1 text-base text-[color:var(--text-muted)]">{mapTexts.hint}</p>
      </div>
      <button
        type="button"
        onClick={locateMe}
        disabled={locating}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 border border-[color:var(--primary)] bg-[color:var(--surface)] px-4 text-base font-bold text-[color:var(--primary)] transition hover:bg-[color:var(--muted)] disabled:opacity-60"
      >
        <FiCrosshair className="size-5" aria-hidden="true" />
        {locating ? mapTexts.locating : mapTexts.useMine}
      </button>
      {locateError ? <p role="alert" className="text-base font-medium text-rose-700 dark:text-rose-300">{locateError}</p> : null}
      <div className={`overflow-hidden border bg-[color:var(--muted)] ${invalid ? 'border-rose-700' : 'border-[color:var(--input-border)]'}`}>
        <div ref={mapContainerRef} className="h-64 w-full sm:h-72" />
      </div>
      {value ? (
        <p role="status" className="flex items-center gap-2 text-base font-semibold text-emerald-700 dark:text-emerald-300">
          <FiCheckCircle className="size-5 shrink-0" aria-hidden="true" />
          {mapTexts.selected}
        </p>
      ) : null}
    </div>
  );
}
