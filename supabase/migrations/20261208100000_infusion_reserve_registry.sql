-- Registry-only classification: never re-key assets or change loan state.
begin;
set local lock_timeout = '5s';

alter table public.assets
  add column is_center_reserve boolean not null default false,
  add column reserve_ward text,
  add constraint assets_infusion_reserve_metadata_check check (
    (not is_center_reserve and reserve_ward is null)
    or (
      type is not distinct from 'Infusion Pump'
      and (
        (is_center_reserve and reserve_ward is null)
        or (not is_center_reserve and reserve_ward is not null
            and reserve_ward = btrim(reserve_ward) and length(reserve_ward) between 1 and 120)
      )
    )
  );

do $$
declare
  center_nos constant integer[] := array[
    18, 19, 21, 24, 25, 26, 27, 28, 29, 30, 31, 32,
    33, 34, 35, 36, 37, 38, 39, 40, 41, 62, 63, 64,
    65, 66, 67, 68, 69, 70, 71, 73, 74, 75, 76, 77,
    78, 79, 171, 186, 187, 188, 205, 211, 212, 213, 254, 255,
    256, 257, 258, 259, 260, 261, 262, 264, 266, 276, 283, 284,
    285, 287, 288, 289, 290, 291, 292, 293, 297, 298, 299, 330,
    331, 332, 333, 334, 335, 336, 338, 339, 340, 341, 342, 343
  ];
  mismatched integer[];
  marked_count integer;
begin
  -- Abort rather than invent missing assets or tag two rows with the same No.
  select array_agg(w.no order by w.no) into mismatched
  from unnest(center_nos) as w(no)
  where (select count(*) from public.assets a where a.type = 'Infusion Pump' and a.no = w.no) <> 1;
  if mismatched is not null then
    raise exception 'Infusion Pump reserve list has missing or ambiguous No.: %', mismatched;
  end if;
  update public.assets set is_center_reserve = true
  where type = 'Infusion Pump' and no = any(center_nos);
  get diagnostics marked_count = row_count;
  if marked_count <> cardinality(center_nos) then
    raise exception 'Expected % existing reserve assets; marked %', cardinality(center_nos), marked_count;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
