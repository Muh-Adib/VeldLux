import type { AtmospherePreset, AtmosphereSettings, LightingScenarioPreset } from './types';

export interface LightingScenarioMeta {
  id: LightingScenarioPreset;
  label: string;
  ambientLux: number;
  description: string;
}

export const LIGHTING_SCENARIO_PRESETS: Record<
  Exclude<LightingScenarioPreset, 'custom'>,
  LightingScenarioMeta
> = {
  'dark-room': {
    id: 'dark-room',
    label: 'Blackout / Dark Room (2 lx)',
    ambientLux: 2,
    description: 'Blackout terkontrol (lampu kerja & umum mati, hanya safety glow).',
  },
  'outdoor-night': {
    id: 'outdoor-night',
    label: 'Malam / Outdoor Night (15 lx)',
    ambientLux: 15,
    description: 'Lingkungan malam dengan cahaya latar rendah dari koridor / sekeliling.',
  },
  'indoor-dim': {
    id: 'indoor-dim',
    label: 'Rehearsal / Indoor Dim (30 lx)',
    ambientLux: 30,
    description: 'Kondisi latihan atau galeri temaram dengan lampu keselamatan aktif.',
  },
  'indoor-bright': {
    id: 'indoor-bright',
    label: 'Artificial Lights ON / Indoor Bright (200 lx)',
    ambientLux: 200,
    description: 'Lampu ruangan / atrium dinyalakan penuh.',
  },
  'dusk-twilight': {
    id: 'dusk-twilight',
    label: 'Senja / Dusk Twilight (350 lx)',
    ambientLux: 350,
    description: 'Cahaya senja atau area semi-terbuka sebelum gelap penuh.',
  },
  'overcast-daylight': {
    id: 'overcast-daylight',
    label: 'Siang Mendung / Overcast (5.000 lx)',
    ambientLux: 5000,
    description: 'Siang hari berawan / area teduh dekat bukaan besar.',
  },
  'bright-daylight': {
    id: 'bright-daylight',
    label: 'Siang Terang / Bright Daylight (25.000 lx)',
    ambientLux: 25000,
    description: 'Cahaya siang terbuka langsung (proyeksi tidak terbaca).',
  },
};

export interface AtmospherePresetMeta {
  id: Exclude<AtmospherePreset, 'custom'>;
  label: string;
  relativeHumidityPct: number;
  fogDensity: number;
  visibilityM: number | null;
  temperatureC: number;
  aerosolKind: 'clear-air' | 'water-mist' | 'theatrical-haze' | 'dense-fog';
  note: string;
}

export const ATMOSPHERE_PRESETS: Record<
  Exclude<AtmospherePreset, 'custom'>,
  AtmospherePresetMeta
> = {
  'dry-indoor': {
    id: 'dry-indoor',
    label: 'Clear Air / AC Indoor (RH 45%)',
    relativeHumidityPct: 45,
    fogDensity: 0,
    visibilityM: null,
    temperatureC: 23,
    aerosolKind: 'clear-air',
    note: 'Udara jernih tanpa partikel kabut/aerosol (atenuasi optik ≈ 0 pada jarak indoor).',
  },
  'humid-waterpark': {
    id: 'humid-waterpark',
    label: 'Waterpark / Humid Mist Ringan (RH 85%)',
    relativeHumidityPct: 85,
    fogDensity: 0.18,
    visibilityM: 120,
    temperatureC: 29,
    aerosolKind: 'water-mist',
    note: 'Memodelkan mist air / semprotan ringan (visibility asumsi 120 m). RH saja tanpa aerosol tidak menurunkan lux.',
  },
  'stage-haze': {
    id: 'stage-haze',
    label: 'Stage Haze Ringan (Visibility ~60 m)',
    relativeHumidityPct: 60,
    fogDensity: 0.35,
    visibilityM: 60,
    temperatureC: 24,
    aerosolKind: 'theatrical-haze',
    note: 'Hazer panggung ringan untuk menampakkan berkas sinar.',
  },
  'outdoor-mist': {
    id: 'outdoor-mist',
    label: 'Outdoor Mist / Embun Tebal (Visibility ~40 m)',
    relativeHumidityPct: 95,
    fogDensity: 0.5,
    visibilityM: 40,
    temperatureC: 22,
    aerosolKind: 'water-mist',
    note: 'Mist atau embun sedang (visibility asumsi 40 m).',
  },
  'heavy-fog': {
    id: 'heavy-fog',
    label: 'Heavy Fog / Kabut Tebal (Visibility ~18 m)',
    relativeHumidityPct: 92,
    fogDensity: 0.7,
    visibilityM: 18,
    temperatureC: 24,
    aerosolKind: 'dense-fog',
    note: 'Kabut tebal yang melemahkan kontras & lumen secara signifikan.',
  },
};

export interface AtmosphereExtinction {
  extinctionBeta: number;
  fogBeta: number;
  humidityBeta: number;
  visibilityM: number | null;
  aerosolState: 'clear-air' | 'haze-or-mist' | 'dense-fog';
  basis: string;
  humidityCaveat: string;
  veilingScatterFraction: number;
  transmissionAtDistance: (distanceM: number) => number;
}

/**
 * Koschmieder-grounded atmospheric optical extinction (`beta = 3.912 / V_m` scaled
 * conservatively from explicit `fogDensity` particulate/aerosol concentration).
 *
 * Scientific audit rule (`Section 11`):
 * Relative humidity (`% RH`) alone WITHOUT liquid aerosol / mist / haze (`fogDensity == 0`)
 * produces **0** added particulate extinction in dry/clear indoor spans (`<= 50 m`), and emits
 * an explicit `humidityCaveat` warning when `RH >= 75%` that condensation / mist must be
 * confirmed on site rather than guessed from RH alone.
 */
export function computeAtmosphereExtinction(
  fogDensity = 0,
  relativeHumidityPct = 50,
): AtmosphereExtinction {
  const clampedFog = Math.max(0, Math.min(1, Number.isFinite(fogDensity) ? fogDensity : 0));
  const clampedRh = Math.max(
    0,
    Math.min(100, Number.isFinite(relativeHumidityPct) ? relativeHumidityPct : 50),
  );

  // When particulate/aerosol fogDensity === 0, air is optically clear regardless of RH alone
  // (water vapor molecular absorption in visible 400-700nm bands over 2-30m indoor throws is negligible).
  // Linear optical depth coefficient `0.045 m^-1 per unit fogDensity` matches Koschmieder visibility
  // `V = 3.912 / beta` (~87 m at fog=1.0) and stays identical to F-08 Beer-Lambert parity.
  const fogBeta = clampedFog * 0.045;
  const humidityBeta = 0; // Explicitly zero from RH alone; aerosol/mist must be modeled via fogDensity/visibility.
  const extinctionBeta = fogBeta;
  const visibilityM = extinctionBeta > 1e-4 ? Math.round((3.912 / extinctionBeta) * 10) / 10 : null;
  const veilingScatterFraction = Math.min(0.1, clampedFog * 0.055);
  const aerosolState: AtmosphereExtinction['aerosolState'] =
    clampedFog <= 0.005 ? 'clear-air' : clampedFog >= 0.55 ? 'dense-fog' : 'haze-or-mist';

  const humidityCaveat =
    clampedRh >= 75 && clampedFog <= 0.005
      ? `RH ${Math.round(clampedRh)}% tinggi, namun clear-air tanpa aerosol diasumsikan 0 ekstinsi; jika ada mist/embun air nyata di venue, setel kepadatan Mist/Fog secara eksplisit.`
      : clampedRh >= 75
        ? `Kelembaban tinggi (RH ${Math.round(clampedRh)}%) + partikulat mist/fog: risiko kondensasi optik/IP-rating tetap perlu verifikasi lapangan.`
        : 'Udara jernih / kelembaban normal.';

  return {
    extinctionBeta,
    fogBeta,
    humidityBeta,
    visibilityM,
    aerosolState,
    basis:
      extinctionBeta > 0
        ? `Koschmieder visibility estimate (V=${visibilityM} m, beta=${extinctionBeta.toFixed(4)} m^-1, forward aerosol concentration only)`
        : 'Clear air (0 aerosol/mist extinction; visible-band water vapor absorption negligible over <50 m)',
    humidityCaveat,
    veilingScatterFraction,
    transmissionAtDistance: (distanceM: number) =>
      Math.exp(-extinctionBeta * Math.max(0, Number.isFinite(distanceM) ? distanceM : 0)),
  };
}

export function resolveDefaultAtmosphereSettings(
  ambientLux = 2,
  fogDensity = 0,
  existing?: AtmosphereSettings,
): AtmosphereSettings {
  if (existing) {
    return {
      ...existing,
      fogDensity: Number.isFinite(fogDensity) ? fogDensity : existing.fogDensity,
    };
  }
  const matchingScenario = (Object.values(LIGHTING_SCENARIO_PRESETS) as LightingScenarioMeta[]).find(
    (s) => Math.abs(s.ambientLux - ambientLux) <= 0.5,
  );
  return {
    preset:
      fogDensity >= 0.55
        ? 'heavy-fog'
        : fogDensity >= 0.25
          ? 'stage-haze'
          : fogDensity > 0.05
            ? 'humid-waterpark'
            : 'dry-indoor',
    relativeHumidityPct: fogDensity > 0.4 ? 85 : 48,
    fogDensity: Math.max(0, Math.min(1, fogDensity)),
    temperatureC: 24,
    ambientScenario: matchingScenario?.id ?? 'custom',
    ambientLuxProvenance: 'estimated:preset',
    viewingDistanceM: 4.5,
  };
}
