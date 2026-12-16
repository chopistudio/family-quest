begin;

-- Preserve the original all-assigned rule as an empty array.
alter table public.rewards drop constraint rewards_gate_category_check;
alter table public.rewards rename column gate_category to gate_categories;
alter table public.rewards alter column gate_categories type text[]
  using (case when gate_categories is null then array[]::text[] else array[gate_categories] end);
alter table public.rewards
  alter column gate_categories set default array[]::text[],
  alter column gate_categories set not null,
  add constraint rewards_gate_categories_check check (
    cardinality(gate_categories) <= 4
    and coalesce(array_ndims(gate_categories), 1) = 1
    and gate_categories <@ array['Morning','After School','Before Bedtime','Anytime of the day']
  );

create or replace function public.family_wallet(p_action text, p_id uuid,
  p_amount integer default null, p_expected integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  child public.profiles%rowtype;
  prize public.rewards%rowtype;
  gate text;
  missing boolean;
begin
  if p_action is distinct from 'redeem' then
    perform public.family_wallet_legacy(p_action,p_id,p_amount,p_expected);
    return;
  end if;

  select * into child from public.profiles
    where id = auth.uid() and role = 'kid' for update;
  if not found then raise exception 'Sign in as a child to redeem rewards.'; end if;
  select * into prize from public.rewards
    where id = p_id and parent_id = child.parent_id for share;
  if not found then raise exception 'Reward unavailable.'; end if;

  if cardinality(prize.gate_categories) = 0 then
    perform public.family_wallet_legacy(p_action,p_id,p_amount,p_expected);
    return;
  end if;

  foreach gate in array prize.gate_categories loop
    select count(*) = 0 or count(*) filter (where status is distinct from 'verified') > 0
      into missing
      from public.tasks
      where kid_id = child.id and parent_id = child.parent_id and is_mandatory
        and coalesce(nullif(category,''),'Anytime of the day') = gate;
    if missing then
      raise exception 'Finish the Must-Dos in % first.', gate;
    end if;
  end loop;
  if prize.cost is null or prize.cost <= 0 or prize.cost is distinct from p_amount
     or child.stars is distinct from p_expected or coalesce(child.stars,0) < prize.cost then
    raise exception 'Check your star balance and reward price, then try again.';
  end if;
  update public.profiles set stars = stars - prize.cost where id = child.id;
  insert into public.redemptions(parent_id,kid_id,reward_title,reward_icon,cost,status)
    values (child.parent_id,child.id,prize.title,prize.icon,prize.cost,'claimed');
end $$;
revoke execute on function public.family_wallet(text,uuid,integer,integer) from public, anon;
grant execute on function public.family_wallet(text,uuid,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
