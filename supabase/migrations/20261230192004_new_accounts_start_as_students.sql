-- Every new account starts as a student, whatever role the sign-up data asks for.
-- To add a teacher, create the account and then have an admin change its role.
--
-- Undo: supabase/rollbacks/20261230192004_new_accounts_start_as_students.sql

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, username, role, grade, subjects, phone)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'name', ''),
    COALESCE(new.raw_user_meta_data->>'username', new.email),
    'student',
    new.raw_user_meta_data->>'grade',
    new.raw_user_meta_data->>'subjects',
    new.raw_user_meta_data->>'phone'
  );
  RETURN new;
END;
$$;
