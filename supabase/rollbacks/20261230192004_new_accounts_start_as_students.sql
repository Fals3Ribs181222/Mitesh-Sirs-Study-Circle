-- Undoes 20261230192004_new_accounts_start_as_students.sql.
-- Warning: new accounts can choose their own role again.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, username, role, grade, subjects, phone)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'name', ''),
    COALESCE(new.raw_user_meta_data->>'username', new.email),
    COALESCE(new.raw_user_meta_data->>'role', 'student'),
    new.raw_user_meta_data->>'grade',
    new.raw_user_meta_data->>'subjects',
    new.raw_user_meta_data->>'phone'
  );
  RETURN new;
END;
$$;
ALTER FUNCTION public.handle_new_user() RESET search_path;
