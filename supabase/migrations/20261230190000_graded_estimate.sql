-- A graded card with no sales of its grade takes the app's estimate (grade.est.v, app/js/graded.js gradeEst) as its price.
create or replace function public.graded_price() returns trigger language plpgsql set search_path to '' as $$
declare p numeric;
begin
  if jsonb_typeof(new.grade) = 'object' then
    p := coalesce(case when jsonb_typeof(new.grade -> 'my') = 'number' then (new.grade ->> 'my')::numeric end,
                  case when jsonb_typeof(new.grade -> 'v') = 'number' then (new.grade ->> 'v')::numeric end,
                  case when jsonb_typeof(new.grade #> '{est,v}') = 'number' then (new.grade #>> '{est,v}')::numeric end);
    if p is not null then new.price := p; end if;
  end if;
  return new;
end $$;
