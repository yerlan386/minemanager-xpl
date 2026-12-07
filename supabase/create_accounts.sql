-- ============================================================
-- MineManager XPL — create the 4 login accounts
-- Run in Supabase → SQL Editor AFTER setup_all.sql.
--
-- 1. Replace  PASTE_DEFAULT_PASSWORD_HERE  below with the default password.
-- 2. Run. Then RE-RUN NOTHING: don't save this query with the password in it.
-- Never commit the real password to this repository.
-- ============================================================

with pw as (select 'PASTE_DEFAULT_PASSWORD_HERE'::text as p),
accounts(email, name, role) as (values
  ('manager@celestium.zw',  'Manager',  'Manager'),
  ('engineer@celestium.zw', 'Engineer', 'Engineer'),
  ('finance@celestium.zw',  'Finance',  'Finance'),
  ('goldroom@celestium.zw', 'Goldroom', 'Goldroom')
),
new_users as (
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
         a.email, crypt((select p from pw), gen_salt('bf')), now(),
         '{"provider":"email","providers":["email"]}', jsonb_build_object('name', a.name), now(), now(),
         '', '', '', ''
  from accounts a
  where (select p from pw) <> 'PASTE_DEFAULT_PASSWORD_HERE'
    and not exists (select 1 from auth.users u where u.email = a.email)
  returning id, email
),
identities as (
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select gen_random_uuid(), n.id, n.id::text, jsonb_build_object('sub', n.id::text, 'email', n.email, 'email_verified', true),
         'email', now(), now(), now()
  from new_users n
  returning user_id
)
insert into public.user_profiles (id, name, role)
select n.id, a.name, a.role
from new_users n join accounts a on a.email = n.email
on conflict (id) do update set name = excluded.name, role = excluded.role;

select u.email, p.role from auth.users u join public.user_profiles p on p.id = u.id order by 1;
