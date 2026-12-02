import type { Equipment } from '../types/gym';

export const DEFAULT_GYM_ID = 'building-gym';

/**
 * Default equipment lineup tailored directly to the building's Matrix gym:
 * - Matrix 3-tier hex dumbbell rack (5–50 lbs) + flat & incline benches
 * - Matrix Versa Multi-Press (chest / incline / overhead shoulder press)
 * - Matrix Versa Dual Lat Pulldown & Seated Row
 * - Matrix Versa Seated Leg Press
 * - Matrix Versa Dual Leg Extension & Seated Leg Curl
 * - Matrix Half Squat Rack with 45 lb Olympic barbell & 5/10/25/45 lb plates
 * - Matrix Smith Machine with 5/10/25/45 lb plates & bench
 * - Functional Rig shelf: 10–35 lb Kettlebells & 10–20 lb Medicine/Slam Balls
 * - Functional Rig attachments: TRX Suspension Trainer, Pull-Up Bar, Assist Bands & Heavy Bag
 * - Glass Cardio Studio: Treadmills, Stationary Bike & Elliptical
 * - Floor space: Hanging Exercise Mats, Foam Roller & BOSU
 */
export const DEFAULT_EQUIPMENT: Equipment[] = [
  {
    id: 'eq-dumbbells',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Hex Dumbbells & Benches',
    category: 'free_weight',
    weightUnit: 'lbs',
    weightOptions: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
    isAvailable: true,
    notes: '5–50 lb hex pairs + adjustable incline & flat benches',
  },
  {
    id: 'eq-chest-press',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Multi-Press (Chest / Incline / Shoulder)',
    category: 'machine',
    weightUnit: 'lbs',
    weightOptions: [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180],
    isAvailable: true,
    notes: 'Multi-angle seat & converging press arm (15 lb stack)',
  },
  {
    id: 'eq-lat-row',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Lat Pulldown & Seated Row',
    category: 'machine',
    weightUnit: 'lbs',
    weightOptions: [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195],
    isAvailable: true,
    notes: 'High-pulley lat bar + low-pulley seated row footplate',
  },
  {
    id: 'eq-leg-press',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Seated Leg Press',
    category: 'machine',
    weightUnit: 'lbs',
    weightOptions: [30, 50, 70, 90, 110, 130, 150, 170, 190, 210, 230, 250, 270],
    isAvailable: true,
    notes: 'Pin-loaded horizontal sled (20 lb stack increments)',
  },
  {
    id: 'eq-leg-ext-curl',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Leg Extension & Seated Leg Curl',
    category: 'machine',
    weightUnit: 'lbs',
    weightOptions: [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165],
    isAvailable: true,
    notes: 'Dual cam station for quad extensions & seated hamstring curls',
  },
  {
    id: 'eq-barbell-rack',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Half Squat Rack & Barbell',
    category: 'free_weight',
    weightUnit: 'lbs',
    weightOptions: [45, 55, 65, 75, 85, 95, 105, 115, 135, 155, 185, 205, 225],
    isAvailable: true,
    notes: '45 lb Olympic bar + 5, 10, 25, 45 lb Matrix plates & spotter arms',
  },
  {
    id: 'eq-smith',
    gymId: DEFAULT_GYM_ID,
    name: 'Matrix Smith Machine',
    category: 'machine',
    weightUnit: 'lbs',
    weightOptions: [25, 35, 45, 55, 65, 75, 85, 95, 115, 135, 155, 185, 205, 225],
    isAvailable: true,
    notes: 'Guided bar + 5, 10, 25, 45 lb Matrix plates & bench',
  },
  {
    id: 'eq-kettlebells',
    gymId: DEFAULT_GYM_ID,
    name: 'Kettlebells & Medicine Balls',
    category: 'free_weight',
    weightUnit: 'lbs',
    weightOptions: [10, 15, 20, 25, 30, 35],
    isAvailable: true,
    notes: '10–35 lb kettlebells + 10–20 lb slam/medicine balls on rig',
  },
  {
    id: 'eq-trx',
    gymId: DEFAULT_GYM_ID,
    name: 'TRX, Pull-Up Rig, Bands & Heavy Bag',
    category: 'bodyweight',
    weightUnit: 'lbs',
    weightOptions: [],
    isAvailable: true,
    notes: 'TRX suspension straps, pull-up bar, assist bands, heavy bag & BOSU',
  },
  {
    id: 'eq-cardio',
    gymId: DEFAULT_GYM_ID,
    name: 'Cardio Room (Treadmills, Bike & Elliptical)',
    category: 'cardio',
    weightUnit: 'lbs',
    weightOptions: [],
    isAvailable: true,
    notes: 'Glass cardio studio with Matrix treadmills, bike & elliptical',
  },
  {
    id: 'eq-mat',
    gymId: DEFAULT_GYM_ID,
    name: 'Mat, Foam Roller & Floor Space',
    category: 'bodyweight',
    weightUnit: 'lbs',
    weightOptions: [],
    isAvailable: true,
    notes: 'Hanging exercise mats, foam roller & mobility floor space',
  },
];
