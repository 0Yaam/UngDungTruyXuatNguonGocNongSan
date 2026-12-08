import React, { useEffect, useMemo } from 'react';
import L from 'leaflet';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './map.css';
import {
  borderRadius,
  colors,
  shadows,
  spacing,
  typography,
} from '../../core/theme';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  createMapPinIcon,
  formatCoordinate,
  hasValidCoordinates,
  type Coordinates,
} from './mapUtils';

interface FarmingAreaMapProps {
  coordinates?: Coordinates;
  title?: string;
  address?: string;
  hideAddress?: boolean;
  height?: number;
  interactive?: boolean;
}

const markerIcon = createMapPinIcon();

const MapCenterSync: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], map.getZoom(), { animate: false });
  }, [lat, lng, map]);
  return null;
};

const FarmingAreaMap: React.FC<FarmingAreaMapProps> = ({
  coordinates,
  title = 'Bản đồ vùng trồng',
  address,
  hideAddress = false,
  height = 220,
  interactive = false,
}) => {
  const center = hasValidCoordinates(coordinates)
    ? coordinates
    : DEFAULT_MAP_CENTER;

  const mapLink = useMemo(
    () =>
      `https://www.openstreetmap.org/?mlat=${center.lat}&mlon=${center.lng}#map=15/${center.lat}/${center.lng}`,
    [center]
  );

  return (
    <div className="agri-map">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: spacing[3],
          flexWrap: 'nowrap',
          marginBottom: spacing[3],
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontWeight: typography.weights.semibold,
              color: colors.textPrimary,
              marginBottom: hideAddress ? 0 : spacing[1],
            }}
          >
            {title}
          </div>
          {!hideAddress && (
            <div
              style={{
                fontSize: typography.sizes.xs,
                color: colors.textSecondary,
                lineHeight: 1.45,
              }}
            >
              {address || 'Chưa có địa chỉ cụ thể cho vị trí này.'}
            </div>
          )}
        </div>
        {hasValidCoordinates(coordinates) && (
          <a
            href={mapLink}
            target="_blank"
            rel="noreferrer"
            style={{
              color: colors.primary[700],
              textDecoration: 'none',
              fontWeight: typography.weights.semibold,
              fontSize: typography.sizes.xs,
              whiteSpace: 'nowrap',
              flexShrink: 0,
              marginTop: 2,
            }}
          >
            Mở bản đồ lớn ↗
          </a>
        )}
      </div>

      <div
        style={{
          position: 'relative',
          height,
          borderRadius: borderRadius['2xl'],
          overflow: 'hidden',
          border: `1px solid ${colors.neutral[200]}`,
          boxShadow: shadows.md,
        }}
      >
        <MapContainer
          center={[center.lat, center.lng]}
          zoom={DEFAULT_MAP_ZOOM}
          scrollWheelZoom={interactive}
          dragging={interactive}
          zoomControl={interactive}
          doubleClickZoom={interactive}
          attributionControl
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
          <MapCenterSync lat={center.lat} lng={center.lng} />
          {hasValidCoordinates(coordinates) && (
            <Marker
              position={[coordinates.lat, coordinates.lng]}
              icon={markerIcon as L.Icon | L.DivIcon}
            />
          )}
        </MapContainer>

        {!hasValidCoordinates(coordinates) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 500,
              background:
                'linear-gradient(180deg, rgba(244, 247, 244, 0.94) 0%, rgba(235, 244, 236, 0.94) 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: spacing[6],
              textAlign: 'center',
            }}
          >
            <div style={{ maxWidth: 360 }}>
              <div
                style={{
                  fontSize: typography.sizes.lg,
                  fontWeight: typography.weights.semibold,
                  color: colors.textPrimary,
                  marginBottom: spacing[2],
                }}
              >
                Chưa có tọa độ
              </div>
              <div
                style={{
                  fontSize: typography.sizes.sm,
                  lineHeight: 1.7,
                  color: colors.textSecondary,
                }}
              >
                Nhập địa chỉ hoặc chọn vị trí trên bản đồ để hiển thị vùng trồng
                một cách trực quan.
              </div>
            </div>
          </div>
        )}
      </div>

      {hasValidCoordinates(coordinates) && (
        <div
          style={{
            display: 'flex',
            gap: spacing[2],
            flexWrap: 'wrap',
            marginTop: spacing[3],
          }}
        >
          <span
            style={{
              background: colors.primary[50],
              color: colors.primary[700],
              borderRadius: borderRadius.full,
              padding: `${spacing[1]} ${spacing[3]}`,
              fontSize: typography.sizes.xs,
              fontWeight: typography.weights.semibold,
            }}
          >
            Lat: {formatCoordinate(coordinates.lat)}
          </span>
          <span
            style={{
              background: colors.neutral[100],
              color: colors.textSecondary,
              borderRadius: borderRadius.full,
              padding: `${spacing[1]} ${spacing[3]}`,
              fontSize: typography.sizes.xs,
              fontWeight: typography.weights.semibold,
            }}
          >
            Lng: {formatCoordinate(coordinates.lng)}
          </span>
        </div>
      )}
    </div>
  );
};

export default FarmingAreaMap;
