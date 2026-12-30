-- Undoes 20261230191808_protect_profile_access_fields.sql.
-- Warning: this lets users change their own role again.
DROP TRIGGER IF EXISTS protect_profile_access_fields ON public.profiles;
DROP FUNCTION IF EXISTS public.protect_profile_access_fields();
