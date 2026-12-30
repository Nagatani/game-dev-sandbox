import * as THREE from 'three';
import { TrackTheme } from '../config';

export type TimeOfDay = 'day' | 'sunset' | 'night';
export type TimeOfDayOption = TimeOfDay | 'random';

export type WeatherType = 'clear' | 'fog' | 'rain';
export type WeatherOption = WeatherType | 'random';

export interface ResolvedAtmosphere {
  timeOfDay: TimeOfDay;
  weather: WeatherType;
  theme: TrackTheme;
  roadRoughness: number;
  roadMetalness: number;
  roadEnvIntensity: number;
  lampEmissiveIntensity: number;
  buildingWindowGlow: number;
  headlightIntensity: number;
}

const ALL_TIMES: TimeOfDay[] = ['day', 'sunset', 'night'];
const ALL_WEATHERS: WeatherType[] = ['clear', 'fog', 'rain'];

export function pickTimeOfDay(option: TimeOfDayOption): TimeOfDay {
  if (option !== 'random') return option;
  return ALL_TIMES[Math.floor(Math.random() * ALL_TIMES.length)];
}

export function pickWeather(option: WeatherOption): WeatherType {
  if (option !== 'random') return option;
  return ALL_WEATHERS[Math.floor(Math.random() * ALL_WEATHERS.length)];
}

/**
 * Combines a course's base theme with the selected TimeOfDay & WeatherType
 * to produce coherent sky gradients, lighting, fog density, wet-road sheen,
 * and night-time emissive intensities.
 */
export function resolveAtmosphere(
  baseTheme: TrackTheme,
  timeOfDay: TimeOfDay,
  weather: WeatherType
): ResolvedAtmosphere {
  const theme: TrackTheme = { ...baseTheme };

  let lampEmissiveIntensity = 0.6;
  let buildingWindowGlow = 0.15;
  let headlightIntensity = 0.6;

  // 1. Apply Time of Day lighting & sky palette
  if (timeOfDay === 'day') {
    theme.skyColor = 0x6ec3f4;
    theme.skyZenithColor = 0x1d4ed8;
    theme.skyMidColor = 0x60a5fa;
    theme.skyHorizonColor = 0xdbeafe;
    theme.sunDiscColor = 0xfffbeb;
    theme.sunDirection = [55, 85, 40];
    theme.fogColor = 0xc7e5fc;
    theme.fogDensity = 0.0016;
    theme.hemiSkyColor = 0xe8f4ff;
    theme.hemiGroundColor = 0x526b4a;
    theme.hemiIntensity = 1.05;
    theme.sunColor = 0xfffaf0;
    theme.sunIntensity = 1.85;
    lampEmissiveIntensity = 0.2;
    buildingWindowGlow = 0.1;
    headlightIntensity = 0.5;
  } else if (timeOfDay === 'sunset') {
    theme.skyColor = 0x1b3b73;
    theme.skyZenithColor = 0x0f2557;
    theme.skyMidColor = 0x434a8c;
    theme.skyHorizonColor = 0xff8c42;
    theme.sunDiscColor = 0xffd27d;
    theme.sunDirection = [-95, 28, -120];
    theme.fogColor = 0xf4975c;
    theme.fogDensity = 0.002;
    theme.hemiSkyColor = 0x4f75c2;
    theme.hemiGroundColor = 0xc26a3d;
    theme.hemiIntensity = 0.95;
    theme.sunColor = 0xff9f59;
    theme.sunIntensity = 2.2;
    lampEmissiveIntensity = 2.1;
    buildingWindowGlow = 1.1;
    headlightIntensity = 1.3;
  } else {
    // Night
    theme.skyColor = 0x050914;
    theme.skyZenithColor = 0x030712;
    theme.skyMidColor = 0x0c1730;
    theme.skyHorizonColor = 0x1b2a4a;
    theme.sunDiscColor = 0xdbeafe; // Cool moonlight glow
    theme.sunDirection = [70, 52, -90];
    theme.fogColor = 0x111c33;
    theme.fogDensity = 0.0026;
    theme.hemiSkyColor = 0x263b69;
    theme.hemiGroundColor = 0x131824;
    theme.hemiIntensity = 0.65;
    theme.sunColor = 0x93c5fd;
    theme.sunIntensity = 0.72;
    lampEmissiveIntensity = 2.9;
    buildingWindowGlow = 2.1;
    headlightIntensity = 2.6;
  }

  // 2. Apply Weather modifiers (Fog / Rain)
  let roadRoughness = 0.78;
  let roadMetalness = 0.08;
  let roadEnvIntensity = 0.75;

  if (weather === 'fog') {
    const fogTint = new THREE.Color(
      timeOfDay === 'night' ? 0x1e293b : timeOfDay === 'sunset' ? 0xd9a082 : 0xdbe4ee
    );
    theme.skyHorizonColor = fogTint.getHex();
    theme.skyMidColor = new THREE.Color(theme.skyMidColor).lerp(fogTint, 0.55).getHex();
    theme.fogColor = fogTint.getHex();
    theme.fogDensity = 0.0068;
    theme.sunIntensity *= 0.62;
    lampEmissiveIntensity = Math.max(lampEmissiveIntensity, 2.2);
    headlightIntensity = Math.max(headlightIntensity, 2.0);
  } else if (weather === 'rain') {
    const rainTint = new THREE.Color(
      timeOfDay === 'night' ? 0x0d172a : timeOfDay === 'sunset' ? 0x47455c : 0x64748b
    );
    theme.skyZenithColor = new THREE.Color(theme.skyZenithColor).lerp(rainTint, 0.65).getHex();
    theme.skyMidColor = new THREE.Color(theme.skyMidColor).lerp(rainTint, 0.7).getHex();
    theme.skyHorizonColor = new THREE.Color(theme.skyHorizonColor).lerp(rainTint, 0.65).getHex();
    theme.fogColor = rainTint.getHex();
    theme.fogDensity = 0.0038;
    theme.sunIntensity *= 0.52;
    theme.hemiIntensity *= 0.88;

    // Wet glossy asphalt reflection
    roadRoughness = 0.24;
    roadMetalness = 0.42;
    roadEnvIntensity = 1.65;
    lampEmissiveIntensity = Math.max(lampEmissiveIntensity, 2.4);
    headlightIntensity = Math.max(headlightIntensity, 2.2);
  }

  return {
    timeOfDay,
    weather,
    theme,
    roadRoughness,
    roadMetalness,
    roadEnvIntensity,
    lampEmissiveIntensity,
    buildingWindowGlow,
    headlightIntensity,
  };
}
