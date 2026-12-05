-- Migration: 20260911200000_v104_admin_users_and_fee_currency.sql
-- 1. Extend tournaments fee_currency column length to support USD, EUR, MXN, COP, OTHER, etc.
ALTER TABLE public.tournaments ALTER COLUMN fee_currency TYPE varchar(20);

-- 2. Drop old 14-arg overload of create_tournament to avoid ambiguity, then create updated version with p_fee_currency
DROP FUNCTION IF EXISTS public.create_tournament(
  text, text, date, text, integer, boolean, integer, text, integer, integer, integer, text, text, integer
);

CREATE OR REPLACE FUNCTION public.create_tournament(
  p_name text,
  p_game text,
  p_start_date date,
  p_type text,
  p_teams integer,
  p_fee_on boolean,
  p_fee_amount_cents integer,
  p_final_format text,
  p_legs integer,
  p_semi_legs integer,
  p_final_legs integer,
  p_team_name text DEFAULT NULL::text,
  p_mode text DEFAULT 'online'::text,
  p_group_legs integer DEFAULT 1,
  p_fee_currency text DEFAULT 'EUR'::text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
declare
  caller uuid := auth.uid();
  new_id text;
  prefix text;
  num text;
  tries int := 0;
  v_mode text;
  caller_nick text;
  v_curr text;
begin
  if caller is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  -- Ensure caller profile exists to satisfy foreign key constraints
  if not exists (select 1 from public.profiles where id = caller) then
    select coalesce(
      (select raw_user_meta_data->>'nickname' from auth.users where id = caller),
      split_part((select email from auth.users where id = caller), '@', 1),
      'jugador'
    ) into caller_nick;

    insert into public.profiles (id, nickname, nickname_confirmed)
    values (caller, caller_nick || '_' || substr(caller::text, 1, 4), false)
    on conflict (id) do nothing;
  end if;

  v_mode := lower(coalesce(nullif(trim(p_mode), ''), 'online'));
  if v_mode not in ('online', 'offline') then
    v_mode := 'online';
  end if;

  v_curr := coalesce(nullif(trim(p_fee_currency), ''), 'EUR');

  prefix := upper(substr(regexp_replace(p_game, '[^a-zA-Z0-9]', '', 'g'), 1, 3));
  if length(prefix) < 3 then
    prefix := rpad(prefix, 3, 'X');
  end if;

  loop
    num := lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
    new_id := prefix || '-' || num;
    exit when not exists (select 1 from public.tournaments where id = new_id);
    tries := tries + 1;
    if tries > 20 then
      new_id := 'T-' || substr(gen_random_uuid()::text, 1, 6);
      exit;
    end if;
  end loop;

  insert into public.tournaments (
    id, name, game, start_date, type, teams, fee_on, fee_amount_cents, fee_currency,
    final_format, legs, semi_legs, final_legs, closed, created_by, mode, group_legs
  ) values (
    new_id, p_name, p_game, p_start_date, p_type, p_teams, p_fee_on, p_fee_amount_cents, v_curr,
    p_final_format, coalesce(p_legs, 1), coalesce(p_semi_legs, 1), coalesce(p_final_legs, 1), false, caller, v_mode, coalesce(p_group_legs, 1)
  );

  insert into public.tournament_members (
    tournament_id, profile_id, role, paid, team_name
  ) values (
    new_id, caller, 'admin', true, p_team_name
  );

  return jsonb_build_object('tournamentId', new_id, 'id', new_id, 'mode', v_mode);
end;
$$;

GRANT EXECUTE ON FUNCTION public.create_tournament(
  text, text, date, text, integer, boolean, integer, text, integer, integer, integer, text, text, integer, text
) TO authenticated;

-- 3. Superadmin RPC: admin_create_user(p_email, p_password, p_nickname)
CREATE OR REPLACE FUNCTION public.admin_create_user(
  p_email text,
  p_password text,
  p_nickname text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions'
AS $$
declare
  caller uuid := auth.uid();
  caller_email text;
  v_clean_email text;
  v_clean_nick text;
  v_user_id uuid;
begin
  if caller is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select email into caller_email from auth.users where id = caller;
  if caller_email is null or lower(caller_email) <> 'test@broscup.com' then
    raise exception 'not_authorized: superadmin only' using errcode = '42501';
  end if;

  v_clean_email := lower(trim(p_email));
  v_clean_nick := trim(p_nickname);

  if v_clean_email is null or length(v_clean_email) < 5 or v_clean_email not like '%@%' then
    raise exception 'email_invalid' using errcode = 'P0003';
  end if;

  if v_clean_nick is null or length(v_clean_nick) < 2 then
    raise exception 'nickname_invalid' using errcode = 'P0003';
  end if;

  if p_password is null or length(p_password) < 6 then
    raise exception 'password_too_short' using errcode = 'P0003';
  end if;

  -- Check if user email already exists
  if exists (select 1 from auth.users where lower(email) = v_clean_email) then
    raise exception 'email_already_exists' using errcode = 'P0004';
  end if;

  -- Check if nickname already taken
  if exists (select 1 from public.profiles where lower(nickname) = lower(v_clean_nick)) then
    raise exception 'nickname_already_taken' using errcode = 'P0004';
  end if;

  v_user_id := gen_random_uuid();

  INSERT INTO auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    recovery_token,
    email_change_token_new,
    email_change,
    email_change_token_current,
    phone,
    phone_change,
    phone_change_token,
    reauthentication_token
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_clean_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('nickname', v_clean_nick, 'nickname_confirmed', true),
    now(),
    now(),
    '', '', '', '', '', '', '', '', ''
  );

  INSERT INTO auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
  ) VALUES (
    gen_random_uuid(),
    v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_clean_email, 'nickname', v_clean_nick),
    'email',
    v_user_id::text,
    now(),
    now(),
    now()
  );

  INSERT INTO public.profiles (id, nickname, nickname_confirmed, created_at, updated_at, is_blocked)
  VALUES (v_user_id, v_clean_nick, true, now(), now(), false)
  ON CONFLICT (id) DO UPDATE SET nickname = v_clean_nick, nickname_confirmed = true, is_blocked = false;

  return jsonb_build_object(
    'success', true,
    'id', v_user_id,
    'email', v_clean_email,
    'nickname', v_clean_nick
  );
end;
$$;

GRANT EXECUTE ON FUNCTION public.admin_create_user(text, text, text) TO authenticated;

-- 4. Tournament Creator / Admin RPC: add_player_by_identifier
CREATE OR REPLACE FUNCTION public.add_player_by_identifier(
  p_tournament_id text,
  p_identifier text,
  p_team_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
declare
  caller uuid := auth.uid();
  t public.tournaments;
  caller_role text;
  can_manage boolean;
  member_count int;
  v_identifier text;
  v_profile_id uuid;
  v_nickname text;
  v_is_blocked boolean;
  participant_ids uuid[];
  seed_labels text[];
begin
  if caller is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  v_identifier := lower(trim(p_identifier));
  if v_identifier is null or length(v_identifier) < 2 then
    raise exception 'identifier_invalid' using errcode = 'P0003';
  end if;

  select * into t from public.tournaments where id = p_tournament_id and closed = false;
  if t.id is null then
    raise exception 'tournament_not_found' using errcode = 'P0002';
  end if;

  -- Permission: tournament creator, superadmin, or member admin/ayudante
  select (t.created_by = caller
          or role in ('admin', 'ayudante')
          or exists(select 1 from auth.users where id = caller and lower(email) = 'test@broscup.com')
         ) into can_manage
    from public.tournament_members
    where tournament_id = p_tournament_id and profile_id = caller;

  if can_manage is null then
    select (t.created_by = caller
            or exists(select 1 from auth.users where id = caller and lower(email) = 'test@broscup.com')
           ) into can_manage;
  end if;

  if not coalesce(can_manage, false) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  -- Check tournament capacity
  select count(*) into member_count
    from public.tournament_members
    where tournament_id = p_tournament_id;

  if member_count >= t.teams then
    raise exception 'tournament_full' using errcode = 'P0001';
  end if;

  -- Lookup player by email or nickname
  select p.id, p.nickname, coalesce(p.is_blocked, false)
    into v_profile_id, v_nickname, v_is_blocked
    from public.profiles p
    left join auth.users u on u.id = p.id
    where lower(trim(u.email)) = v_identifier
       or lower(trim(p.nickname)) = v_identifier
    limit 1;

  if v_profile_id is null then
    raise exception 'player_not_found' using errcode = 'P0002';
  end if;

  if v_is_blocked then
    raise exception 'player_blocked' using errcode = 'P0005';
  end if;

  -- Check if already member
  if exists (
    select 1 from public.tournament_members
    where tournament_id = p_tournament_id and profile_id = v_profile_id
  ) then
    raise exception 'member_already_in_tournament' using errcode = 'P0004';
  end if;

  -- Insert member
  insert into public.tournament_members (tournament_id, profile_id, role, paid, team_name)
  values (p_tournament_id, v_profile_id, 'jugador', not t.fee_on, nullif(trim(p_team_name), ''));

  member_count := member_count + 1;

  -- Auto-generate calendar if full
  if member_count = t.teams then
    select array_agg(profile_id order by joined_at) into participant_ids
      from public.tournament_members where tournament_id = p_tournament_id;

    if t.type = 'liga' then
      perform public.generate_round_robin(p_tournament_id, participant_ids, t.legs, 'league');
    elsif t.type = 'copa' then
      seed_labels := array_fill(null::text, array[array_length(participant_ids, 1)]);
      perform public.generate_bracket(p_tournament_id, participant_ids, seed_labels);
    elsif t.type = 'grupos' then
      declare
        group_count int := array_length(participant_ids, 1) / 4;
        group_idx int;
        g_id uuid;
        g_letter text;
        g_participants uuid[];
      begin
        for group_idx in 1..group_count loop
          g_letter := chr(64 + group_idx);
          insert into public.groups (tournament_id, letter)
            values (p_tournament_id, g_letter)
            returning id into g_id;

          g_participants := participant_ids[(group_idx - 1) * 4 + 1 : group_idx * 4];

          insert into public.group_members (group_id, profile_id)
            select g_id, unnest(g_participants);

          perform public.generate_round_robin(p_tournament_id, g_participants, t.group_legs, 'group', g_id);
        end loop;

        perform public.generate_group_bracket(p_tournament_id, group_count);
      end;
    end if;
  end if;

  return jsonb_build_object(
    'success', true,
    'tournamentId', p_tournament_id,
    'profileId', v_profile_id,
    'nickname', v_nickname,
    'full', member_count = t.teams
  );
end;
$$;

GRANT EXECUTE ON FUNCTION public.add_player_by_identifier(text, text, text) TO authenticated;

-- 5. Update remove_member to allow tournament creator, admin role, or superadmin
CREATE OR REPLACE FUNCTION public.remove_member(p_tournament_id text, p_profile_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
declare
  caller uuid := auth.uid();
  caller_role text;
  can_manage boolean;
  removed uuid;
  t public.tournaments;
begin
  if caller is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select * into t from public.tournaments where id = p_tournament_id;
  if t.id is null then
    raise exception 'tournament_not_found' using errcode = 'P0002';
  end if;

  -- Check if caller is creator, member admin, or superadmin
  select (t.created_by = caller
          or role = 'admin'
          or exists(select 1 from auth.users where id = caller and lower(email) = 'test@broscup.com')
         ) into can_manage
    from public.tournament_members
    where tournament_id = p_tournament_id and profile_id = caller;

  if can_manage is null then
    select (t.created_by = caller
            or exists(select 1 from auth.users where id = caller and lower(email) = 'test@broscup.com')
           ) into can_manage;
  end if;

  if not coalesce(can_manage, false) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  delete from public.tournament_members
    where tournament_id = p_tournament_id and profile_id = p_profile_id and role <> 'admin'
    returning profile_id into removed;

  if removed is null then
    -- If target was admin, only allow removal if caller is creator or superadmin
    if (t.created_by = caller or exists(select 1 from auth.users where id = caller and lower(email) = 'test@broscup.com'))
       and p_profile_id <> caller then
      delete from public.tournament_members
        where tournament_id = p_tournament_id and profile_id = p_profile_id
        returning profile_id into removed;
    end if;
  end if;

  if removed is null then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object('tournamentId', p_tournament_id, 'profileId', removed);
end;
$$;

GRANT EXECUTE ON FUNCTION public.remove_member(text, uuid) TO authenticated;

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
