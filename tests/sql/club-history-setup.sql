CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.profiles(id uuid PRIMARY KEY, display_name text, updated_at timestamptz);
CREATE TABLE public.leagues(id uuid PRIMARY KEY, name text, invite_code text, created_by uuid);
CREATE TABLE public.league_members(league_id uuid, user_id uuid, role text, joined_at timestamptz DEFAULT now(), PRIMARY KEY(league_id,user_id));
CREATE TABLE public.league_admin_audit(previous_role text, new_role text);
CREATE TABLE public.players(league_id uuid, profile_id uuid, is_admin boolean, updated_at timestamptz);
INSERT INTO public.profiles VALUES
 ('00000000-0000-0000-0000-000000000001','Owner'),
 ('00000000-0000-0000-0000-000000000002','Member'),
 ('00000000-0000-0000-0000-000000000003','Visitor');
INSERT INTO public.leagues VALUES ('00000000-0000-0000-0000-000000000010','Test','FIXTURE1','00000000-0000-0000-0000-000000000001');
INSERT INTO public.league_members VALUES ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001','admin');
