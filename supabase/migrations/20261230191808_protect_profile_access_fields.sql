-- Stop signed-in users from changing the profile fields that decide what they can see.
--
-- The "Users can update their own profile" policy lets a user update any column of
-- their own row, including role. RLS can't compare old and new values, so a trigger
-- does it.
--
-- For requests from the website (database roles anon and authenticated):
--   * role             only an admin can change it
--   * grade, subjects  only an admin, or a teacher editing a student
--   * new rows         only an admin can add a profile that isn't a student
--
-- The admin-api function (service_role) and SQL run by the project owner are not
-- affected.
--
-- Undo: supabase/rollbacks/20261230191808_protect_profile_access_fields.sql

-- SECURITY INVOKER on purpose: current_user must be the caller's database role.
CREATE OR REPLACE FUNCTION public.protect_profile_access_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role IS DISTINCT FROM 'student' THEN
      RAISE EXCEPTION 'Only an admin can add a teacher or admin profile.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Only an admin can change a role.'
      USING ERRCODE = '42501';
  END IF;

  IF (NEW.grade IS DISTINCT FROM OLD.grade OR NEW.subjects IS DISTINCT FROM OLD.subjects)
     AND NOT (OLD.role IS NOT DISTINCT FROM 'student' AND public.is_teacher()) THEN
    RAISE EXCEPTION 'Only a teacher or admin can change a grade or subjects.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_access_fields ON public.profiles;
CREATE TRIGGER protect_profile_access_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_access_fields();
