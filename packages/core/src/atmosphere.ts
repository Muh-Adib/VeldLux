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
    label: 'Dark Room / Blackbox (2 lx)',
    ambientLux: 2,
    description: 'Ruangan gelap terkontrol / blackbox show.',
  },
  'indoor-dim': {
    id: 'indoor-dim',
    label: 'Indoor Dim / Gallery (30 lx)',
    ambientLux: 30,
    description: 'Museum, galeri temaram, atau dark-ride dengan safety light.',
  },
  'indoor-bright': {
    id: 'indoor-bright',
    label: 'Indoor Bright / Atrium (200 lx)',
    ambientLux: 200,
    description: 'Mall atrium, lobby terang, atau area kerja indoor.',
  },
  'outdoor-night': {
    id: 'outdoor-night',
    label: 'Outdoor Night / Facade (15 lx)',
    ambientLux: 15,
    description: 'Eksterior malam hari dengan lampu jalan/sekitar rendah.',
  },
  'dusk-twilight': {
    id: 'dusk-twilight',
    label: 'Dusk / Senja (350 lx)',
    ambientLux: 350,
    description: 'Senja atau ruang semi-terbuka sebelum gelap penuh.',
  },
  'overcast-daylight': {
    id: 'overcast-daylight',
    label: 'Overcast Daylight (5.000 lx)',
    ambientLux: 5000,
    description: 'Siang hari mendung / area outdoor teduh.',
  },
  'bright-daylight': {
    id: 'bright-daylight',
    label: 'Bright Daylight (25.000 lx)',
    ambientLux: 25000,
    description: 'Cahaya matahari siang terbuka (sangat menantang untuk proyeksi).',
  },
};

export interface AtmospherePresetMeta {
  id: Exclude<AtmospherePreset, 'custom'>;
  label: string;
  relativeHumidityPct: number;
  fogDensity: number;
  temperatureC: number;
  note: string;
}

export const ATMOSPHERE_PRESETS: Record<
  Exclude<AtmospherePreset, 'custom'>,
  AtmospherePresetMeta
> = {
  'dry-indoor': {
    id: 'dry-indoor',
    label: 'Dry Indoor / AC (RH 45%)',
    relativeHumidityPct: 45,
    fogDensity: 0,
    temperatureC: 23,
    note: 'Udara AC standar tanpa kabut.',
  },
  'humid-waterpark': {
    id: 'humid-waterpark',
    label: 'Humid / Waterpark (RH 85%)',
    relativeHumidityPct: 85,
    fogDensity: 0.18,
    temperatureC: 29,
    note: 'Kelembaban tinggi + uap/mist ringan area kolam.',
  },
  'stage-haze': {
    id: 'stage-haze',
    label: 'Stage Haze Ringan (RH 60%)',
    relativeHumidityPct: 60,
    fogDensity: 0.35,
    temperatureC: 24,
    note: 'Hazer panggung untuk menampakkan berkas sinar.',
  },
  'heavy-fog': {
    id: 'heavy-fog',
    label: 'Heavy Fog / Efek Kabut Tebal (RH 92%)',
    relativeHumidityPct: 92,
    fogDensity: 0.7,
    temperatureC: 24,
    note: 'Atmosfer berkabut tebal yang melemahkan kontras & lumen jarak jauh.',
  },
  'outdoor-mist': {
    id: 'outdoor-mist',
    label: 'Outdoor Night Mist / Embun (RH 95%)',
    relativeHumidityPct: 95,
    fogDensity: 0.5,
    temperatureC: 22,
    note: 'Kabut tipis / embun malam outdoor dengan kelembaban tinggi.',
  },
};

export interface AtmosphereExtinction {
  extinctionBeta: number;
  fogBeta: number;
  humidityBeta: number;
  veilingScatterFraction: number;
  transmissionAtDistance: (distanceM: number) => number;
}

/**
 * Pure Beer-Lambert + high-humidity Mie/mist attenuation & veiling scatter model.
 * Keeps `humidityBeta === 0` for RH <= 60% so existing zero-fog tests remain exact.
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
  const humidityExcess = Math.max(0, (clampedRh - 60) / 40);
  const fogBeta = clampedFog * 0.045;
  const humidityBeta = humidityExcess * humidityExcess * 0.035;
  const extinctionBeta = fogBeta + humidityBeta;
  const veilingScatterFraction = Math.min(
    0.08,
    clampedFog * 0.045 + humidityExcess * humidityExcess * 0.03,
  );

  return {
    extinctionBeta,
    fogBeta,
    humidityBeta,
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
    preset: fogDensity >= 0.55 ? 'heavy-fog' : fogDensity >= 0.25 ? 'stage-haze' : fogDensity > 0.05 ? 'humid-waterpark' : 'dry-indoor',
    relativeHumidityPct: fogDensity > 0.4 ? 85 : 48,
    fogDensity: Math.max(0, Math.min(1, fogDensity)),
    temperatureC: 24,
    ambientScenario: matchingScenario?.id ?? 'custom',
    ambientLuxProvenance: 'estimated:preset',
    viewingDistanceM: 4.5,
  };
}
