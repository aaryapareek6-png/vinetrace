// SAMPLE / TEST DATA ONLY — NOT REAL GROWERS.
// Mirror of supabase/seed.sql, used in local-only mode (EXPO_PUBLIC_SYNC_MODE
// != 'cloud') so grower search works without a backend. Keep the two in step.
// Every name is prefixed "[TEST]" so nobody mistakes these for real records.

import { FarmerRecord } from '../lib/types';

export const TEST_GROWERS: FarmerRecord[] = [
  { farmer_id: 'FRM-0001', full_name: '[TEST] Ramesh Pawar', phone_number: '9876500001', village: 'Pimpalgaon Baswant', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-004-001', ggn_number: '4056789012345', total_acreage: 3.5, grape_variety: 'Thompson Seedless' },
  { farmer_id: 'FRM-0002', full_name: '[TEST] Suresh Gaikwad', phone_number: '9876500002', village: 'Ozar', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-004-002', ggn_number: '4056789012346', total_acreage: 2.1, grape_variety: 'Manik Chaman' },
  { farmer_id: 'FRM-0003', full_name: '[TEST] Anita Deshmukh', phone_number: '9876500003', village: 'Dindori', taluka: 'Dindori', district: 'Nashik', mh_code: 'MH-14-06-002-001', ggn_number: '4056789012347', total_acreage: 5.0, grape_variety: 'RK' },
  { farmer_id: 'FRM-0004', full_name: '[TEST] Vijay Shinde', phone_number: '9876500004', village: 'Vinchur', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-004-003', ggn_number: null, total_acreage: 1.75, grape_variety: 'Crimson' },
  { farmer_id: 'FRM-0005', full_name: '[TEST] Kavita Jadhav', phone_number: '9876500005', village: 'Lasalgaon', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-004-004', ggn_number: '4056789012348', total_acreage: 4.25, grape_variety: 'Thompson Seedless' },
  { farmer_id: 'FRM-0006', full_name: '[TEST] Prakash More', phone_number: '9876500006', village: 'Chandori', taluka: 'Niphad', district: 'Nashik', mh_code: 'MH-14-12-004-005', ggn_number: null, total_acreage: 2.8, grape_variety: 'Manik Chaman' },
];
