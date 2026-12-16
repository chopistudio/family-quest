begin;

alter table public.rewards add column gate_category text
  check (gate_category in ('Morning', 'After School', 'Before Bedtime', 'Anytime of the day'));
grant insert (gate_category), update (gate_category) on public.rewards to authenticated;

-- Keep all existing wallet operations, including legacy all-category redemption.
-- Stop before changing anything if this project uses a different wallet contract.
do $$
begin
  if not exists (
    select 1 from pg_proc
    where oid = to_regprocedure('public.family_wallet(text,uuid,integer,integer)')
      and prosecdef and proargnames[1:4] = array['p_action','p_id','p_amount','p_expected']
      and prorettype = 'void'::regtype
  ) then
    raise exception 'Review the deployed family_wallet signature and privileges before migrating';
  end if;
end $$;

alter function public.family_wallet(text,uuid,integer,integer) rename to family_wallet_legacy;
revoke execute on function public.family_wallet_legacy(text,uuid,integer,integer)
  from public, anon, authenticated;

create function public.family_wallet(p_action text, p_id uuid,
  p_amount integer default null, p_expected integer default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  child public.profiles%rowtype;
  prize public.rewards%rowtype;
  required_count integer;
  verified_count integer;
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

  if prize.gate_category is null then
    perform public.family_wallet_legacy(p_action,p_id,p_amount,p_expected);
    return;
  end if;

  select count(*), count(*) filter (where status = 'verified')
    into required_count, verified_count
    from public.tasks
    where kid_id = child.id and parent_id = child.parent_id and is_mandatory
      and coalesce(nullif(category,''),'Anytime of the day') = prize.gate_category;
  if required_count = 0 or verified_count <> required_count then
    raise exception 'Finish the Must-Dos in % first.', prize.gate_category;
  end if;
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
