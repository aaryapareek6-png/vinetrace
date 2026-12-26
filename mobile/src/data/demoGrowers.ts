// SAMPLE DATA FOR THE USER GUIDE ONLY: made-up farmers, not real people.
// Loaded instead of the [TEST] growers when the app is opened at
// http://127.0.0.1:8081 in a browser, which the browser keeps as a separate
// phone (its own storage). Used to take clean screenshots for the guide
// (docs/guide). Phone numbers and GGNs are invented.

import { Platform } from 'react-native';
import { FarmerRecord } from '../lib/types';

export const DEMO_GROWERS: FarmerRecord[] = [
  { farmer_id: 'DEMO-0001', full_name: 'Sunil Kadam', phone_number: '9000000001', village: 'Pimpalgaon Baswant', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-001-011', ggn_number: '4059999000011', total_acreage: 4, grape_variety: 'Thompson Seedless' },
  { farmer_id: 'DEMO-0002', full_name: 'Meena Patil', phone_number: '9000000002', village: 'Ozar', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-002-012', ggn_number: '4059999000012', total_acreage: 2.5, grape_variety: 'Sharad Seedless' },
  { farmer_id: 'DEMO-0003', full_name: 'Ganesh Thorat', phone_number: '9000000003', village: 'Dindori', taluka: 'Dindori', district: 'Nashik', mh_code: 'MH-14-06-003-013', ggn_number: '4059999000013', total_acreage: 6, grape_variety: 'Thompson Seedless' },
  { farmer_id: 'DEMO-0004', full_name: 'Rahul Bhosale', phone_number: '9000000004', village: 'Vinchur', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-004-014', ggn_number: null, total_acreage: 1.5, grape_variety: 'Crimson' },
  { farmer_id: 'DEMO-0005', full_name: 'Lata Jagtap', phone_number: '9000000005', village: 'Lasalgaon', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-005-015', ggn_number: '4059999000015', total_acreage: 3, grape_variety: 'Manik Chaman' },
];

/** True when this is the guide's sample-data copy (web, opened at 127.0.0.1). */
export function isGuideDemoCopy(): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname === '127.0.0.1';
}