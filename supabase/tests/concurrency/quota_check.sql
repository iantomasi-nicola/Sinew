select test_support.check_eq((select count(*) from public.records where collection = 'race'), 50::bigint,
  'two racing sessions fill the quota exactly, never beyond it');
