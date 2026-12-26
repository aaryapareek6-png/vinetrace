-- SAMPLE / TEST DATA ONLY — NOT REAL GROWERS
--
-- The spec documents don't contain any real farmer names, phone numbers, or
-- MH codes (that's actual business data that doesn't exist in the source
-- files). Screen 2A's grower search needs *something* to search against to
-- be testable end-to-end, so this seeds a handful of clearly-fictional
-- growers using real Nashik-belt geography and the grape varieties named in
-- Section 5. Every name is prefixed "[TEST]" so nobody mistakes these for
-- real records. Delete this data before onboarding real growers.

insert into farmers_master
  (farmer_id, full_name, phone_number, village, taluka, district, mh_code, ggn_number, total_acreage, grape_variety)
values
  ('FRM-0001', '[TEST] Ramesh Pawar',   '9876500001', 'Pimpalgaon Baswant', 'Niphad',   'Nashik', 'MH-14-12-004-001', '4056789012345', 3.50, 'Thompson Seedless'),
  ('FRM-0002', '[TEST] Suresh Gaikwad', '9876500002', 'Ozar',               'Niphad',   'Nashik', 'MH-14-12-004-002', '4056789012346', 2.10, 'Manik Chaman'),
  ('FRM-0003', '[TEST] Anita Deshmukh', '9876500003', 'Dindori',            'Dindori',  'Nashik', 'MH-14-06-002-001', '4056789012347', 5.00, 'RK'),
  ('FRM-0004', '[TEST] Vijay Shinde',   '9876500004', 'Vinchur',            'Niphad',   'Nashik', 'MH-14-12-004-003', null,             1.75, 'Crimson'),
  ('FRM-0005', '[TEST] Kavita Jadhav',  '9876500005', 'Lasalgaon',          'Niphad',   'Nashik', 'MH-14-12-004-004', '4056789012348', 4.25, 'Thompson Seedless'),
  ('FRM-0006', '[TEST] Prakash More',   '9876500006', 'Chandori',           'Niphad',   'Nashik', 'MH-14-12-004-005', null,             2.80, 'Manik Chaman')
on conflict (farmer_id) do nothing;
